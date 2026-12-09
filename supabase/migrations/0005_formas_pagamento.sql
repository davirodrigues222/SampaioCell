-- =====================================================================
-- Formas de pagamento com taxas (maquininha, Pix, dinheiro...).
-- A venda guarda o valor bruto, a taxa e o líquido; a taxa sai do caixa
-- como despesa automática, então o saldo mostra o que realmente entrou.
-- Como usar: Supabase → SQL Editor → New query → cole este arquivo → Run.
-- (Precisa do 0002, 0003 e 0004 já rodados.)
-- =====================================================================

-- options: [{ "id": "debito", "label": "Débito", "percent": 1.37, "fixed": 0 }, ...]
create table public.payment_methods (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 60),
  kind text not null default 'outro' check (kind in ('dinheiro', 'pix', 'cartao', 'outro')),
  options jsonb not null default '[]'::jsonb check (jsonb_typeof(options) = 'array'),
  created_at timestamptz not null default now()
);

alter table public.payment_methods enable row level security;
create policy "equipe" on public.payment_methods for all to authenticated
  using ((select public.is_staff())) with check ((select public.is_staff()));
grant select, insert, update, delete on public.payment_methods to authenticated;

-- Começa com as formas sem taxa; a maquininha a pessoa cadastra com as taxas dela
insert into public.payment_methods (name, kind, options) values
  ('Dinheiro', 'dinheiro', '[{"id": "unico", "label": "À vista", "percent": 0, "fixed": 0}]'),
  ('Pix', 'pix', '[{"id": "unico", "label": "À vista", "percent": 0, "fixed": 0}]');

-- Pagamento da venda: forma usada, taxa descontada e acréscimo (taxa repassada ao cliente)
alter table public.orders drop constraint orders_payment_check;
alter table public.orders add constraint orders_payment_check
  check (payment in ('a-combinar', 'pix', 'dinheiro', 'cartao', 'mercado-pago', 'outro'));
alter table public.orders
  add column payment_method_id uuid references public.payment_methods (id) on delete set null,
  add column payment_label text,
  add column fee numeric(10, 2) not null default 0 check (fee >= 0),
  add column surcharge numeric(10, 2) not null default 0 check (surcharge >= 0);

-- Taxa da maquininha entra no caixa como saída automática
alter table public.finance_entries drop constraint finance_entries_ref_kind_check;
alter table public.finance_entries add constraint finance_entries_ref_kind_check
  check (ref_kind in ('pedido', 'os', 'devolucao', 'taxa'));

-- Venda no balcão, agora com forma de pagamento cadastrada e taxa
drop function if exists public.create_counter_sale(jsonb, text, numeric, text, text, text);

create function public.create_counter_sale(
  p_items jsonb, p_method uuid, p_option text, p_discount numeric default 0, p_pass_fee boolean default false,
  p_customer_name text default null, p_customer_phone text default null, p_notes text default null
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

revoke execute on function public.create_counter_sale(jsonb, uuid, text, numeric, boolean, text, text, text) from public, anon;
grant execute on function public.create_counter_sale(jsonb, uuid, text, numeric, boolean, text, text, text) to authenticated;

-- Devolução: o máximo a devolver inclui o acréscimo da taxa repassada (redefine a do 0004)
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

  select coalesce(sum(price * quantity), 0) + o.shipping - o.discount + o.surcharge into v_total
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
