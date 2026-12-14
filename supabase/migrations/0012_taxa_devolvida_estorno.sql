-- =====================================================================
-- Estorno na maquininha do Mercado Pago devolve a taxa.
-- Quando uma venda conferida é estornada, o Mercado Pago devolve a taxa
-- (no estorno parcial, uma parte). "Tirar a taxa do caixa" grava o valor
-- devolvido (o servidor confere no Mercado Pago antes) e corrige a despesa
-- "Taxas de cartão" da venda ou OS.
-- Como usar: Supabase → SQL Editor → New query → cole este arquivo → Run.
-- (Precisa do 0011 já rodado.)
-- =====================================================================

alter table public.card_matches
  add column fee_refunded numeric(10, 2) not null default 0 check (fee_refunded >= 0);

-- p_fee_refunded: total da taxa já devolvida pelo Mercado Pago nesse pagamento
create function public.refund_card_fee(p_mp_payment_id text, p_fee_refunded numeric)
returns void
language plpgsql security invoker set search_path = ''
as $$
declare
  m public.card_matches%rowtype;
  o public.orders%rowtype;
  s public.service_orders%rowtype;
  v_total numeric(10, 2);
  v_delta numeric(10, 2);
  v_line jsonb;
  v_fee numeric(10, 2);
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;
  select * into m from public.card_matches where mp_payment_id = p_mp_payment_id for update;
  if not found then raise exception 'essa venda não foi conferida com a maquininha'; end if;

  -- nunca devolve mais do que a taxa que foi lançada
  v_total := least(round(coalesce(p_fee_refunded, 0), 2), m.fee);
  v_delta := v_total - m.fee_refunded;
  if v_delta <= 0 then return; end if;

  if m.ref_kind = 'pedido' then
    update public.orders set fee = greatest(fee - v_delta, 0) where id = m.ref_id returning * into o;
    if not found then raise exception 'venda não encontrada'; end if;
    perform public.set_card_fee_entry(o.id, o.number, o.fee,
      'Taxa da venda #' || o.number || coalesce(' (' || o.payment_label || ')', ''));
  else
    select * into s from public.service_orders where id = m.ref_id for update;
    if not found then raise exception 'OS não encontrada'; end if;
    v_line := s.payments -> m.line;
    if v_line is null then raise exception 'forma de pagamento da OS não encontrada'; end if;
    v_fee := greatest((v_line ->> 'fee')::numeric - v_delta, 0);
    s.payments := jsonb_set(s.payments, array[m.line::text],
      v_line || jsonb_build_object('fee', v_fee,
        'net', coalesce((v_line ->> 'charged')::numeric, (v_line ->> 'amount')::numeric) - v_fee));
    update public.service_orders set payments = s.payments where id = s.id;
    perform public.set_card_fee_entry(s.id, s.number,
      (select coalesce(sum((x ->> 'fee')::numeric), 0) from jsonb_array_elements(s.payments) x),
      'Taxa da OS #' || s.number);
  end if;

  update public.card_matches set fee_refunded = v_total where mp_payment_id = m.mp_payment_id;
end $$;

-- Desfazer a conferência não pode trazer de volta uma taxa que já foi devolvida
create or replace function public.undo_card_match(p_mp_payment_id text)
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
  if m.fee_refunded > 0 then
    raise exception 'a taxa desta venda já foi devolvida pelo Mercado Pago: a conferência não pode ser desfeita';
  end if;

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

revoke execute on function public.refund_card_fee(text, numeric) from public, anon;
grant execute on function public.refund_card_fee(text, numeric) to authenticated;
grant update on public.card_matches to authenticated;
