-- =====================================================================
-- Devolução de pedido entregue: itens voltam ao estoque (se estiverem bons)
-- e o valor devolvido sai do caixa.
-- Como usar: Supabase → SQL Editor → New query → cole este arquivo → Run.
-- =====================================================================

-- Novo status "devolvido"
alter table public.orders drop constraint orders_status_check;
alter table public.orders add constraint orders_status_check
  check (status in ('novo', 'confirmado', 'separado', 'enviado', 'entregue', 'cancelado', 'devolvido'));

-- Resumo da devolução (itens, valor, motivo) guardado no pedido
alter table public.orders add column return_info jsonb;

-- Motivo/observação em cada passo do histórico
alter table public.order_events add column note text;

-- Lançamento automático de devolução no caixa (um por pedido)
alter table public.finance_entries drop constraint finance_entries_ref_kind_check;
alter table public.finance_entries add constraint finance_entries_ref_kind_check
  check (ref_kind in ('pedido', 'os', 'devolucao'));

-- Registra a devolução. p_items: [{ "itemId": uuid, "quantity": n, "restock": true|false }]
create function public.return_order(p_order uuid, p_items jsonb, p_refund numeric, p_reason text)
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

  select coalesce(sum(price * quantity), 0) + o.shipping into v_total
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

revoke execute on function public.return_order(uuid, jsonb, numeric, text) from public, anon;
grant execute on function public.return_order(uuid, jsonb, numeric, text) to authenticated;


-- Pedido devolvido também fica encerrado (redefine a função do 0001)
create or replace function public.set_order_status(p_order uuid, p_status text)
returns void
language plpgsql security invoker set search_path = ''
as $$
declare
  o public.orders%rowtype;
  it record;
  v_total numeric(10, 2);
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;
  select * into o from public.orders where id = p_order for update;
  if not found then raise exception 'pedido não encontrado'; end if;
  if o.status = p_status then return; end if;
  if o.status in ('entregue', 'cancelado', 'devolvido') then raise exception 'pedido já encerrado'; end if;
  if p_status = 'devolvido' then raise exception 'use a opção Registrar devolução'; end if;

  -- saiu de "novo" → baixa o estoque uma única vez
  if p_status not in ('novo', 'cancelado') and not o.stock_taken then
    for it in select * from public.order_items where order_id = o.id and product_id is not null loop
      perform public.move_stock(it.product_id, -it.quantity, 'pedido', 'Pedido #' || o.number);
    end loop;
    o.stock_taken := true;
  end if;

  -- cancelou depois de baixar → devolve
  if p_status = 'cancelado' and o.stock_taken then
    for it in select * from public.order_items where order_id = o.id and product_id is not null loop
      perform public.move_stock(it.product_id, it.quantity, 'devolucao', 'Pedido #' || o.number || ' cancelado');
    end loop;
    o.stock_taken := false;
  end if;

  if p_status = 'entregue' then
    select coalesce(sum(price * quantity), 0) + o.shipping into v_total
      from public.order_items where order_id = o.id;
    insert into public.finance_entries (type, category, description, amount, ref_kind, ref_id, ref_number)
      values ('entrada', 'Pedido do site', 'Pedido #' || o.number, v_total, 'pedido', o.id, o.number)
      on conflict (ref_kind, ref_id) do nothing;
  end if;

  update public.orders
    set status = p_status,
        stock_taken = o.stock_taken,
        paid = case when p_status = 'entregue' then true else paid end
    where id = o.id;
  insert into public.order_events (order_id, status, created_by) values (o.id, p_status, public.staff_name());
end $$;
