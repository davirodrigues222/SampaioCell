-- =====================================================================
-- OS: repassar a taxa do cartão para o cliente (igual à venda no balcão).
-- - Cada forma de pagamento pode trazer "passFee": true. O cliente paga a
--   parte dele + a taxa, e a loja recebe a parte cheia.
-- - O pagamento guardado na OS ganha "surcharge" (acréscimo) e "charged"
--   (o que o cliente pagou nesta forma). "amount" continua sendo a parte do
--   total da OS, então a soma das formas continua igual ao total.
-- - Na entrega, a entrada no caixa é o total + o acréscimo.
-- Como usar: Supabase → SQL Editor → New query → cole este arquivo → Run.
-- (Precisa do 0008 e do 0009 já rodados.)
-- =====================================================================

create or replace function public.service_payments(p_payments jsonb, p_total numeric)
returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  v_line jsonb;
  v_out jsonb := '[]'::jsonb;
  m public.payment_methods%rowtype;
  v_opt jsonb;
  v_amount numeric(10, 2);
  v_charged numeric(10, 2);
  v_fee numeric(10, 2);
  v_adjusted boolean;
  v_pass boolean;
  v_pct numeric;
  v_fixed numeric;
  v_sum numeric := 0;
  v_count integer;
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;
  if p_payments is null or jsonb_typeof(p_payments) <> 'array' then return v_out; end if;
  v_count := jsonb_array_length(p_payments);
  if v_count = 0 then return v_out; end if;
  if v_count > 2 then raise exception 'use no máximo 2 formas de pagamento'; end if;

  for v_line in select * from jsonb_array_elements(p_payments) loop
    select * into m from public.payment_methods where id = (v_line ->> 'methodId')::uuid;
    if not found then raise exception 'escolha a forma de pagamento'; end if;
    v_opt := null;
    select x into v_opt from jsonb_array_elements(m.options) x where x ->> 'id' = v_line ->> 'optionId';
    if v_opt is null then
      if jsonb_array_length(m.options) = 1 then v_opt := m.options -> 0;
      else raise exception 'escolha a opção de pagamento (débito, crédito...)'; end if;
    end if;

    v_amount := case when v_count = 1 then p_total else round((v_line ->> 'amount')::numeric, 2) end;
    if v_amount is null or v_amount <= 0 then raise exception 'cada forma de pagamento precisa de um valor maior que zero'; end if;
    v_pct := coalesce((v_opt ->> 'percent')::numeric, 0);
    v_fixed := coalesce((v_opt ->> 'fixed')::numeric, 0);
    if v_pct < 0 or v_pct >= 100 or v_fixed < 0 then raise exception 'taxa cadastrada inválida'; end if;

    -- repassar a taxa: o cliente paga a mais para a loja receber a parte cheia
    v_pass := coalesce((v_line ->> 'passFee')::boolean, false) and (v_pct > 0 or v_fixed > 0);
    if v_pass then
      v_charged := round((v_amount + v_fixed) / (1 - v_pct / 100), 2);
    else
      v_charged := v_amount;
    end if;

    -- taxa ajustada na hora (o que a maquininha realmente cobrou)
    v_adjusted := coalesce(jsonb_typeof(v_line -> 'fee') = 'number', false);
    if v_adjusted then
      v_fee := round((v_line ->> 'fee')::numeric, 2);
      if v_fee < 0 or v_fee >= v_charged then raise exception 'a taxa ajustada precisa ser menor que o valor pago'; end if;
    else
      v_fee := round(v_charged * v_pct / 100 + v_fixed, 2);
    end if;
    v_sum := v_sum + v_amount;

    v_out := v_out || jsonb_build_object(
      'methodId', m.id, 'optionId', v_opt ->> 'id', 'kind', m.kind,
      'label', m.name || case when jsonb_array_length(m.options) > 1 then ' · ' || (v_opt ->> 'label') else '' end,
      'amount', v_amount, 'surcharge', v_charged - v_amount, 'charged', v_charged,
      'fee', v_fee, 'net', v_charged - v_fee, 'passFee', v_pass, 'feeAdjusted', v_adjusted);
  end loop;

  if v_sum <> p_total then raise exception 'a soma das formas de pagamento precisa ser igual ao total'; end if;
  return v_out;
end $$;

-- Entrega: a entrada no caixa inclui o acréscimo da taxa repassada
create or replace function public.set_service_status(p_id uuid, p_status text, p_note text default null, p_payments jsonb default null)
returns void
language plpgsql security invoker set search_path = ''
as $$
declare
  s public.service_orders%rowtype;
  v_in_cash boolean;
  v_fee numeric(10, 2);
  v_surcharge numeric(10, 2);
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;
  select * into s from public.service_orders where id = p_id for update;
  if not found then raise exception 'OS não encontrada'; end if;
  if s.status = p_status then return; end if;

  v_in_cash := exists (select 1 from public.finance_entries where ref_kind = 'os' and ref_id = s.id);
  if v_in_cash and p_status in ('sem-conserto', 'cancelado') then
    raise exception 'esta OS já foi entregue e entrou no caixa';
  end if;

  if p_status = 'entregue' and s.price is not null and not v_in_cash then
    if p_payments is not null then s.payments := public.service_payments(p_payments, s.price); end if;
    if jsonb_array_length(s.payments) = 0 then raise exception 'confirme a forma de pagamento'; end if;
    select coalesce(sum((x ->> 'surcharge')::numeric), 0), coalesce(sum((x ->> 'fee')::numeric), 0)
      into v_surcharge, v_fee
      from jsonb_array_elements(s.payments) x;
    insert into public.finance_entries (type, category, description, amount, ref_kind, ref_id, ref_number)
      values ('entrada', 'Assistência técnica', 'OS #' || s.number, s.price + v_surcharge, 'os', s.id, s.number)
      on conflict (ref_kind, ref_id) do nothing;
    if v_fee > 0 then
      insert into public.finance_entries (type, category, description, amount, ref_kind, ref_id, ref_number)
        values ('saida', 'Taxas de cartão', 'Taxa da OS #' || s.number, v_fee, 'taxa', s.id, s.number)
        on conflict (ref_kind, ref_id) do nothing;
    end if;
  end if;

  update public.service_orders
    set status = p_status,
        payments = s.payments,
        delivered_at = case when p_status = 'entregue' then now() else delivered_at end,
        device_password = case when p_status in ('entregue', 'sem-conserto', 'cancelado') then null else device_password end
    where id = s.id;
  insert into public.service_events (service_order_id, status, note, created_by)
    values (s.id, p_status, nullif(trim(p_note), ''), public.staff_name());
end $$;

revoke execute on function public.service_payments(jsonb, numeric) from public, anon;
grant execute on function public.service_payments(jsonb, numeric) to authenticated;
revoke execute on function public.set_service_status(uuid, text, text, jsonb) from public, anon;
grant execute on function public.set_service_status(uuid, text, text, jsonb) to authenticated;
