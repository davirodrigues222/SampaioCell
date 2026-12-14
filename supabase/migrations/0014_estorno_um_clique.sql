-- =====================================================================
-- Estorno na maquininha em um clique (OS).
-- Quando uma OS conferida é estornada na maquininha do Mercado Pago,
-- "Registrar o estorno" lança a saída do valor devolvido no caixa e já
-- tira a taxa que o Mercado Pago devolveu, de uma vez só. O lançamento
-- fica guardado na conferência, para o aviso de estorno sumir.
-- (Na venda do balcão quem faz isso é a própria "Registrar devolução".)
-- Como usar: Supabase → SQL Editor → New query → cole este arquivo → Run.
-- (Precisa do 0012 já rodado.)
-- =====================================================================

alter table public.card_matches
  add column reversal_entry uuid references public.finance_entries (id) on delete set null;

-- p_refund: quanto voltou para o cartão do cliente; p_fee_refunded: taxa devolvida pelo Mercado Pago
-- (os dois conferidos no Mercado Pago pelo servidor antes)
create function public.register_card_reversal(p_mp_payment_id text, p_refund numeric, p_fee_refunded numeric)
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

  insert into public.finance_entries (type, category, description, amount)
    values ('saida', 'Devolução', 'Estorno na maquininha da OS #' || s.number
      || coalesce(' (' || (v_line ->> 'label') || ')', ''), v_amount)
    returning id into v_id;
  update public.card_matches set reversal_entry = v_id where mp_payment_id = m.mp_payment_id;

  perform public.refund_card_fee(m.mp_payment_id, p_fee_refunded);
end $$;

revoke execute on function public.register_card_reversal(text, numeric, numeric) from public, anon;
grant execute on function public.register_card_reversal(text, numeric, numeric) to authenticated;
