-- =====================================================================
-- Sampaio Cell — banco de dados inicial
-- Como usar: Supabase → SQL Editor → New query → cole este arquivo → Run.
-- Pode rodar uma vez só (num projeto novo).
--
-- Segurança: todas as tabelas têm RLS ligado. A equipe (tabela staff)
-- gerencia tudo; o público só lê produtos ativos e usa duas funções:
-- criar pedido pelo site e consultar OS (nº + 4 últimos dígitos).
-- =====================================================================

-- ---------------------------------------------------------------------
-- Equipe
-- ---------------------------------------------------------------------
create table public.staff (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null,
  role text not null check (role in ('dono', 'tecnico')),
  created_at timestamptz not null default now()
);

-- A pessoa logada faz parte da equipe?
create function public.is_staff() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.staff where id = (select auth.uid()));
$$;

-- Nome de quem está logado (para o histórico)
create function public.staff_name() returns text
language sql stable security definer set search_path = ''
as $$
  select coalesce((select name from public.staff where id = (select auth.uid())), 'Sistema');
$$;

-- ---------------------------------------------------------------------
-- Produtos e estoque
-- ---------------------------------------------------------------------
create table public.products (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null check (length(trim(name)) > 0),
  category text not null,
  price numeric(10, 2) not null check (price > 0),
  compare_at_price numeric(10, 2) check (compare_at_price is null or compare_at_price > 0),
  cost numeric(10, 2) check (cost is null or cost >= 0),
  description text not null default '',
  stock integer not null default 0 check (stock >= 0),
  min_stock integer not null default 3 check (min_stock >= 0),
  featured boolean not null default false,
  active boolean not null default true,
  image_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index products_category_idx on public.products (category);

create table public.stock_moves (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products (id) on delete cascade,
  delta integer not null check (delta <> 0),
  reason text not null check (reason in ('compra', 'venda', 'pedido', 'ajuste', 'devolucao')),
  note text,
  created_at timestamptz not null default now(),
  created_by text not null default public.staff_name()
);
create index stock_moves_product_idx on public.stock_moves (product_id, created_at desc);

-- ---------------------------------------------------------------------
-- Pedidos
-- ---------------------------------------------------------------------
create table public.orders (
  id uuid primary key default gen_random_uuid(),
  number integer generated always as identity (start with 1001) unique,
  created_at timestamptz not null default now(),
  channel text not null check (channel in ('whatsapp', 'online')),
  status text not null default 'novo'
    check (status in ('novo', 'confirmado', 'separado', 'enviado', 'entregue', 'cancelado')),
  customer_name text not null,
  customer_phone text not null,
  customer_city text not null default '',
  shipping numeric(10, 2) not null default 0 check (shipping >= 0),
  payment text not null default 'a-combinar'
    check (payment in ('a-combinar', 'pix', 'dinheiro', 'cartao', 'mercado-pago')),
  paid boolean not null default false,
  stock_taken boolean not null default false,
  tracking_code text,
  notes text
);
create index orders_created_idx on public.orders (created_at desc);

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  product_id uuid references public.products (id) on delete set null,
  name text not null,
  price numeric(10, 2) not null check (price >= 0),
  quantity integer not null check (quantity > 0)
);
create index order_items_order_idx on public.order_items (order_id);

create table public.order_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  status text not null,
  created_at timestamptz not null default now(),
  created_by text not null
);
create index order_events_order_idx on public.order_events (order_id, created_at);

