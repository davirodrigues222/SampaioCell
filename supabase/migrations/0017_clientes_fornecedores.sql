-- =====================================================================
-- Assistência técnica, fase 2: clientes, serviços e fornecedores.
-- - service_customers e service_suppliers: cadastros novos, criados já com
--   os nomes que estão nas OS. Só junta OS com o MESMO telefone e o MESMO
--   nome (sem contar acento e maiúscula); nunca só pelo nome.
-- - A OS ganha a ligação com o cliente e com o fornecedor, e continua
--   guardando o nome e o telefone do jeito que estavam.
-- - repair_services ganha tempo estimado e descrição.
-- - Apagar dados pessoais (LGPD): limpa o cadastro e as OS do cliente e
--   mantém os valores.
-- Como usar: Supabase → SQL Editor → New query → cole este arquivo → Run.
-- (Precisa do 0016 já rodado. Rode uma vez só. Nenhum dado é apagado.)
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- Telefone para comparar: só números, sem o 55 do Brasil
-- ---------------------------------------------------------------------
create function public.phone_key(p_phone text)
returns text
language sql immutable set search_path = ''
as $$
  select case when d ~ '^55\d{10,11}$' then substr(d, 3) else d end
  from (select regexp_replace(coalesce(p_phone, ''), '\D', '', 'g') as d) x;
$$;

-- ---------------------------------------------------------------------
-- Clientes
-- ---------------------------------------------------------------------
create table public.service_customers (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  name text not null check (length(trim(name)) > 0),
  phone text not null,
  doc text,
  email text,
  notes text,
  -- quando os dados pessoais foram apagados (LGPD)
  anonymized_at timestamptz,
  phone_key text generated always as (public.phone_key(phone)) stored,
  name_key text generated always as (public.plain_text(name)) stored
);
-- mesmo telefone e mesmo nome = mesmo cliente
create unique index service_customers_unique_idx on public.service_customers (phone_key, name_key) where anonymized_at is null;
alter table public.service_customers enable row level security;
create policy "equipe" on public.service_customers for all to authenticated
  using ((select public.is_staff())) with check ((select public.is_staff()));
revoke all on public.service_customers from anon;
grant select, insert, update, delete on public.service_customers to authenticated;

-- ---------------------------------------------------------------------
-- Fornecedores
-- ---------------------------------------------------------------------
create table public.service_suppliers (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  name text not null check (length(trim(name)) > 0),
  phone text,
  email text,
  doc text,
  category text,
  notes text,
  name_key text generated always as (public.plain_text(name)) stored unique
);
alter table public.service_suppliers enable row level security;
create policy "equipe" on public.service_suppliers for all to authenticated
  using ((select public.is_staff())) with check ((select public.is_staff()));
revoke all on public.service_suppliers from anon;
grant select, insert, update, delete on public.service_suppliers to authenticated;

-- ---------------------------------------------------------------------
-- Serviços: tempo estimado (em minutos) e descrição
-- ---------------------------------------------------------------------
alter table public.repair_services
  add column estimated_minutes integer check (estimated_minutes > 0),
  add column description text;

-- ---------------------------------------------------------------------
-- Ligações da OS. Cliente com OS não pode ser excluído; fornecedor pode
-- (a OS continua com o nome dele).
-- ---------------------------------------------------------------------
alter table public.service_orders
  add column customer_id uuid references public.service_customers (id) on delete restrict,
  add column supplier_id uuid references public.service_suppliers (id) on delete set null;
create index service_orders_customer_idx on public.service_orders (customer_id);
create index service_orders_supplier_idx on public.service_orders (supplier_id);

-- ---------------------------------------------------------------------
-- Cadastros a partir das OS que já existem. Ficam os dados da OS mais nova.
-- OS com telefone incompleto não é ligada a ninguém.
-- ---------------------------------------------------------------------
-- sem isto, todas as OS apareceriam como "atualizadas agora"
alter table public.service_orders disable trigger service_orders_touch;

