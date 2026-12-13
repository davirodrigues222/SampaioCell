-- =====================================================================
-- Conferência da maquininha (fase 1).
-- 1. Corrige as taxas da "Maquininha Mercado Pago" com as taxas reais da
--    conta (tiradas das vendas feitas nela desde mar/2026).
-- 2. Cada maquininha pode dizer em qual conta do Mercado Pago ela está
--    (mp_account = DAVI → token MERCADOPAGO_POINT_TOKEN_DAVI no servidor).
-- 3. card_matches: liga uma venda do sistema (balcão ou OS) a um pagamento
--    real da maquininha. Ao conferir, a taxa da venda vira a taxa real
--    (valor da venda − líquido que caiu na conta) e o caixa é corrigido.
-- Como usar: Supabase → SQL Editor → New query → cole este arquivo → Run.
-- (Precisa do 0009 e do 0010 já rodados.)
-- =====================================================================

-- 1. Taxas reais (receber na hora). Débito e 4x a 11x continuam estimadas.
update public.payment_methods
set options = (
  select jsonb_agg(
    case o ->> 'id'
      when 'credito-1x' then jsonb_set(o, '{percent}', '3.9')
      when 'credito-2x' then jsonb_set(o, '{percent}', '7.79')
      when 'credito-3x' then jsonb_set(o, '{percent}', '11.28')
      when 'credito-12x' then jsonb_set(o, '{percent}', '22.59')
      else o
    end order by ord)
  from jsonb_array_elements(options) with ordinality t(o, ord)
)
where name = 'Maquininha Mercado Pago';

-- 2. Conta do Mercado Pago de cada maquininha
alter table public.payment_methods
  add column mp_account text check (mp_account ~ '^[A-Z0-9_]{1,30}$');

update public.payment_methods set mp_account = 'DAVI'
  where name = 'Maquininha Mercado Pago' and mp_account is null;

-- 3. Vendas conferidas
create table public.card_matches (
  mp_payment_id text primary key,
  mp_account text not null,
  ref_kind text not null check (ref_kind in ('pedido', 'os')),
  ref_id uuid not null,
  -- OS com duas formas: qual delas (0 ou 1). Venda no balcão: sempre 0.
  line integer not null default 0 check (line between 0 and 1),
  paid_at timestamptz not null,
  mp_amount numeric(10, 2) not null check (mp_amount > 0),
  net numeric(10, 2) not null check (net >= 0),
  -- taxa real para a loja: valor da venda no sistema − líquido
  fee numeric(10, 2) not null check (fee >= 0),
  label text,
  -- como estava antes de conferir (para desfazer)
  previous jsonb not null,
  created_at timestamptz not null default now(),
  created_by text not null default public.staff_name(),
  unique (ref_kind, ref_id, line)
);

alter table public.card_matches enable row level security;
create policy "equipe" on public.card_matches for all to authenticated
  using ((select public.is_staff())) with check ((select public.is_staff()));
revoke all on public.card_matches from anon;
grant select, insert, delete on public.card_matches to authenticated;

-- Lança/atualiza a despesa "Taxas de cartão" de uma venda ou OS
create function public.set_card_fee_entry(p_ref uuid, p_number integer, p_fee numeric, p_description text)
returns void
language plpgsql security invoker set search_path = ''
as $$
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;
  if p_fee > 0 then
    insert into public.finance_entries (type, category, description, amount, ref_kind, ref_id, ref_number)
      values ('saida', 'Taxas de cartão', p_description, p_fee, 'taxa', p_ref, p_number)
      on conflict (ref_kind, ref_id) do update set amount = excluded.amount;
  else
    delete from public.finance_entries where ref_kind = 'taxa' and ref_id = p_ref;
  end if;
end $$;

