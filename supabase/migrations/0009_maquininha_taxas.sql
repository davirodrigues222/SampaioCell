-- =====================================================================
-- Maquininha do Mercado Pago com taxas padrão + taxa ajustável na hora.
-- - Cadastra "Maquininha Mercado Pago" (débito, crédito à vista e 2x a 12x)
--   com taxas aproximadas de "receber na hora". Corrija em Configurações.
-- - Venda no balcão e OS aceitam a taxa que a maquininha realmente cobrou,
--   quando for diferente da cadastrada.
-- Como usar: Supabase → SQL Editor → New query → cole este arquivo → Run.
-- (Precisa do 0005 e do 0008 já rodados.)
-- =====================================================================

insert into public.payment_methods (name, kind, options)
select 'Maquininha Mercado Pago', 'cartao', '[{"id":"debito","label":"Débito","percent":1.99,"fixed":0},
   {"id":"credito-1x","label":"Crédito à vista","percent":4.98,"fixed":0},
   {"id":"credito-2x","label":"Crédito 2x","percent":11.43,"fixed":0},
   {"id":"credito-3x","label":"Crédito 3x","percent":12.8,"fixed":0},
   {"id":"credito-4x","label":"Crédito 4x","percent":14.1,"fixed":0},
   {"id":"credito-5x","label":"Crédito 5x","percent":15.4,"fixed":0},
   {"id":"credito-6x","label":"Crédito 6x","percent":16.7,"fixed":0},
   {"id":"credito-7x","label":"Crédito 7x","percent":17.9,"fixed":0},
   {"id":"credito-8x","label":"Crédito 8x","percent":19.1,"fixed":0},
   {"id":"credito-9x","label":"Crédito 9x","percent":20.3,"fixed":0},
   {"id":"credito-10x","label":"Crédito 10x","percent":21.4,"fixed":0},
   {"id":"credito-11x","label":"Crédito 11x","percent":22.5,"fixed":0},
   {"id":"credito-12x","label":"Crédito 12x","percent":23.6,"fixed":0}]'::jsonb
where not exists (select 1 from public.payment_methods where name = 'Maquininha Mercado Pago');

-- Venda no balcão: agora com p_fee (taxa ajustada, opcional)
drop function public.create_counter_sale(jsonb, uuid, text, numeric, boolean, text, text, text);