insert into public.service_customers (name, phone, doc, created_at)
select (array_agg(trim(s.customer_name) order by s.created_at desc))[1],
       (array_agg(trim(s.customer_phone) order by s.created_at desc))[1],
       (array_agg(nullif(trim(s.customer_doc), '') order by s.created_at desc) filter (where nullif(trim(s.customer_doc), '') is not null))[1],
       min(s.created_at)
from public.service_orders s
where length(public.phone_key(s.customer_phone)) >= 8 and public.plain_text(s.customer_name) <> ''
group by public.phone_key(s.customer_phone), public.plain_text(s.customer_name);

update public.service_orders s set customer_id = c.id
from public.service_customers c
where c.phone_key = public.phone_key(s.customer_phone) and c.name_key = public.plain_text(s.customer_name);

insert into public.service_suppliers (name, created_at)
select (array_agg(trim(s.parts_supplier) order by s.created_at desc))[1], min(s.created_at)
from public.service_orders s
where public.plain_text(s.parts_supplier) <> ''
group by public.plain_text(s.parts_supplier);

update public.service_orders s set supplier_id = f.id
from public.service_suppliers f
where f.name_key = public.plain_text(s.parts_supplier);

alter table public.service_orders enable trigger service_orders_touch;

-- ---------------------------------------------------------------------
-- Cliente de uma OS que está sendo salva: o já cadastrado com este telefone
-- e nome ou um novo. p_order: a OS que está sendo editada (vazio = OS nova).
-- Corrigir só o nome ou só o telefone da única OS do cliente corrige o
-- cadastro, em vez de criar outro.
-- ---------------------------------------------------------------------
create function public.service_customer_for(p_name text, p_phone text, p_order uuid)
returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;
  select id into v_id from public.service_customers
    where phone_key = public.phone_key(p_phone) and name_key = public.plain_text(p_name) and anonymized_at is null;
  if found then return v_id; end if;

  select c.id into v_id
    from public.service_orders s
    join public.service_customers c on c.id = s.customer_id
    where s.id = p_order
      and c.phone_key = public.phone_key(s.customer_phone) and c.name_key = public.plain_text(s.customer_name)
      and (c.phone_key = public.phone_key(p_phone) or c.name_key = public.plain_text(p_name))
      and not exists (select 1 from public.service_orders o where o.customer_id = c.id and o.id <> s.id);
  if found then
    update public.service_customers set name = trim(p_name), phone = trim(p_phone) where id = v_id;
    return v_id;
  end if;

  insert into public.service_customers (name, phone) values (trim(p_name), trim(p_phone))
    on conflict (phone_key, name_key) where anonymized_at is null do nothing
    returning id into v_id;
  if v_id is null then
    -- outra pessoa da equipe cadastrou o mesmo cliente neste instante
    select id into v_id from public.service_customers
      where phone_key = public.phone_key(p_phone) and name_key = public.plain_text(p_name) and anonymized_at is null;
  end if;
  return v_id;
end $$;