-- ---------------------------------------------------------------------
-- Ordens de serviço (assistência)
-- ---------------------------------------------------------------------
create table public.service_orders (
  id uuid primary key default gen_random_uuid(),
  number integer generated always as identity (start with 1001) unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  customer_name text not null,
  customer_phone text not null,
  -- 4 últimos dígitos do telefone, usados na consulta pública
  phone_last4 text generated always as (right(regexp_replace(customer_phone, '\D', '', 'g'), 4)) stored,
  device_type text not null default 'celular' check (device_type in ('celular', 'tablet')),
  device_brand text not null,
  device_model text not null,
  problem text not null,
  accessories text,
  price numeric(10, 2) check (price is null or price > 0),
  parts_cost numeric(10, 2) check (parts_cost is null or parts_cost >= 0),
  status text not null default 'recebido'
    check (status in ('recebido', 'em-analise', 'aguardando-aprovacao', 'em-reparo', 'pronto', 'entregue', 'sem-conserto')),
  public_note text,
  internal_note text,
  delivered_at timestamptz
);
create index service_orders_created_idx on public.service_orders (created_at desc);

create table public.service_events (
  id uuid primary key default gen_random_uuid(),
  service_order_id uuid not null references public.service_orders (id) on delete cascade,
  status text not null,
  note text,
  created_at timestamptz not null default now(),
  created_by text not null
);
create index service_events_os_idx on public.service_events (service_order_id, created_at);

-- ---------------------------------------------------------------------
-- Financeiro
-- ---------------------------------------------------------------------
create table public.finance_entries (
  id uuid primary key default gen_random_uuid(),
  type text not null check (type in ('entrada', 'saida')),
  category text not null,
  description text not null,
  amount numeric(10, 2) not null check (amount > 0),
  date timestamptz not null default now(),
  -- lançamento automático vindo de um pedido ou OS (não se repete)
  ref_kind text check (ref_kind in ('pedido', 'os')),
  ref_id uuid,
  ref_number integer,
  created_at timestamptz not null default now(),
  created_by text not null default public.staff_name(),
  unique (ref_kind, ref_id)
);
create index finance_entries_date_idx on public.finance_entries (date desc);

-- ---------------------------------------------------------------------
-- RLS: liga em tudo
-- ---------------------------------------------------------------------
alter table public.staff enable row level security;
alter table public.products enable row level security;
alter table public.stock_moves enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.order_events enable row level security;
alter table public.service_orders enable row level security;
alter table public.service_events enable row level security;
alter table public.finance_entries enable row level security;

-- Equipe vê a equipe
create policy "equipe lê equipe" on public.staff
  for select to authenticated using ((select public.is_staff()));

-- Produtos: o site vê os ativos; a equipe vê e altera todos
create policy "site lê produtos ativos" on public.products
  for select to anon, authenticated using (active or (select public.is_staff()));
create policy "equipe cadastra produtos" on public.products
  for insert to authenticated with check ((select public.is_staff()));
create policy "equipe edita produtos" on public.products
  for update to authenticated using ((select public.is_staff())) with check ((select public.is_staff()));
create policy "equipe apaga produtos" on public.products
  for delete to authenticated using ((select public.is_staff()));

-- Demais tabelas: só a equipe
create policy "equipe" on public.stock_moves for all to authenticated
  using ((select public.is_staff())) with check ((select public.is_staff()));
create policy "equipe" on public.orders for all to authenticated
  using ((select public.is_staff())) with check ((select public.is_staff()));
create policy "equipe" on public.order_items for all to authenticated
  using ((select public.is_staff())) with check ((select public.is_staff()));
create policy "equipe" on public.order_events for all to authenticated
  using ((select public.is_staff())) with check ((select public.is_staff()));
create policy "equipe" on public.service_orders for all to authenticated
  using ((select public.is_staff())) with check ((select public.is_staff()));
create policy "equipe" on public.service_events for all to authenticated
  using ((select public.is_staff())) with check ((select public.is_staff()));
create policy "equipe" on public.finance_entries for all to authenticated
  using ((select public.is_staff())) with check ((select public.is_staff()));

-- Acesso pela API (o projeto não libera tabelas novas automaticamente)
grant select on public.products to anon;
grant select on public.staff to authenticated;
grant select, insert, update, delete on
  public.products, public.stock_moves, public.orders, public.order_items, public.order_events,
  public.service_orders, public.service_events, public.finance_entries
  to authenticated;

