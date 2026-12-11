-- =====================================================================
-- Pagamento online (Mercado Pago).
-- O cliente paga pelo site; quando o Mercado Pago confirma, o pedido fica
-- pago, o estoque baixa e o valor (e a taxa) entram no caixa sozinhos.
-- Como usar: Supabase → SQL Editor → New query → cole este arquivo → Run.
-- (Precisa do 0001 ao 0005 já rodados.)
--
-- Segurança: estas funções só  podem ser chamadas pelo servidor do site
-- (chave secreta). Nem o visitante nem o navegador da equipe as alcançam.
-- =====================================================================

-- Garante o que a 0004 cria e as funções da 0005 usam. Se ela já foi rodada, nada muda.
-- (Depois da 0005, NÃO rode a 0004: ela traria de volta versões antigas das funções.)
alter table public.orders drop constraint if exists orders_channel_check;
alter table public.orders add constraint orders_channel_check
  check (channel in ('whatsapp', 'online', 'balcao'));
alter table public.orders
  add column if not exists discount numeric(10, 2) not null default 0 check (discount >= 0);
drop function if exists public.register_counter_sale(jsonb, numeric, text, timestamptz);
drop function if exists public.create_counter_sale(jsonb, text, numeric, text, text, text);

alter table public.orders
  -- código secreto do pedido: vai no link de confirmação do cliente
  add column payment_token uuid not null default gen_random_uuid() unique,
  -- nº do pagamento no Mercado Pago
  add column mp_payment_id text unique;