-- ---------------------------------------------------------------------
-- Abre (p_id vazio) ou edita uma OS (igual ao 0008, mais a ligação com os
-- cadastros de cliente e de fornecedor)
-- ---------------------------------------------------------------------
create or replace function public.save_service_order(p_id uuid, p_data jsonb)
returns public.service_orders
language plpgsql security invoker set search_path = ''
as $$
declare
  s public.service_orders%rowtype;
  v_new boolean := p_id is null;
  v_locked boolean := false;
  v_name text := nullif(trim(p_data ->> 'customerName'), '');
  v_phone text := nullif(trim(p_data ->> 'customerPhone'), '');
  v_device_type text := p_data ->> 'deviceType';
  v_brand text := nullif(trim(p_data ->> 'deviceBrand'), '');
  v_model text := nullif(trim(p_data ->> 'deviceModel'), '');
  v_problem text := nullif(trim(p_data ->> 'problem'), '');
  v_opened date := (p_data ->> 'openedOn')::date;
  v_due date := (p_data ->> 'dueDate')::date;
  v_warranty_type text := p_data ->> 'warrantyType';
  v_warranty_days integer;
  v_service uuid := (p_data ->> 'serviceId')::uuid;
  v_service_name text;
  v_subtotal numeric(10, 2);
  v_discount numeric(10, 2);
  v_price numeric(10, 2);
  v_parts_cost numeric(10, 2) := round((p_data ->> 'partsCost')::numeric, 2);
  v_parts_shipping numeric(10, 2) := round((p_data ->> 'partsShipping')::numeric, 2);
  v_payments jsonb := '[]'::jsonb;
  v_part_type text := p_data ->> 'partType';
  v_authorized boolean := coalesce((p_data ->> 'partAuthorized')::boolean, false);
  v_approval text := p_data ->> 'approval';
  v_approved_at timestamptz;
  v_checklist jsonb := coalesce(p_data -> 'checklist', '{}'::jsonb);
  v_doc text := nullif(trim(p_data ->> 'customerDoc'), '');
  v_customer uuid;
  v_supplier_name text := nullif(trim(p_data ->> 'supplier'), '');
  v_supplier uuid;
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;
  if jsonb_typeof(p_data) is distinct from 'object' then raise exception 'dados da OS inválidos'; end if;

  if not v_new then
    select * into s from public.service_orders where id = p_id for update;
    if not found then raise exception 'OS não encontrada'; end if;
    if exists (select 1 from public.service_customers where id = s.customer_id and anonymized_at is not null) then
      raise exception 'os dados pessoais desta OS foram apagados: ela não pode mais ser editada';
    end if;
    v_locked := s.status = 'entregue'
      or exists (select 1 from public.finance_entries where ref_kind = 'os' and ref_id = s.id);
  end if;

  -- cliente e aparelho
  if v_name is null or length(v_name) < 2 then raise exception 'informe o nome do cliente'; end if;
  if length(regexp_replace(coalesce(v_phone, ''), '\D', '', 'g')) not between 10 and 13 then
    raise exception 'informe o telefone com DDD';
  end if;
  if v_device_type is null or v_device_type not in ('celular', 'tablet') then raise exception 'escolha o tipo do aparelho'; end if;
  if v_brand is null then raise exception 'informe a marca do aparelho'; end if;
  if v_model is null then raise exception 'informe o modelo do aparelho'; end if;
  if v_problem is null then raise exception 'informe o defeito relatado'; end if;
  if v_new and v_opened is null then v_opened := (now() at time zone 'America/Fortaleza')::date; end if;
  if v_opened > (now() at time zone 'America/Fortaleza')::date then raise exception 'a data de abertura não pode ser no futuro'; end if;
  if v_due < v_opened then raise exception 'a previsão de entrega não pode ser antes da abertura'; end if;

  -- garantia (vazia só em OS antiga)
  if v_warranty_type = 'legal' then
    v_warranty_days := 90;
  elsif v_warranty_type = 'loja' then
    v_warranty_days := (p_data ->> 'warrantyDays')::integer;
    if v_warranty_days is null or v_warranty_days not between 90 and 3650 then
      raise exception 'a garantia precisa ter no mínimo 90 dias';
    end if;
  elsif v_warranty_type is not null or v_new or s.warranty_type is not null then
    raise exception 'escolha a garantia';
  end if;

  -- valores e pagamento
  if v_locked then
    v_service := s.service_id;
    v_service_name := s.service_name;
    v_subtotal := s.subtotal;
    v_discount := s.discount;
    v_price := s.price;
    v_payments := s.payments;
  else
    if v_service is not null then
      select name into v_service_name from public.repair_services where id = v_service;
      if not found then raise exception 'serviço não encontrado'; end if;
    elsif s.service_id is null then
      v_service_name := s.service_name; -- o serviço saiu do catálogo depois: mantém o nome
    end if;
    v_subtotal := round((p_data ->> 'subtotal')::numeric, 2);
    v_discount := coalesce(round((p_data ->> 'discount')::numeric, 2), 0);
    if v_subtotal is null then
      -- só OS antiga pode continuar sem valor
      if v_new or s.price is not null then raise exception 'informe o valor do serviço'; end if;
      v_discount := 0;
    else
      if v_subtotal <= 0 then raise exception 'o valor do serviço precisa ser maior que zero'; end if;
      if v_discount < 0 or v_discount >= v_subtotal then raise exception 'o desconto precisa ser menor que o valor do serviço'; end if;
      v_price := v_subtotal - v_discount;
      v_payments := public.service_payments(p_data -> 'payments', v_price);
    end if;
  end if;
  if v_parts_cost < 0 or v_parts_shipping < 0 then raise exception 'custo inválido'; end if;

  -- peça e orçamento (vazios só em OS antiga)
  if v_part_type is null then
    if v_new or s.part_type is not null then raise exception 'escolha o tipo de peça'; end if;
  elsif v_part_type not in ('sem-troca', 'original', 'compativel', 'usada') then
    raise exception 'tipo de peça inválido';
  end if;
  v_authorized := v_authorized and coalesce(v_part_type in ('compativel', 'usada'), false);
  if v_part_type in ('compativel', 'usada') and not v_authorized then
    raise exception 'o cliente precisa autorizar o uso de peça compatível ou usada (CDC, arts. 21 e 70)';
  end if;
  if v_approval is null then
    if v_new or s.approval is not null then raise exception 'informe se o orçamento foi aprovado'; end if;
  elsif v_approval not in ('aguardando', 'presencial', 'whatsapp', 'telefone', 'email') then
    raise exception 'forma de aprovação inválida';
  elsif v_approval <> 'aguardando' then
    v_approved_at := case when s.approval = v_approval then s.approved_at else now() end;
  end if;

  -- checklist: { item: ok | defeito | obs | nao-testado }
  if jsonb_typeof(v_checklist) <> 'object'
     or (select count(*) from jsonb_object_keys(v_checklist)) > 30
     or exists (select 1 from jsonb_each_text(v_checklist) c
                where c.value is null or c.value not in ('ok', 'defeito', 'obs', 'nao-testado')) then
    raise exception 'checklist inválido';
  end if;

  -- cadastro do cliente: sem mudança de nome e telefone, continua o mesmo
  v_customer := s.customer_id;
  if v_customer is null
     or public.phone_key(v_phone) <> public.phone_key(s.customer_phone)
     or public.plain_text(v_name) <> public.plain_text(s.customer_name) then
    v_customer := public.service_customer_for(v_name, v_phone, s.id);
  end if;
  update public.service_customers set doc = v_doc where id = v_customer and doc is null and v_doc is not null;

  -- fornecedor: sem mudança no nome, continua o mesmo (mesmo que o cadastro tenha mudado ou sido apagado)
  if v_supplier_name is null then
    v_supplier := null;
  elsif not v_new and public.plain_text(v_supplier_name) = public.plain_text(s.parts_supplier) then
    v_supplier := s.supplier_id;
  else
    insert into public.service_suppliers (name) values (v_supplier_name) on conflict (name_key) do nothing;
    select id into v_supplier from public.service_suppliers where name_key = public.plain_text(v_supplier_name);
  end if;

  if v_new then
    insert into public.service_orders (customer_name, customer_phone, device_type, device_brand, device_model, problem)
      values (v_name, v_phone, v_device_type, v_brand, v_model, v_problem)
      returning * into s;
    insert into public.service_events (service_order_id, status, created_by)
      values (s.id, 'recebido', public.staff_name());
  end if;

  update public.service_orders set
    customer_name = v_name,
    customer_phone = v_phone,
    customer_doc = v_doc,
    customer_id = v_customer,
    device_type = v_device_type,
    device_brand = v_brand,
    device_model = v_model,
    device_imei = nullif(trim(p_data ->> 'imei'), ''),
    -- OS encerrada não guarda a senha do aparelho
    device_password = case when s.status not in ('entregue', 'sem-conserto', 'cancelado')
                           then nullif(trim(p_data ->> 'password'), '') end,
    opened_on = v_opened,
    due_date = v_due,
    problem = v_problem,
    diagnosis = nullif(trim(p_data ->> 'diagnosis'), ''),
    technician_id = (p_data ->> 'technicianId')::uuid,
    accessories = nullif(trim(p_data ->> 'accessories'), ''),
    internal_note = case when p_data ? 'internalNote' then nullif(trim(p_data ->> 'internalNote'), '') else internal_note end,
    warranty_type = v_warranty_type,
    warranty_days = v_warranty_days,
    service_id = v_service,
    service_name = v_service_name,
    subtotal = v_subtotal,
    discount = v_discount,
    price = v_price,
    payments = v_payments,
    parts_cost = v_parts_cost,
    parts_shipping = v_parts_shipping,
    parts_supplier = v_supplier_name,
    supplier_id = v_supplier,
    part_type = v_part_type,
    part_authorized = v_authorized,
    approval = v_approval,
    approved_at = v_approved_at,
    checklist = v_checklist,
    checklist_note = nullif(trim(p_data ->> 'checklistNote'), '')
  where id = s.id
  returning * into s;
  return s;