create function public.create_counter_sale(
  p_items jsonb, p_method uuid, p_option text, p_discount numeric default 0, p_pass_fee boolean default false,
  p_customer_name text default null, p_customer_phone text default null, p_notes text default null,
  p_fee numeric default null
) returns public.orders
language plpgsql security invoker set search_path = ''
as $$
declare
  o public.orders%rowtype;
  p public.products%rowtype;
  m public.payment_methods%rowtype;
  v_opt jsonb;
  v_pct numeric;
  v_fixed numeric;
  v_item jsonb;
  v_qty integer;
  v_subtotal numeric(10, 2) := 0;
  v_discount numeric(10, 2) := round(coalesce(p_discount, 0), 2);
  v_base numeric(10, 2);
  v_gross numeric(10, 2);
  v_fee numeric(10, 2);
  v_label text;
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'escolha pelo menos um produto';
  end if;
  if (select count(distinct x ->> 'productId') from jsonb_array_elements(p_items) x) <> jsonb_array_length(p_items) then
    raise exception 'produto repetido na venda';
  end if;
  if v_discount < 0 then raise exception 'desconto inválido'; end if;

  -- forma de pagamento e a opção escolhida (ex.: Crédito 3x)
  select * into m from public.payment_methods where id = p_method;
  if not found then raise exception 'escolha a forma de pagamento'; end if;
  select x into v_opt from jsonb_array_elements(m.options) x where x ->> 'id' = p_option;
  if v_opt is null then
    if jsonb_array_length(m.options) = 1 then v_opt := m.options -> 0;
    else raise exception 'escolha a opção de pagamento (débito, crédito...)'; end if;
  end if;
  v_pct := coalesce((v_opt ->> 'percent')::numeric, 0);
  v_fixed := coalesce((v_opt ->> 'fixed')::numeric, 0);
  if v_pct < 0 or v_pct >= 100 or v_fixed < 0 then raise exception 'taxa cadastrada inválida'; end if;
  v_label := m.name || case when jsonb_array_length(m.options) > 1 then ' · ' || (v_opt ->> 'label') else '' end;

  insert into public.orders (channel, status, customer_name, customer_phone, payment, paid, stock_taken, discount, notes,
                             payment_method_id, payment_label)
    values ('balcao', 'entregue', coalesce(nullif(trim(p_customer_name), ''), 'Cliente no balcão'),
            coalesce(trim(p_customer_phone), ''), m.kind, true, true, v_discount, nullif(trim(p_notes), ''),
            m.id, v_label)
    returning * into o;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := (v_item ->> 'quantity')::integer;
    if v_qty is null or v_qty < 1 then raise exception 'quantidade inválida'; end if;
    select * into p from public.products where id = (v_item ->> 'productId')::uuid;
    if not found then raise exception 'produto não encontrado'; end if;
    if p.stock < v_qty then raise exception 'estoque insuficiente de "%" (há % un.)', p.name, p.stock; end if;

    perform public.move_stock(p.id, -v_qty, 'venda', 'Venda no balcão #' || o.number);
    insert into public.order_items (order_id, product_id, name, price, quantity) values (o.id, p.id, p.name, p.price, v_qty);
    v_subtotal := v_subtotal + p.price * v_qty;
  end loop;

  if v_discount >= v_subtotal then raise exception 'o desconto não pode ser igual ou maior que o total'; end if;
  v_base := v_subtotal - v_discount;

  -- repassar a taxa: o cliente paga a mais para a loja receber o valor cheio
  if p_pass_fee and (v_pct > 0 or v_fixed > 0) then
    v_gross := round((v_base + v_fixed) / (1 - v_pct / 100), 2);
  else
    v_gross := v_base;
  end if;
  v_fee := round(v_gross * v_pct / 100 + v_fixed, 2);
  -- taxa ajustada na hora (o que a maquininha realmente cobrou)
  if p_fee is not null then
    v_fee := round(p_fee, 2);
    if v_fee < 0 or v_fee >= v_gross then raise exception 'a taxa ajustada precisa ser menor que o valor pago'; end if;
  end if;

  update public.orders set fee = v_fee, surcharge = v_gross - v_base where id = o.id returning * into o;

  insert into public.finance_entries (type, category, description, amount, ref_kind, ref_id, ref_number)
    values ('entrada', 'Venda no balcão', 'Venda no balcão #' || o.number, v_gross, 'pedido', o.id, o.number);
  if v_fee > 0 then
    insert into public.finance_entries (type, category, description, amount, ref_kind, ref_id, ref_number)
      values ('saida', 'Taxas de cartão', 'Taxa da venda #' || o.number || ' (' || v_label || ')', v_fee, 'taxa', o.id, o.number);
  end if;
  insert into public.order_events (order_id, status, created_by) values (o.id, 'entregue', public.staff_name());
  return o;
end $$;

-- Pagamento da OS: cada forma pode trazer "fee" (taxa ajustada, opcional)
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
  v_fee numeric(10, 2);
  v_adjusted boolean;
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
    -- taxa ajustada na hora (o que a maquininha realmente cobrou)
    v_adjusted := coalesce(jsonb_typeof(v_line -> 'fee') = 'number', false);
    if v_adjusted then
      v_fee := round((v_line ->> 'fee')::numeric, 2);
      if v_fee < 0 or v_fee >= v_amount then raise exception 'a taxa ajustada precisa ser menor que o valor pago'; end if;
    else
      v_fee := round(v_amount * v_pct / 100 + v_fixed, 2);
    end if;
    v_sum := v_sum + v_amount;

    v_out := v_out || jsonb_build_object(
      'methodId', m.id, 'optionId', v_opt ->> 'id', 'kind', m.kind,
      'label', m.name || case when jsonb_array_length(m.options) > 1 then ' · ' || (v_opt ->> 'label') else '' end,
      'amount', v_amount, 'fee', v_fee, 'net', v_amount - v_fee, 'feeAdjusted', v_adjusted);
  end loop;

  if v_sum <> p_total then raise exception 'a soma das formas de pagamento precisa ser igual ao total'; end if;
  return v_out;
end $$;

revoke execute on function public.create_counter_sale(jsonb, uuid, text, numeric, boolean, text, text, text, numeric) from public, anon;
grant execute on function public.create_counter_sale(jsonb, uuid, text, numeric, boolean, text, text, text, numeric) to authenticated;
revoke execute on function public.service_payments(jsonb, numeric) from public, anon;
grant execute on function public.service_payments(jsonb, numeric) to authenticated;
