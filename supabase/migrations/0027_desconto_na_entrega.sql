-- =====================================================================
-- Assistência: desconto na hora da entrega.
-- A janela de entrega passa a aceitar o desconto (p_discount). Ele só vale
-- quando a OS está sendo entregue e ainda não entrou no caixa; o valor da OS
-- muda antes de ir para o caixa. OS entregue continua com o valor travado.
-- Como usar: Supabase → SQL Editor → New query → cole este arquivo → Run.
-- (Precisa do 0019 já rodado. Rode uma vez só. Nenhum dado é apagado.)
-- =====================================================================

begin;

drop function public.set_service_status(uuid, text, text, jsonb, jsonb);

-- Igual à do 0019, mais o desconto na entrega
create function public.set_service_status(p_id uuid, p_status text, p_note text default null, p_payments jsonb default null, p_parts jsonb default null, p_discount numeric default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  s public.service_orders%rowtype;
  v_in_cash boolean;
  v_fee numeric(10, 2);
  v_surcharge numeric(10, 2);
  v_closing boolean;
  v_lines boolean;
  v_outside numeric(10, 2);
  v_outcome text := p_parts -> 'outside' ->> 'outcome';
  v_amount numeric(10, 2) := (p_parts -> 'outside' ->> 'amount')::numeric;
  v_quantity integer := coalesce((p_parts -> 'outside' ->> 'quantity')::integer, 1);
  v_ref uuid;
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
    -- desconto dado no balcão: muda o valor antes de ir para o caixa
    if p_discount is not null then
      s.subtotal := coalesce(s.subtotal, s.price);
      s.discount := round(p_discount, 2);
      if s.discount < 0 or s.discount >= s.subtotal then raise exception 'o desconto precisa ser menor que o valor do serviço'; end if;
      if s.subtotal - s.discount <> s.price and p_payments is null then raise exception 'confirme a forma de pagamento'; end if;
      s.price := s.subtotal - s.discount;
    end if;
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

  -- cancelar ou encerrar sem conserto: o que aconteceu com as peças
  v_closing := p_status in ('sem-conserto', 'cancelado') and s.status not in ('sem-conserto', 'cancelado');
  if v_closing then
    v_lines := exists (select 1 from public.service_order_parts where service_order_id = s.id and return_id is null);
    v_outside := coalesce(s.parts_cost, 0);
    if (v_lines or v_outside > 0) and p_parts is null then raise exception 'diga o que aconteceu com as peças desta OS'; end if;

    if v_lines then
      -- entregue sem valor (não entrou no caixa): reabre por dentro, para as peças poderem voltar
      if s.status = 'entregue' then update public.service_orders set status = 'em-reparo' where id = s.id; end if;
      perform public.apply_part_lines(s.id, null, coalesce((
        select jsonb_agg(jsonb_build_object('partId', l.part_id, 'quantity', l.quantity))
        from public.service_order_parts l
        where l.service_order_id = s.id and l.return_id is null
          and not coalesce(p_parts -> 'back', '[]'::jsonb) ? l.part_id::text), '[]'::jsonb));
    end if;

    if v_outside > 0 then
      if v_outcome = 'devolvida' then
        v_amount := coalesce(v_amount, v_outside);
        if v_amount < 0 then raise exception 'valor do reembolso inválido'; end if;
        insert into public.part_refunds (created_by, service_order_id, supplier_id, supplier_name, cost, amount)
          values (public.staff_name(), s.id, s.supplier_id, s.parts_supplier, v_outside, v_amount)
          returning id into v_ref;
        if coalesce((p_parts -> 'outside' ->> 'received')::boolean, false) then perform public.settle_part_refund(v_ref, v_amount); end if;
        s.parts_cost := 0;
      elsif v_outcome = 'estoque' then
        if v_quantity not between 1 and 1000 then raise exception 'informe quantas peças ficaram no estoque'; end if;
        v_ref := (p_parts -> 'outside' ->> 'partId')::uuid;
        if v_ref is null then
          v_ref := public.save_repair_part(null, jsonb_build_object('name', p_parts -> 'outside' ->> 'partName',
            'models', s.device_brand || ' ' || s.device_model, 'supplier', s.parts_supplier));
        end if;
        perform public.repair_part_entry(v_ref, v_quantity, round(v_outside / v_quantity, 4), s.parts_supplier, 'Sobrou da OS #' || s.number, s.id);
        s.parts_cost := 0;
      elsif v_outcome is distinct from 'perdida' then
        raise exception 'diga o que aconteceu com a peça comprada para esta OS';
      end if;
    end if;
  end if;

  update public.service_orders
    set status = p_status,
        parts_cost = s.parts_cost,
        -- o que não voltou (peça ou frete) virou perda neste dia; reabrir a OS desfaz
        parts_lost_on = case when p_status not in ('sem-conserto', 'cancelado') then null
                             when v_closing and coalesce(s.parts_cost, 0) + coalesce(parts_shipping, 0) + stock_cost > 0
                               then (now() at time zone 'America/Fortaleza')::date
                             else parts_lost_on end,
        subtotal = s.subtotal,
        discount = s.discount,
        price = s.price,
        payments = s.payments,
        delivered_at = case when p_status = 'entregue' then coalesce(delivered_at, now()) else delivered_at end,
        device_password = case when p_status in ('entregue', 'sem-conserto', 'cancelado') then null else device_password end
    where id = s.id;
  insert into public.service_events (service_order_id, status, note, created_by)
    values (s.id, p_status, nullif(trim(p_note), ''), public.staff_name());
end $$;

revoke execute on function public.set_service_status(uuid, text, text, jsonb, jsonb, numeric) from public, anon;
grant execute on function public.set_service_status(uuid, text, text, jsonb, jsonb, numeric) to authenticated;

commit;
