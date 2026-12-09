-- =====================================================================
-- Vendas no balcão viram vendas (pedidos com canal "balcao"):
-- ficam junto dos pedidos do site, baixam o estoque e entram no caixa.
-- Como usar: Supabase → SQL Editor → New query → cole este arquivo → Run.
-- (Precisa do 0002 e do 0003 já rodados.)
-- =====================================================================

-- Novo canal "balcao"
alter table public.orders drop constraint orders_channel_check;
alter table public.orders add constraint orders_channel_check
  check (channel in ('whatsapp', 'online', 'balcao'));

-- Desconto dado na venda
alter table public.orders add column discount numeric(10, 2) not null default 0 check (discount >= 0);

-- Registra uma venda no balcão: tudo ou nada (se faltar estoque, nada é gravado)
-- p_items: [{ "productId": uuid, "quantity": n }]
create function public.create_counter_sale(
  p_items jsonb, p_payment text, p_discount numeric default 0,
  p_customer_name text default null, p_customer_phone text default null, p_notes text default null
) returns public.orders
language plpgsql security invoker set search_path = ''
as $$
declare
  o public.orders%rowtype;
  p public.products%rowtype;
  v_item jsonb;
  v_qty integer;
  v_subtotal numeric(10, 2) := 0;
  v_discount numeric(10, 2) := round(coalesce(p_discount, 0), 2);
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'escolha pelo menos um produto';
  end if;
  if (select count(distinct x ->> 'productId') from jsonb_array_elements(p_items) x) <> jsonb_array_length(p_items) then
    raise exception 'produto repetido na venda';
  end if;
  if p_payment not in ('pix', 'dinheiro', 'cartao', 'mercado-pago') then raise exception 'escolha a forma de pagamento'; end if;
  if v_discount < 0 then raise exception 'desconto inválido'; end if;

  insert into public.orders (channel, status, customer_name, customer_phone, payment, paid, stock_taken, discount, notes)
    values ('balcao', 'entregue', coalesce(nullif(trim(p_customer_name), ''), 'Cliente no balcão'),
            coalesce(trim(p_customer_phone), ''), p_payment, true, true, v_discount, nullif(trim(p_notes), ''))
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

  insert into public.finance_entries (type, category, description, amount, ref_kind, ref_id, ref_number)
    values ('entrada', 'Venda no balcão', 'Venda no balcão #' || o.number, v_subtotal - v_discount, 'pedido', o.id, o.number);
  insert into public.order_events (order_id, status, created_by) values (o.id, 'entregue', public.staff_name());
  return o;
end $$;

revoke execute on function public.create_counter_sale(jsonb, text, numeric, text, text, text) from public, anon;
grant execute on function public.create_counter_sale(jsonb, text, numeric, text, text, text) to authenticated;

-- A venda pelo Financeiro sai de cena (lançamentos antigos continuam podendo ser apagados)
drop function if exists public.register_counter_sale(jsonb, numeric, text, timestamptz);

-- Devolução: o valor máximo agora desconta o desconto da venda (redefine a função do 0003)
create or replace function public.return_order(p_order uuid, p_items jsonb, p_refund numeric, p_reason text)
returns void
language plpgsql security invoker set search_path = ''
as $$
declare
  o public.orders%rowtype;
  it public.order_items%rowtype;
  v_item jsonb;
  v_qty integer;
  v_restock boolean;
  v_total numeric(10, 2);
  v_items jsonb := '[]'::jsonb;
  v_partial boolean := false;
  v_returned integer;
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;
  select * into o from public.orders where id = p_order for update;
  if not found then raise exception 'pedido não encontrado'; end if;
  if o.status <> 'entregue' then raise exception 'só dá para devolver pedido entregue'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'informe o motivo da devolução'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'escolha pelo menos um item devolvido';
  end if;
  if (select count(distinct x ->> 'itemId') from jsonb_array_elements(p_items) x) <> jsonb_array_length(p_items) then
    raise exception 'item repetido na devolução';
  end if;

  select coalesce(sum(price * quantity), 0) + o.shipping - o.discount into v_total
    from public.order_items where order_id = o.id;
  if p_refund is null or p_refund < 0 then raise exception 'valor devolvido inválido'; end if;
  if p_refund > v_total then raise exception 'o valor devolvido passa do total do pedido'; end if;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := (v_item ->> 'quantity')::integer;
    v_restock := coalesce((v_item ->> 'restock')::boolean, true);
    select * into it from public.order_items where id = (v_item ->> 'itemId')::uuid and order_id = o.id;
    if not found then raise exception 'item não pertence a este pedido'; end if;
    if v_qty is null or v_qty < 1 or v_qty > it.quantity then
      raise exception 'quantidade inválida para "%"', it.name;
    end if;
    if v_qty < it.quantity then v_partial := true; end if;

    if v_restock and it.product_id is not null
       and exists (select 1 from public.products where id = it.product_id) then
      perform public.move_stock(it.product_id, v_qty, 'devolucao', 'Devolução do pedido #' || o.number);
    end if;
    v_items := v_items || jsonb_build_object('name', it.name, 'price', it.price, 'quantity', v_qty, 'restock', v_restock);
  end loop;

  -- algum item do pedido ficou de fora → devolução parcial
  select count(*) into v_returned from public.order_items where order_id = o.id;
  if v_returned > jsonb_array_length(p_items) then v_partial := true; end if;

  if p_refund > 0 then
    insert into public.finance_entries (type, category, description, amount, ref_kind, ref_id, ref_number)
      values ('saida', 'Devolução', 'Devolução do pedido #' || o.number, round(p_refund, 2), 'devolucao', o.id, o.number);
  end if;

  update public.orders
    set status = 'devolvido',
        return_info = jsonb_build_object(
          'items', v_items, 'refund', round(p_refund, 2), 'reason', trim(p_reason),
          'partial', v_partial, 'at', now(), 'by', public.staff_name())
    where id = o.id;
  insert into public.order_events (order_id, status, note, created_by)
    values (o.id, 'devolvido', trim(p_reason), public.staff_name());
end $$;