-- Cria o pedido a ser pago online. Os preços vêm do banco; se algo faltar, nada é gravado.
create function public.create_online_order(p_name text, p_phone text, p_items jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  o public.orders%rowtype;
  p public.products%rowtype;
  v_item jsonb;
  v_qty integer;
  v_items jsonb := '[]'::jsonb;
begin
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'informe seu nome'; end if;
  if length(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g')) not between 10 and 13 then
    raise exception 'telefone inválido';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 50 then
    raise exception 'sacola inválida';
  end if;
  if (select count(distinct x ->> 'productId') from jsonb_array_elements(p_items) x) <> jsonb_array_length(p_items) then
    raise exception 'sacola inválida';
  end if;

  insert into public.orders (channel, customer_name, customer_phone, customer_city, payment)
    values ('whatsapp', left(trim(p_name), 120), left(trim(p_phone), 30), 'Fortaleza/RMF', 'mercado-pago')
    returning * into o;

  for v_item in select * from jsonb_array_elements(p_items) loop
    if coalesce(v_item ->> 'productId', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or coalesce(v_item ->> 'quantity', '') !~ '^[1-9][0-9]?$' then
      raise exception 'sacola inválida';
    end if;
    v_qty := (v_item ->> 'quantity')::integer;
    select * into p from public.products where id = (v_item ->> 'productId')::uuid and active;
    if not found then raise exception 'um dos produtos não está mais disponível: esvazie a sacola e escolha de novo'; end if;
    if p.stock < v_qty then raise exception 'só temos % un. de "%" em estoque', p.stock, p.name; end if;

    insert into public.order_items (order_id, product_id, name, price, quantity) values (o.id, p.id, p.name, p.price, v_qty);
    v_items := v_items || jsonb_build_object('id', p.id, 'name', p.name, 'price', p.price, 'quantity', v_qty);
  end loop;

  insert into public.order_events (order_id, status, note, created_by)
    values (o.id, 'novo', 'Aguardando pagamento online', 'Site');
  return jsonb_build_object('number', o.number, 'token', o.payment_token, 'items', v_items);
end $$;

-- O Mercado Pago confirmou o pagamento. Pode ser chamada várias vezes: só a primeira conta.
create function public.confirm_online_payment(
  p_token uuid, p_payment_id text, p_amount numeric, p_fee numeric, p_label text
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  o public.orders%rowtype;
  it record;
  v_total numeric(10, 2);
  v_fee numeric(10, 2) := greatest(round(coalesce(p_fee, 0), 2), 0);
  v_short boolean;
  v_status text;
  v_note text;
begin
  select * into o from public.orders where payment_token = p_token for update;
  if not found then return; end if;
  if o.mp_payment_id = p_payment_id then return; end if;

  -- já estava pago (outro pagamento, ou marcado pela equipe): avisa uma vez e não mexe no resto
  if o.mp_payment_id is not null or o.paid then
    v_note := 'ATENÇÃO: chegou outro pagamento no Mercado Pago (nº ' || p_payment_id || '). Confira e devolva o que sobrar.';
    if not exists (select 1 from public.order_events where order_id = o.id and note = v_note) then
      insert into public.order_events (order_id, status, note, created_by) values (o.id, o.status, v_note, 'Mercado Pago');
    end if;
    return;
  end if;

  select coalesce(sum(price * quantity), 0) + o.shipping - o.discount + o.surcharge into v_total
    from public.order_items where order_id = o.id;
  if p_amount is null or p_amount < v_total then
    v_note := 'ATENÇÃO: o pagamento nº ' || p_payment_id || ' veio com valor menor que o pedido. Confira no Mercado Pago.';
    if not exists (select 1 from public.order_events where order_id = o.id and note = v_note) then
      insert into public.order_events (order_id, status, note, created_by) values (o.id, o.status, v_note, 'Mercado Pago');
    end if;
    return;
  end if;

  v_status := o.status;
  v_note := 'Pagamento aprovado (' || p_label || ', nº ' || p_payment_id || ')';

  if o.status = 'cancelado' then
    v_note := v_note || '. ATENÇÃO: o pedido já estava cancelado, devolva o valor pelo Mercado Pago.';
  elsif o.status = 'novo' and not o.stock_taken then
    -- trava os produtos na mesma ordem sempre (dois pagamentos ao mesmo tempo não se atropelam)
    perform 1 from public.products
      where id in (select product_id from public.order_items where order_id = o.id)
      order by id for update;
    select exists (
      select 1 from public.order_items i left join public.products p on p.id = i.product_id
      where i.order_id = o.id and (p.id is null or p.stock < i.quantity)
    ) into v_short;

    if v_short then
      v_note := v_note || '. ATENÇÃO: não há estoque suficiente, combine com o cliente.';
    else
      for it in select * from public.order_items where order_id = o.id loop
        update public.products set stock = stock - it.quantity where id = it.product_id;
        insert into public.stock_moves (product_id, delta, reason, note, created_by)
          values (it.product_id, -it.quantity, 'pedido', 'Pedido #' || o.number, 'Site');
      end loop;
      o.stock_taken := true;
      v_status := 'confirmado';
    end if;
  end if;

  update public.orders
    set paid = true, payment = 'mercado-pago', payment_label = 'Mercado Pago · ' || p_label, fee = v_fee,
        mp_payment_id = p_payment_id, stock_taken = o.stock_taken, status = v_status
    where id = o.id;

  insert into public.finance_entries (type, category, description, amount, ref_kind, ref_id, ref_number, created_by)
    values ('entrada', 'Pedido do site', 'Pedido #' || o.number || ' (pago online)', round(p_amount, 2), 'pedido', o.id, o.number, 'Mercado Pago')
    on conflict (ref_kind, ref_id) do nothing;
  if v_fee > 0 then
    insert into public.finance_entries (type, category, description, amount, ref_kind, ref_id, ref_number, created_by)
      values ('saida', 'Taxas de cartão', 'Taxa do Mercado Pago, pedido #' || o.number, v_fee, 'taxa', o.id, o.number, 'Mercado Pago')
      on conflict (ref_kind, ref_id) do nothing;
  end if;
  insert into public.order_events (order_id, status, note, created_by) values (o.id, v_status, v_note, 'Mercado Pago');
end $$;

-- O valor foi devolvido ao cliente (ou contestado no cartão) no Mercado Pago.
create function public.refund_online_payment(p_token uuid, p_payment_id text, p_amount numeric, p_full boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  o public.orders%rowtype;
  it record;
  v_status text;
  v_note text;
begin
  select * into o from public.orders where payment_token = p_token for update;
  if not found or o.mp_payment_id is distinct from p_payment_id then return; end if;

  v_note := case when p_full then 'Valor devolvido ao cliente pelo Mercado Pago'
                 else 'Devolução parcial pelo Mercado Pago: R$ ' || replace(round(p_amount, 2)::text, '.', ',') end;
  if not p_full or o.status = 'entregue' then
    -- entregue ou parcial: quem decide o que voltou para o estoque e o caixa é a equipe
    v_note := v_note || '. Confira e registre no painel.';
  end if;
  if exists (select 1 from public.order_events where order_id = o.id and note = v_note) then return; end if;

  v_status := o.status;
  if p_full and o.status not in ('entregue', 'devolvido') then
    if o.stock_taken then
      for it in select * from public.order_items where order_id = o.id and product_id is not null loop
        update public.products set stock = stock + it.quantity where id = it.product_id;
        insert into public.stock_moves (product_id, delta, reason, note, created_by)
          values (it.product_id, it.quantity, 'devolucao', 'Pedido #' || o.number || ' devolvido', 'Mercado Pago');
      end loop;
    end if;
    v_status := 'cancelado';
    update public.orders set status = v_status, paid = false, stock_taken = false where id = o.id;
    if p_amount > 0 then
      insert into public.finance_entries (type, category, description, amount, ref_kind, ref_id, ref_number, created_by)
        values ('saida', 'Devolução', 'Devolução do pedido #' || o.number, round(p_amount, 2), 'devolucao', o.id, o.number, 'Mercado Pago')
        on conflict (ref_kind, ref_id) do nothing;
    end if;
  end if;
  insert into public.order_events (order_id, status, note, created_by) values (o.id, v_status, v_note, 'Mercado Pago');
end $$;

-- Dados da página de confirmação do cliente
create function public.online_order(p_token uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'number', o.number, 'name', o.customer_name, 'paid', o.paid, 'status', o.status,
    'paymentId', o.mp_payment_id, 'paymentLabel', o.payment_label,
    'total', (select sum(i.price * i.quantity) from public.order_items i where i.order_id = o.id)
             + o.shipping - o.discount + o.surcharge,
    'items', (select jsonb_agg(jsonb_build_object('name', i.name, 'price', i.price, 'quantity', i.quantity) order by i.name)
              from public.order_items i where i.order_id = o.id))
  from public.orders o
  where o.payment_token = p_token and o.payment = 'mercado-pago';
$$;

-- Só o servidor do site (chave secreta) chama estas funções
revoke execute on function public.create_online_order(text, text, jsonb) from public, anon, authenticated;
revoke execute on function public.confirm_online_payment(uuid, text, numeric, numeric, text) from public, anon, authenticated;
revoke execute on function public.refund_online_payment(uuid, text, numeric, boolean) from public, anon, authenticated;
revoke execute on function public.online_order(uuid) from public, anon, authenticated;
grant execute on function public.create_online_order(text, text, jsonb) to service_role;
grant execute on function public.confirm_online_payment(uuid, text, numeric, numeric, text) to service_role;
grant execute on function public.refund_online_payment(uuid, text, numeric, boolean) to service_role;
grant execute on function public.online_order(uuid) to service_role;