end $$;

-- ---------------------------------------------------------------------
-- Lista de clientes, com quantidade de OS, total gasto e última visita.
--   p_filter: todos | abertas (com OS em aberto) | sem-os
--   p_sort: recentes (última visita) | nome | gasto
--   gasto = o que o cliente pagou nas OS, menos os estornos
-- ---------------------------------------------------------------------
create function public.service_customer_list(
  p_filter text default 'todos', p_search text default null, p_sort text default 'recentes', p_limit integer default 40
) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  v_search text := public.plain_text(p_search);
  -- só números: telefone (com ou sem +55) ou CPF/CNPJ
  v_digits text := case when v_search !~ '[a-z]' then public.phone_key(regexp_replace(v_search, '^\+55', '')) else '' end;
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;

  return (
    with found as materialized (
      select c.*, coalesce(o.orders, 0) as orders, coalesce(o.open, 0) as open, coalesce(o.spent, 0) as spent, o.last_visit
      from public.service_customers c
      left join (
        select s.customer_id, count(*) as orders,
               count(*) filter (where s.status not in ('entregue', 'sem-conserto', 'cancelado')) as open,
               sum(r.revenue - r.reversals) as spent,
               max(greatest(coalesce(s.opened_on, (s.created_at at time zone 'America/Fortaleza')::date),
                            (s.delivered_at at time zone 'America/Fortaleza')::date)) as last_visit
        from public.service_orders s
        left join public.service_order_results r on r.id = s.id
        where s.customer_id is not null
        group by s.customer_id
      ) o on o.customer_id = c.id
      where c.anonymized_at is null
        and (v_search = ''
             or strpos(c.name_key, v_search) > 0
             or strpos(public.plain_text(c.email), v_search) > 0
             or (v_digits <> '' and (
               strpos(regexp_replace(c.phone, '\D', '', 'g'), v_digits) > 0
               or strpos(regexp_replace(coalesce(c.doc, ''), '\D', '', 'g'), v_digits) > 0)))
    ),
    chosen as (
      select f.*, row_number() over (order by
          case when p_sort = 'nome' then f.name_key end,
          case when p_sort = 'gasto' then f.spent end desc nulls last,
          f.last_visit desc nulls last, f.created_at desc, f.id) as pos
      from found f
      where case p_filter when 'abertas' then f.open > 0 when 'sem-os' then f.orders = 0 else true end
    )
    select jsonb_build_object(
      'total', (select count(*) from chosen),
      'counts', (select jsonb_build_object('todos', count(*), 'abertas', count(*) filter (where open > 0),
                                           'sem-os', count(*) filter (where orders = 0)) from found),
      'items', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', id, 'name', name, 'phone', phone, 'doc', doc,
          'orders', orders, 'open', open, 'spent', spent, 'lastVisit', last_visit) order by pos)
        from chosen where pos <= greatest(coalesce(p_limit, 40), 1)), '[]'::jsonb)));
