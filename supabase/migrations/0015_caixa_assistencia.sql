-- =====================================================================
-- Caixa separado: loja (produtos e acessórios) e assistência técnica (OS).
-- Cada lançamento do financeiro ganha uma "área". O Financeiro mostra só
-- a loja; o caixa da assistência fica dentro de Ordens de serviço.
-- Lançamentos automáticos da OS (pagamento, taxa de cartão, estorno) caem
-- sozinhos na assistência.
-- Como usar: Supabase → SQL Editor → New query → cole este arquivo → Run.
-- (Precisa do 0014 já rodado.)
-- =====================================================================

alter table public.finance_entries
  add column area text not null default 'loja' check (area in ('loja', 'assistencia'));

-- O que já existe: tudo que veio de uma OS vai para a assistência
update public.finance_entries set area = 'assistencia'
  where ref_kind = 'os'
     or (ref_kind = 'taxa' and ref_id in (select id from public.service_orders))
     or id in (select reversal_entry from public.card_matches where ref_kind = 'os' and reversal_entry is not null)
     -- lançamentos feitos à mão com categoria de assistência
     or (ref_kind is null and category in ('Assistência técnica', 'Peças de reparo'));

-- Daqui para frente: lançamento automático de OS já nasce na assistência
create function public.finance_entry_area() returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  if new.ref_kind = 'os'
     or (new.ref_kind = 'taxa' and exists (select 1 from public.service_orders where id = new.ref_id)) then
    new.area := 'assistencia';
  end if;
  return new;
end $$;

create trigger finance_entries_area
  before insert on public.finance_entries
  for each row execute function public.finance_entry_area();

create index finance_entries_area_date_idx on public.finance_entries (area, date desc);

-- Estorno de OS na maquininha (0014): a saída também é da assistência
create or replace function public.register_card_reversal(p_mp_payment_id text, p_refund numeric, p_fee_refunded numeric)
returns void
language plpgsql security invoker set search_path = ''
as $$
declare
  m public.card_matches%rowtype;
  s public.service_orders%rowtype;
  v_line jsonb;
  v_amount numeric(10, 2);
  v_id uuid;
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;
  select * into m from public.card_matches where mp_payment_id = p_mp_payment_id for update;
  if not found then raise exception 'essa venda não foi conferida com a maquininha'; end if;
  if m.ref_kind <> 'os' then raise exception 'na venda do balcão, use “Registrar devolução”'; end if;
  if m.reversal_entry is not null then return; end if; -- já registrado

  select * into s from public.service_orders where id = m.ref_id;
  if not found then raise exception 'OS não encontrada'; end if;
  v_line := s.payments -> m.line;
  if v_line is null then raise exception 'forma de pagamento da OS não encontrada'; end if;

  -- sai do caixa o que entrou por essa forma (os juros pagos pelo cliente nunca entraram)
  v_amount := least(round(coalesce(p_refund, 0), 2),
    coalesce((v_line ->> 'charged')::numeric, (v_line ->> 'amount')::numeric));
  if v_amount <= 0 then raise exception 'valor devolvido inválido'; end if;

  insert into public.finance_entries (type, category, description, amount, area)
    values ('saida', 'Devolução', 'Estorno na maquininha da OS #' || s.number
      || coalesce(' (' || (v_line ->> 'label') || ')', ''), v_amount, 'assistencia')
    returning id into v_id;
  update public.card_matches set reversal_entry = v_id where mp_payment_id = m.mp_payment_id;

  perform public.refund_card_fee(m.mp_payment_id, p_fee_refunded);
end $$;