-- Confere: liga a venda ao pagamento da maquininha e grava a taxa real.
-- p_payment: { id, account, paidAt, amount, net, label } (o servidor busca no Mercado Pago antes)
create function public.confirm_card_match(p_ref_kind text, p_ref_id uuid, p_line integer, p_payment jsonb)
returns void
language plpgsql security invoker set search_path = ''
as $$
declare
  o public.orders%rowtype;
  s public.service_orders%rowtype;
  v_id text := p_payment ->> 'id';
  v_amount numeric(10, 2) := round((p_payment ->> 'amount')::numeric, 2);
  v_net numeric(10, 2) := round((p_payment ->> 'net')::numeric, 2);
  v_charged numeric(10, 2);
  v_fee numeric(10, 2);
  v_line jsonb;
  v_previous jsonb;
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;
  if v_id is null or v_amount is null or v_net is null then raise exception 'pagamento da maquininha inválido'; end if;

  if exists (select 1 from public.card_matches where mp_payment_id = v_id) then raise exception 'esse pagamento da maquininha já foi ligado a outra venda'; end if;
  if exists (select 1 from public.card_matches where ref_kind = p_ref_kind and ref_id = p_ref_id and line = coalesce(p_line, 0)) then
    raise exception 'essa venda já foi conferida';
  end if;

  if p_ref_kind = 'pedido' then
    select * into o from public.orders where id = p_ref_id for update;
    if not found then raise exception 'venda não encontrada'; end if;
    if o.channel <> 'balcao' then raise exception 'só vendas no balcão são conferidas com a maquininha'; end if;
    select coalesce(sum(price * quantity), 0) + o.shipping - o.discount + o.surcharge into v_charged
      from public.order_items where order_id = o.id;
    v_previous := jsonb_build_object('fee', o.fee);
  elsif p_ref_kind = 'os' then
    select * into s from public.service_orders where id = p_ref_id for update;
    if not found then raise exception 'OS não encontrada'; end if;
    if not exists (select 1 from public.finance_entries where ref_kind = 'os' and ref_id = s.id) then
      raise exception 'a OS só é conferida depois de entregue (quando entra no caixa)';
    end if;
    v_line := s.payments -> coalesce(p_line, 0);
    if v_line is null then raise exception 'forma de pagamento da OS não encontrada'; end if;
    v_charged := coalesce((v_line ->> 'charged')::numeric, (v_line ->> 'amount')::numeric);
    v_previous := v_line;
  else
    raise exception 'tipo de venda inválido';
  end if;

  -- a maquininha pode ter cobrado a mais (juros pagos pelo cliente), nunca a menos
  if v_amount < v_charged - 0.05 then
    raise exception 'a maquininha recebeu R$ % e a venda é de R$ %: confira se é o pagamento certo', v_amount, v_charged;
  end if;
  v_fee := greatest(v_charged - v_net, 0);

  if p_ref_kind = 'pedido' then
    update public.orders set fee = v_fee where id = o.id;
    perform public.set_card_fee_entry(o.id, o.number, v_fee,
      'Taxa da venda #' || o.number || coalesce(' (' || o.payment_label || ')', ''));
  else
    s.payments := jsonb_set(s.payments, array[coalesce(p_line, 0)::text],
      v_line || jsonb_build_object('fee', v_fee, 'net', v_charged - v_fee, 'feeAdjusted', true));
    update public.service_orders set payments = s.payments where id = s.id;
    perform public.set_card_fee_entry(s.id, s.number,
      (select coalesce(sum((x ->> 'fee')::numeric), 0) from jsonb_array_elements(s.payments) x),
      'Taxa da OS #' || s.number);
  end if;

  insert into public.card_matches (mp_payment_id, mp_account, ref_kind, ref_id, line, paid_at, mp_amount, net, fee, label, previous)
    values (v_id, coalesce(p_payment ->> 'account', ''), p_ref_kind, p_ref_id, coalesce(p_line, 0),
            (p_payment ->> 'paidAt')::timestamptz, v_amount, v_net, v_fee, p_payment ->> 'label', v_previous);
end $$;

-- Desfaz a conferência: a taxa volta a ser a de antes
create function public.undo_card_match(p_mp_payment_id text)
returns void
language plpgsql security invoker set search_path = ''
as $$
declare
  m public.card_matches%rowtype;
  o public.orders%rowtype;
  s public.service_orders%rowtype;
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;
  select * into m from public.card_matches where mp_payment_id = p_mp_payment_id for update;
  if not found then return; end if;

  if m.ref_kind = 'pedido' then
    update public.orders set fee = (m.previous ->> 'fee')::numeric where id = m.ref_id returning * into o;
    if found then
      perform public.set_card_fee_entry(o.id, o.number, o.fee,
        'Taxa da venda #' || o.number || coalesce(' (' || o.payment_label || ')', ''));
    end if;
  else
    select * into s from public.service_orders where id = m.ref_id for update;
    if found and s.payments -> m.line is not null then
      s.payments := jsonb_set(s.payments, array[m.line::text], m.previous);
      update public.service_orders set payments = s.payments where id = s.id;
      perform public.set_card_fee_entry(s.id, s.number,
        (select coalesce(sum((x ->> 'fee')::numeric), 0) from jsonb_array_elements(s.payments) x),
        'Taxa da OS #' || s.number);
    end if;
  end if;

  delete from public.card_matches where mp_payment_id = m.mp_payment_id;
end $$;

revoke execute on function public.set_card_fee_entry(uuid, integer, numeric, text) from public, anon;
grant execute on function public.set_card_fee_entry(uuid, integer, numeric, text) to authenticated;
revoke execute on function public.confirm_card_match(text, uuid, integer, jsonb) from public, anon;
grant execute on function public.confirm_card_match(text, uuid, integer, jsonb) to authenticated;
revoke execute on function public.undo_card_match(text) from public, anon;
grant execute on function public.undo_card_match(text) to authenticated;