-- updated_at automático
create function public.touch_updated_at() returns trigger
language plpgsql set search_path = ''
as $$ begin new.updated_at := now(); return new; end $$;

create trigger products_touch before update on public.products
  for each row execute function public.touch_updated_at();
create trigger service_orders_touch before update on public.service_orders
  for each row execute function public.touch_updated_at();

-- =====================================================================
-- Funções da equipe (rodam com as permissões de quem chama + checagem)
-- =====================================================================

-- Entrada/saída de estoque com registro
create function public.move_stock(p_product uuid, p_delta integer, p_reason text, p_note text default null)
returns integer
language plpgsql security invoker set search_path = ''
as $$
declare v_stock integer;
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;
  if p_delta = 0 then raise exception 'quantidade inválida'; end if;

  select stock into v_stock from public.products where id = p_product for update;
  if not found then raise exception 'produto não encontrado'; end if;
  if v_stock + p_delta < 0 then raise exception 'estoque insuficiente (há % un.)', v_stock; end if;

  update public.products set stock = stock + p_delta where id = p_product returning stock into v_stock;

  insert into public.stock_moves (product_id, delta, reason, note)
    values (p_product, p_delta, p_reason, nullif(trim(p_note), ''));
  return v_stock;
end $$;

-- Muda o status do pedido: baixa/devolve estoque e lança no caixa ao entregar
create function public.set_order_status(p_order uuid, p_status text)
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
  if o.status in ('entregue', 'cancelado') then raise exception 'pedido já encerrado'; end if;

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

-- Abre uma OS
create function public.create_service_order(
  p_customer_name text, p_customer_phone text,
  p_device_type text, p_device_brand text, p_device_model text,
  p_problem text, p_accessories text default null, p_price numeric default null, p_internal_note text default null
) returns public.service_orders
language plpgsql security invoker set search_path = ''
as $$
declare s public.service_orders%rowtype;
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;
  insert into public.service_orders
    (customer_name, customer_phone, device_type, device_brand, device_model, problem, accessories, price, internal_note)
  values
    (trim(p_customer_name), trim(p_customer_phone), p_device_type, trim(p_device_brand), trim(p_device_model),
     trim(p_problem), nullif(trim(p_accessories), ''), p_price, nullif(trim(p_internal_note), ''))
  returning * into s;
  insert into public.service_events (service_order_id, status, created_by) values (s.id, 'recebido', public.staff_name());
  return s;
end $$;

-- Muda o status da OS (ao entregar com valor, lança no caixa)
create function public.set_service_status(p_id uuid, p_status text, p_note text default null)
returns void
language plpgsql security invoker set search_path = ''
as $$
declare s public.service_orders%rowtype;
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;
  select * into s from public.service_orders where id = p_id for update;
  if not found then raise exception 'OS não encontrada'; end if;
  if s.status = p_status then return; end if;

  if p_status = 'entregue' and s.price is not null then
    insert into public.finance_entries (type, category, description, amount, ref_kind, ref_id, ref_number)
      values ('entrada', 'Assistência técnica', 'OS #' || s.number, s.price, 'os', s.id, s.number)
      on conflict (ref_kind, ref_id) do nothing;
  end if;

  update public.service_orders
    set status = p_status,
        delivered_at = case when p_status = 'entregue' then now() else delivered_at end
    where id = s.id;
  insert into public.service_events (service_order_id, status, note, created_by)
    values (s.id, p_status, nullif(trim(p_note), ''), public.staff_name());
end $$;

-- =====================================================================
-- Funções públicas (site). Rodam com permissão do dono da função, mas
-- só fazem o que está escrito aqui, com validação.
-- =====================================================================