end $$;

-- ---------------------------------------------------------------------
-- Ficha do cliente: cadastro, total gasto e todas as OS (a mais nova
-- primeiro). Vazio se o cliente não existe.
-- ---------------------------------------------------------------------
create function public.service_customer_record(p_id uuid)
returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;
  return (
    select jsonb_build_object(
      'id', c.id, 'name', c.name, 'phone', c.phone, 'doc', c.doc, 'email', c.email, 'notes', c.notes,
      'createdAt', c.created_at, 'anonymizedAt', c.anonymized_at,
      'spent', coalesce((
        select sum(r.revenue - r.reversals)
        from public.service_order_results r join public.service_orders s on s.id = r.id
        where s.customer_id = c.id), 0),
      'orders', coalesce((
        select jsonb_agg(public.service_order_card(s) || jsonb_build_object(
                 'imei', s.device_imei, 'warrantyDays', s.warranty_days,
                 'openedOn', coalesce(s.opened_on, (s.created_at at time zone 'America/Fortaleza')::date))
               order by coalesce(s.opened_on, (s.created_at at time zone 'America/Fortaleza')::date) desc, s.number desc)
        from public.service_orders s where s.customer_id = c.id), '[]'::jsonb))
    from public.service_customers c where c.id = p_id);
end $$;

-- ---------------------------------------------------------------------
-- Apagar dados pessoais (LGPD): limpa o cadastro e as OS do cliente.
-- Ficam o aparelho, o defeito, o laudo, as datas e os valores. As fotos são
-- apagadas pelo painel. Não dá para desfazer.
-- ---------------------------------------------------------------------
create function public.anonymize_service_customer(p_id uuid)
returns void
language plpgsql security invoker set search_path = ''
as $$
declare
  c public.service_customers%rowtype;
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;
  select * into c from public.service_customers where id = p_id for update;
  if not found then raise exception 'cliente não encontrado'; end if;
  if c.anonymized_at is not null then return; end if;
  perform 1 from public.service_orders where customer_id = p_id for update;
  if exists (select 1 from public.service_orders
             where customer_id = p_id and status not in ('entregue', 'sem-conserto', 'cancelado')) then
    raise exception 'este cliente tem OS em aberto: encerre a OS antes de apagar os dados';
  end if;

  update public.service_orders
    set customer_name = 'Dados apagados', customer_phone = '', customer_doc = null,
        device_imei = null, device_password = null, public_note = null, internal_note = null
    where customer_id = p_id;
  update public.service_events e set note = null
    from public.service_orders s
    where s.id = e.service_order_id and s.customer_id = p_id and e.note is not null;
  update public.service_customers
    set name = 'Dados apagados', phone = '', doc = null, email = null, notes = null, anonymized_at = now()
    where id = p_id;
end $$;

-- ---------------------------------------------------------------------
-- Em quantas OS cada serviço e cada fornecedor aparece: { services: { id: n },
-- suppliers: { id: n } }. Serviço de OS cancelada ou sem conserto não conta.
-- ---------------------------------------------------------------------
create function public.service_catalog_usage()
returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;
  return jsonb_build_object(
    'services', coalesce((
      select jsonb_object_agg(x.service_id, x.n) from (
        select service_id, count(*) as n from public.service_orders
        where service_id is not null and status not in ('sem-conserto', 'cancelado') group by service_id) x), '{}'::jsonb),
    'suppliers', coalesce((
      select jsonb_object_agg(x.supplier_id, x.n) from (
        select supplier_id, count(*) as n from public.service_orders
        where supplier_id is not null group by supplier_id) x), '{}'::jsonb));
end $$;

-- Quem pode chamar o quê (só a equipe; nada disto é público)
revoke execute on function public.phone_key(text) from public, anon;
revoke execute on function public.service_customer_for(text, text, uuid) from public, anon;
revoke execute on function public.save_service_order(uuid, jsonb) from public, anon;
revoke execute on function public.service_customer_list(text, text, text, integer) from public, anon;
revoke execute on function public.service_customer_record(uuid) from public, anon;
revoke execute on function public.anonymize_service_customer(uuid) from public, anon;
revoke execute on function public.service_catalog_usage() from public, anon;
grant execute on function public.phone_key(text) to authenticated;
grant execute on function public.service_customer_for(text, text, uuid) to authenticated;
grant execute on function public.save_service_order(uuid, jsonb) to authenticated;
grant execute on function public.service_customer_list(text, text, text, integer) to authenticated;
grant execute on function public.service_customer_record(uuid) to authenticated;
grant execute on function public.anonymize_service_customer(uuid) to authenticated;
grant execute on function public.service_catalog_usage() to authenticated;

commit;