-- Cliente finaliza a sacola: grava o pedido com os preços do banco (não confia no navegador)
create function public.create_site_order(
  p_name text, p_phone text, p_city text, p_channel text, p_items jsonb
) returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_order uuid;
  v_number integer;
  v_item jsonb;
  v_qty integer;
  p public.products%rowtype;
  v_count integer := 0;
begin
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'informe seu nome'; end if;
  if length(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g')) not between 10 and 13 then
    raise exception 'telefone inválido';
  end if;
  if p_channel not in ('whatsapp', 'online') then raise exception 'canal inválido'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 or jsonb_array_length(p_items) > 50 then
    raise exception 'sacola inválida';
  end if;

  insert into public.orders (channel, customer_name, customer_phone, customer_city)
    values (p_channel, left(trim(p_name), 120), left(trim(p_phone), 30), left(trim(coalesce(p_city, '')), 80))
    returning id, number into v_order, v_number;

  for v_item in select * from jsonb_array_elements(p_items) loop
    continue when coalesce(v_item ->> 'productId', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
    continue when coalesce(v_item ->> 'quantity', '') !~ '^[0-9]{1,3}$';
    v_qty := least((v_item ->> 'quantity')::integer, 99);
    select * into p from public.products where id = (v_item ->> 'productId')::uuid and active;
    if found and v_qty > 0 then
      insert into public.order_items (order_id, product_id, name, price, quantity)
        values (v_order, p.id, p.name, p.price, v_qty);
      v_count := v_count + 1;
    end if;
  end loop;

  if v_count = 0 then raise exception 'nenhum produto disponível na sacola'; end if;
  insert into public.order_events (order_id, status, created_by) values (v_order, 'novo', 'Site');
  return v_number;
end $$;

-- Consulta pública de OS: nº + 4 últimos dígitos do telefone. Devolve só o necessário.
create function public.lookup_service_order(p_number integer, p_last4 text)
returns table (
  number integer, device text, status text, public_note text,
  created_at timestamptz, updated_at timestamptz, delivered_at timestamptz, price numeric
)
language sql stable security definer set search_path = ''
as $$
  select s.number, s.device_brand || ' ' || s.device_model, s.status, s.public_note,
         s.created_at, s.updated_at, s.delivered_at,
         case when s.status in ('aguardando-aprovacao', 'pronto', 'entregue') then s.price end
  from public.service_orders s
  where s.number = p_number and s.phone_last4 = regexp_replace(coalesce(p_last4, ''), '\D', '', 'g')
    and length(regexp_replace(coalesce(p_last4, ''), '\D', '', 'g')) = 4;
$$;

-- Quem pode chamar o quê
revoke execute on all functions in schema public from public, anon;
-- is_staff() entra na regra de leitura dos produtos, que o visitante também usa
grant execute on function public.is_staff() to anon, authenticated;
grant execute on function public.staff_name() to authenticated;
grant execute on function public.move_stock(uuid, integer, text, text) to authenticated;
grant execute on function public.set_order_status(uuid, text) to authenticated;
grant execute on function public.create_service_order(text, text, text, text, text, text, text, numeric, text) to authenticated;
grant execute on function public.set_service_status(uuid, text, text) to authenticated;
grant execute on function public.create_site_order(text, text, text, text, jsonb) to anon, authenticated;
grant execute on function public.lookup_service_order(integer, text) to anon, authenticated;

-- =====================================================================
-- Fotos dos produtos (Storage): leitura pública, envio só pela equipe
-- =====================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('produtos', 'produtos', true, 5242880, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;

create policy "equipe envia fotos" on storage.objects
  for insert to authenticated with check (bucket_id = 'produtos' and (select public.is_staff()));
create policy "equipe troca fotos" on storage.objects
  for update to authenticated using (bucket_id = 'produtos' and (select public.is_staff()));
create policy "equipe apaga fotos" on storage.objects
  for delete to authenticated using (bucket_id = 'produtos' and (select public.is_staff()));
