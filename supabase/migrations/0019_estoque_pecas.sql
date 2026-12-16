-- =====================================================================
-- Assistência técnica, fase 4: estoque de peças (separado do da loja).
-- - repair_parts e repair_part_moves: peças e movimentos. O saldo e o custo
--   só mudam pelas funções daqui, que gravam o movimento junto; ninguém
--   altera a quantidade direto na tabela, e ela nunca fica negativa.
-- - service_order_parts: peças do estoque usadas em cada OS ou retorno, com
--   o custo do momento.
-- - Ao cancelar ou encerrar sem conserto: as peças do estoque voltam ou não,
--   e a peça comprada para a OS pode ter sido devolvida ao fornecedor
--   (part_refunds), ficado no estoque ou sido perdida.
-- Como usar: Supabase → SQL Editor → New query → cole este arquivo → Run.
-- (Precisa do 0018 já rodado. Rode uma vez só. Nenhum dado é apagado.)
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- Peças
-- ---------------------------------------------------------------------
create table public.repair_parts (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  name text not null check (length(trim(name)) > 0),
  models text,
  code text,
  category text,
  supplier_id uuid references public.service_suppliers (id) on delete set null,
  quantity integer not null default 0 check (quantity >= 0),
  min_stock integer not null default 0 check (min_stock >= 0),
  -- custo médio de uma unidade
  cost numeric(12, 4) not null default 0 check (cost >= 0),
  notes text,
  active boolean not null default true
);
create unique index repair_parts_code_idx on public.repair_parts (public.plain_text(code)) where code is not null;

create table public.repair_part_moves (
  id bigint generated always as identity primary key,
  part_id uuid not null references public.repair_parts (id) on delete restrict,
  created_at timestamptz not null default now(),
  created_by text not null,
  kind text not null check (kind in ('entrada', 'ajuste', 'os', 'devolucao')),
  delta integer not null,
  -- saldo depois do movimento
  balance integer not null check (balance >= 0),
  unit_cost numeric(12, 4) not null,
  supplier_id uuid references public.service_suppliers (id) on delete set null,
  service_order_id uuid references public.service_orders (id) on delete restrict,
  reason text
);
create index repair_part_moves_part_idx on public.repair_part_moves (part_id, id desc);

-- Peças do estoque em cada OS (return_id vazio) ou retorno em garantia
create table public.service_order_parts (
  id uuid primary key default gen_random_uuid(),
  service_order_id uuid not null references public.service_orders (id) on delete restrict,
  return_id uuid references public.service_returns (id) on delete restrict,
  part_id uuid not null references public.repair_parts (id) on delete restrict,
  name text not null,
  quantity integer not null check (quantity > 0),
  unit_cost numeric(12, 4) not null
);
create unique index service_order_parts_order_idx on public.service_order_parts (service_order_id, part_id) where return_id is null;
create unique index service_order_parts_return_idx on public.service_order_parts (return_id, part_id) where return_id is not null;
create index service_order_parts_part_idx on public.service_order_parts (part_id);

-- Peça comprada para uma OS e devolvida ao fornecedor
create table public.part_refunds (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by text not null,
  service_order_id uuid not null references public.service_orders (id) on delete restrict,
  supplier_id uuid references public.service_suppliers (id) on delete set null,
  supplier_name text,
  -- quanto a peça custou e quanto o fornecedor devolve
  cost numeric(10, 2) not null check (cost > 0),
  amount numeric(10, 2) not null check (amount >= 0),
  -- vazio = aguardando o reembolso
  refunded_on date
);
create index part_refunds_order_idx on public.part_refunds (service_order_id);

alter table public.repair_parts enable row level security;
alter table public.repair_part_moves enable row level security;
alter table public.service_order_parts enable row level security;
alter table public.part_refunds enable row level security;
create policy "equipe" on public.repair_parts for all to authenticated
  using ((select public.is_staff())) with check ((select public.is_staff()));
create policy "equipe" on public.repair_part_moves for select to authenticated using ((select public.is_staff()));
create policy "equipe" on public.service_order_parts for select to authenticated using ((select public.is_staff()));
create policy "equipe" on public.part_refunds for select to authenticated using ((select public.is_staff()));
revoke all on public.repair_parts, public.repair_part_moves, public.service_order_parts, public.part_refunds from anon, authenticated;
-- a equipe só lê; peça sem nenhum movimento pode ser apagada. O resto passa pelas funções.
grant select, delete on public.repair_parts to authenticated;
grant select on public.repair_part_moves, public.service_order_parts, public.part_refunds to authenticated;

-- ---------------------------------------------------------------------
-- Na OS e no retorno: custo total das peças do estoque. Na OS encerrada sem
-- conserto, o dia em que as peças que não voltaram viraram perda.
-- ---------------------------------------------------------------------
alter table public.service_orders
  add column stock_cost numeric(10, 2) not null default 0 check (stock_cost >= 0),
  add column parts_lost_on date;
alter table public.service_returns
  add column stock_cost numeric(10, 2) not null default 0 check (stock_cost >= 0);

-- Reembolso do fornecedor também é lançamento automático do caixa
alter table public.finance_entries drop constraint finance_entries_ref_kind_check;
alter table public.finance_entries add constraint finance_entries_ref_kind_check
  check (ref_kind in ('pedido', 'os', 'devolucao', 'taxa', 'reembolso'));

-- ---------------------------------------------------------------------
-- Fornecedor pelo nome: o cadastrado ou um novo (vazio = nenhum)
-- ---------------------------------------------------------------------
create function public.service_supplier_for(p_name text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;
  if public.plain_text(p_name) = '' then return null; end if;
  insert into public.service_suppliers (name) values (trim(p_name)) on conflict (name_key) do nothing;
  select id into v_id from public.service_suppliers where name_key = public.plain_text(p_name);
  return v_id;
end $$;

-- ---------------------------------------------------------------------
-- Entrada de peças: soma ao saldo e recalcula o custo médio.
-- p_order: a peça sobrou de uma OS encerrada sem conserto.
-- ---------------------------------------------------------------------
create function public.repair_part_entry(p_id uuid, p_quantity integer, p_cost numeric, p_supplier text default null,
                                         p_reason text default null, p_order uuid default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  p public.repair_parts%rowtype;
  v_supplier uuid;
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;
  if p_quantity is null or p_quantity not between 1 and 100000 then raise exception 'informe a quantidade, maior que zero'; end if;
  if p_cost is null or p_cost < 0 then raise exception 'informe o custo de cada peça'; end if;
  v_supplier := public.service_supplier_for(p_supplier);
  select * into p from public.repair_parts where id = p_id for update;
  if not found then raise exception 'peça não encontrada'; end if;
  update public.repair_parts
    set quantity = p.quantity + p_quantity,
        cost = round((p.quantity * p.cost + p_quantity * p_cost) / (p.quantity + p_quantity), 4),
        supplier_id = coalesce(supplier_id, v_supplier)
    where id = p.id;
  insert into public.repair_part_moves (part_id, created_by, kind, delta, balance, unit_cost, supplier_id, service_order_id, reason)
    values (p.id, public.staff_name(), 'entrada', p_quantity, p.quantity + p_quantity, p_cost, v_supplier, p_order, nullif(trim(p_reason), ''));
end $$;

-- ---------------------------------------------------------------------
-- Ajuste por contagem: p_counted é quanto há de verdade. p_cost (opcional)
-- corrige o custo médio.
-- ---------------------------------------------------------------------
create function public.repair_part_adjust(p_id uuid, p_counted integer, p_reason text, p_cost numeric default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  p public.repair_parts%rowtype;
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;
  if p_counted is null or p_counted not between 0 and 100000 then raise exception 'informe quantas peças você contou'; end if;
  if nullif(trim(p_reason), '') is null then raise exception 'informe o motivo do ajuste'; end if;
  if p_cost < 0 then raise exception 'custo inválido'; end if;
  select * into p from public.repair_parts where id = p_id for update;
  if not found then raise exception 'peça não encontrada'; end if;
  if p.quantity = p_counted and coalesce(p_cost, p.cost) = p.cost then raise exception 'nada mudou: o saldo já é %', p.quantity; end if;
  update public.repair_parts set quantity = p_counted, cost = coalesce(p_cost, cost) where id = p.id;
  insert into public.repair_part_moves (part_id, created_by, kind, delta, balance, unit_cost, reason)
    values (p.id, public.staff_name(), 'ajuste', p_counted - p.quantity, p_counted, coalesce(p_cost, p.cost), trim(p_reason));
end $$;

-- ---------------------------------------------------------------------
-- Cadastra (p_id vazio) ou edita uma peça. A quantidade inicial entra como
-- movimento; depois, o saldo só muda por entrada, ajuste ou OS.
-- ---------------------------------------------------------------------
create function public.save_repair_part(p_id uuid, p_data jsonb)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid := p_id;
  v_supplier uuid;
  v_quantity integer := coalesce((p_data ->> 'quantity')::integer, 0);
  v_cost numeric := coalesce((p_data ->> 'cost')::numeric, 0);
  v_min integer := coalesce((p_data ->> 'minStock')::integer, 0);
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;
  if nullif(trim(p_data ->> 'name'), '') is null then raise exception 'informe o nome da peça'; end if;
  if v_min < 0 then raise exception 'estoque mínimo inválido'; end if;
  if v_quantity < 0 or v_cost < 0 then raise exception 'quantidade ou custo inválido'; end if;
  v_supplier := public.service_supplier_for(p_data ->> 'supplier');
  if v_id is null then
    insert into public.repair_parts (name, cost) values (trim(p_data ->> 'name'), v_cost) returning id into v_id;
  end if;
  update public.repair_parts set
    name = trim(p_data ->> 'name'),
    models = nullif(trim(p_data ->> 'models'), ''),
    code = nullif(trim(p_data ->> 'code'), ''),
    category = nullif(trim(p_data ->> 'category'), ''),
    supplier_id = v_supplier,
    min_stock = v_min,
    notes = nullif(trim(p_data ->> 'notes'), ''),
    active = coalesce((p_data ->> 'active')::boolean, true)
  where id = v_id;
  if not found then raise exception 'peça não encontrada'; end if;
  if p_id is null and v_quantity > 0 then
    perform public.repair_part_entry(v_id, v_quantity, v_cost, p_data ->> 'supplier', 'Estoque inicial');
  end if;
  return v_id;
exception when unique_violation then
  raise exception 'já existe uma peça com este código';
end $$;

-- ---------------------------------------------------------------------
-- Deixa as peças do estoque de uma OS (ou de um retorno dela) iguais a
-- p_lines: [{ partId, quantity }]. Baixa ou devolve só a diferença. O que sai
-- leva o custo médio do momento; o que volta, volta pelo custo com que saiu.
-- As peças são travadas sempre na mesma ordem: duas pessoas salvando ao mesmo
-- tempo não deixam o saldo negativo.
-- ---------------------------------------------------------------------
create function public.apply_part_lines(p_order uuid, p_return uuid, p_lines jsonb)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  s public.service_orders%rowtype;
  p public.repair_parts%rowtype;
  r record;
  v_diff integer;
  v_total numeric;
  v_reason text := case when p_return is not null then 'Retorno em garantia' end;
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;
  select * into s from public.service_orders where id = p_order for update;
  if not found then raise exception 'OS não encontrada'; end if;
  if p_return is not null and not exists (select 1 from public.service_returns where id = p_return and service_order_id = p_order) then
    raise exception 'retorno não encontrado';
  end if;
  if jsonb_typeof(p_lines) is distinct from 'array' then raise exception 'confira as peças e as quantidades'; end if;
  if jsonb_array_length(p_lines) > 50
     or exists (select 1 from jsonb_array_elements(p_lines) x
                where x ->> 'partId' is null or coalesce((x ->> 'quantity')::integer, 0) not between 1 and 1000) then
    raise exception 'confira as peças e as quantidades';
  end if;

  for r in
    select coalesce(n.part_id, l.part_id) as part_id, coalesce(n.quantity, 0) as new_q, coalesce(l.quantity, 0) as old_q,
           l.id as line_id, l.unit_cost
    from (select (x ->> 'partId')::uuid as part_id, sum((x ->> 'quantity')::integer)::integer as quantity
          from jsonb_array_elements(p_lines) x group by 1) n
    full join (select * from public.service_order_parts
               where service_order_id = p_order and return_id is not distinct from p_return) l on l.part_id = n.part_id
    order by 1
  loop
    v_diff := r.new_q - r.old_q;
    continue when v_diff = 0;
    if p_return is null and (s.status in ('entregue', 'sem-conserto', 'cancelado')
       or exists (select 1 from public.finance_entries where ref_kind = 'os' and ref_id = s.id)) then
      raise exception 'esta OS já foi encerrada: as peças do estoque não mudam mais';
    end if;
    select * into p from public.repair_parts where id = r.part_id for update;
    if not found then raise exception 'peça não encontrada no estoque'; end if;

    if v_diff > 0 then
      if p.quantity < v_diff then
        raise exception 'estoque insuficiente de "%": só tem %', p.name, p.quantity;
      end if;
      update public.repair_parts set quantity = quantity - v_diff where id = p.id;
      insert into public.repair_part_moves (part_id, created_by, kind, delta, balance, unit_cost, service_order_id, reason)
        values (p.id, public.staff_name(), 'os', -v_diff, p.quantity - v_diff, p.cost, s.id, v_reason);
      if r.line_id is null then
        insert into public.service_order_parts (service_order_id, return_id, part_id, name, quantity, unit_cost)
          values (s.id, p_return, p.id, p.name, r.new_q, p.cost);
      else
        update public.service_order_parts
          set quantity = r.new_q, unit_cost = round((r.old_q * r.unit_cost + v_diff * p.cost) / r.new_q, 4)
          where id = r.line_id;
      end if;
    else
      update public.repair_parts
        set quantity = p.quantity - v_diff,
            cost = round((p.quantity * p.cost - v_diff * r.unit_cost) / (p.quantity - v_diff), 4)
        where id = p.id;
      insert into public.repair_part_moves (part_id, created_by, kind, delta, balance, unit_cost, service_order_id, reason)
        values (p.id, public.staff_name(), 'devolucao', -v_diff, p.quantity - v_diff, r.unit_cost, s.id, v_reason);
      if r.new_q = 0 then
        delete from public.service_order_parts where id = r.line_id;
      else
        update public.service_order_parts set quantity = r.new_q where id = r.line_id;
      end if;
    end if;
  end loop;

  select coalesce(round(sum(quantity * unit_cost), 2), 0) into v_total from public.service_order_parts
    where service_order_id = p_order and return_id is not distinct from p_return;
  if p_return is null then
    update public.service_orders set stock_cost = v_total where id = p_order and stock_cost <> v_total;
  else
    update public.service_returns set stock_cost = v_total where id = p_return and stock_cost <> v_total;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Reembolso do fornecedor: p_amount é quanto ele devolveu (0 = não devolveu
-- nada). Entra uma vez só no caixa da assistência.
-- ---------------------------------------------------------------------
create function public.settle_part_refund(p_id uuid, p_amount numeric)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  f public.part_refunds%rowtype;
  v_number integer;
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;
  if p_amount is null or p_amount < 0 then raise exception 'informe quanto o fornecedor devolveu'; end if;
  select * into f from public.part_refunds where id = p_id for update;
  if not found then raise exception 'devolução não encontrada'; end if;
  if f.refunded_on is not null then return; end if;
  select number into v_number from public.service_orders where id = f.service_order_id;
  if round(p_amount, 2) > 0 then
    insert into public.finance_entries (type, area, category, description, amount, ref_kind, ref_id, ref_number)
      values ('entrada', 'assistencia', 'Devolução de fornecedor',
              'Peça devolvida da OS #' || v_number || coalesce(' · ' || f.supplier_name, ''), round(p_amount, 2), 'reembolso', f.id, v_number)
      on conflict (ref_kind, ref_id) do nothing;
  end if;
  update public.part_refunds set amount = round(p_amount, 2), refunded_on = (now() at time zone 'America/Fortaleza')::date where id = f.id;
end $$;

-- Desfaz o último passo: o recebimento (sai do caixa) ou, se ainda aguarda o
-- reembolso, a própria devolução (o custo volta para a OS).
create function public.undo_part_refund(p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  f public.part_refunds%rowtype;
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;
  select * into f from public.part_refunds where id = p_id for update;
  if not found then return; end if;
  if f.refunded_on is not null then
    delete from public.finance_entries where ref_kind = 'reembolso' and ref_id = f.id;
    update public.part_refunds set refunded_on = null, amount = case when amount = 0 then cost else amount end where id = f.id;
    return;
  end if;
  update public.service_orders
    set parts_cost = coalesce(parts_cost, 0) + f.cost,
        parts_lost_on = case when status in ('sem-conserto', 'cancelado') then coalesce(parts_lost_on, (now() at time zone 'America/Fortaleza')::date) end
    where id = f.service_order_id;
  delete from public.part_refunds where id = f.id;
end $$;

-- ---------------------------------------------------------------------
-- Retorno em garantia, com as peças do estoque usadas nele
-- ---------------------------------------------------------------------
create function public.save_service_return(p_id uuid, p_data jsonb)
returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare
  v_id uuid := p_id;
  v_order uuid := (p_data ->> 'orderId')::uuid;
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;
  if v_id is null then
    insert into public.service_returns (service_order_id, returned_on, problem, part, part_cost, part_shipping, resolved_on)
      values (v_order, (p_data ->> 'returnedOn')::date, trim(p_data ->> 'problem'), nullif(trim(p_data ->> 'part'), ''),
              coalesce((p_data ->> 'partCost')::numeric, 0), coalesce((p_data ->> 'partShipping')::numeric, 0), (p_data ->> 'resolvedOn')::date)
      returning id into v_id;
  else
    update public.service_returns set
      returned_on = (p_data ->> 'returnedOn')::date, problem = trim(p_data ->> 'problem'), part = nullif(trim(p_data ->> 'part'), ''),
      part_cost = coalesce((p_data ->> 'partCost')::numeric, 0), part_shipping = coalesce((p_data ->> 'partShipping')::numeric, 0),
      resolved_on = (p_data ->> 'resolvedOn')::date
    where id = v_id returning service_order_id into v_order;
    if not found then raise exception 'retorno não encontrado'; end if;
  end if;
  if p_data ? 'parts' then perform public.apply_part_lines(v_order, v_id, p_data -> 'parts'); end if;
  return v_id;
end $$;

-- Apaga o retorno; as peças do estoque usadas nele voltam
create function public.delete_service_return(p_id uuid)
returns void
language plpgsql security invoker set search_path = ''
as $$
declare
  v_order uuid;
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;
  select service_order_id into v_order from public.service_returns where id = p_id;
  if not found then return; end if;
  perform public.apply_part_lines(v_order, p_id, '[]'::jsonb);
  delete from public.service_returns where id = p_id;
end $$;

-- ---------------------------------------------------------------------
-- Abre ou edita uma OS (igual ao 0017, mais as peças do estoque: "parts").
-- OS encerrada mantém as peças que tinha, como os valores.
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

  -- peças do estoque: só em OS em andamento (a encerrada mantém as que tinha)
  if p_data ? 'parts' and not v_locked and s.status not in ('entregue', 'sem-conserto', 'cancelado') then
    perform public.apply_part_lines(s.id, null, p_data -> 'parts');
    select * into s from public.service_orders where id = s.id;
  end if;
  return s;
end $$;

-- ---------------------------------------------------------------------
-- Muda o status (igual ao 0016, mais o destino das peças). Ao cancelar ou
-- encerrar sem conserto uma OS com peças, p_parts é obrigatório:
--   { "back": [id das peças do estoque que voltam],
--     "outside": { "outcome": "devolvida" | "estoque" | "perdida",
--                  devolvida: "amount", "received"
--                  estoque: "partId" ou "partName", "quantity" } }
-- ---------------------------------------------------------------------
drop function public.set_service_status(uuid, text, text, jsonb);

create function public.set_service_status(p_id uuid, p_status text, p_note text default null, p_payments jsonb default null, p_parts jsonb default null)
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
        payments = s.payments,
        delivered_at = case when p_status = 'entregue' then coalesce(delivered_at, now()) else delivered_at end,
        device_password = case when p_status in ('entregue', 'sem-conserto', 'cancelado') then null else device_password end
    where id = s.id;
  insert into public.service_events (service_order_id, status, note, created_by)
    values (s.id, p_status, nullif(trim(p_note), ''), public.staff_name());
end $$;

-- ---------------------------------------------------------------------
-- Resultado de cada OS entregue (igual ao 0016, mais as peças do estoque)
-- ---------------------------------------------------------------------
create or replace view public.service_order_results with (security_invoker = true) as
select
  s.id,
  (s.delivered_at at time zone 'America/Fortaleza')::date as delivered_on,
  coalesce(e.amount, 0) as revenue,
  coalesce(t.amount, 0) as fees,
  coalesce(r.amount, 0) as reversals,
  coalesce(s.parts_cost, 0) + coalesce(s.parts_shipping, 0) + s.stock_cost as parts,
  coalesce(e.amount, 0) - coalesce(t.amount, 0) - coalesce(r.amount, 0)
    - coalesce(s.parts_cost, 0) - coalesce(s.parts_shipping, 0) - s.stock_cost as profit
from public.service_orders s
left join public.finance_entries e on e.ref_kind = 'os' and e.ref_id = s.id
left join public.finance_entries t on t.ref_kind = 'taxa' and t.ref_id = s.id
left join lateral (
  select sum(f.amount) as amount
  from public.card_matches m
  join public.finance_entries f on f.id = m.reversal_entry
  where m.ref_kind = 'os' and m.ref_id = s.id
) r on true
where s.delivered_at is not null and (s.status = 'entregue' or e.id is not null);

-- ---------------------------------------------------------------------
-- Lista de peças. Os totais são de todas as peças ativas.
--   p_filter: todas | repor (no mínimo ou menos) | baixo (igual, sem as zeradas) | zeradas | inativas
--   p_sort: nome | quantidade | valor (parado em estoque)
-- ---------------------------------------------------------------------
create function public.repair_part_list(p_filter text default 'todas', p_search text default null, p_category text default null,
                                        p_sort text default 'nome', p_limit integer default 40)
returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  v_search text := public.plain_text(p_search);
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;
  return (
    with chosen as (
      select p.*, row_number() over (order by
          case when p_sort = 'quantidade' then p.quantity end,
          case when p_sort = 'valor' then p.quantity * p.cost end desc nulls last,
          public.plain_text(p.name), p.id) as pos
      from public.repair_parts p
      where case p_filter
              when 'inativas' then not p.active
              when 'repor' then p.active and p.min_stock > 0 and p.quantity <= p.min_stock
              when 'baixo' then p.active and p.quantity > 0 and p.quantity <= p.min_stock
              when 'zeradas' then p.active and p.quantity = 0
              else p.active end
        and (p_category is null or p.category = p_category)
        -- todas as palavras da busca, em qualquer campo: "tela a15"
        and not exists (select 1 from regexp_split_to_table(v_search, ' ') w
                        where strpos(public.plain_text(concat_ws(' ', p.name, p.models, p.code, p.category)), w) = 0)
    )
    select jsonb_build_object(
      'total', (select count(*) from chosen),
      'stats', (select jsonb_build_object(
          'registered', count(*),
          'low', count(*) filter (where quantity > 0 and quantity <= min_stock),
          'out', count(*) filter (where quantity = 0),
          'value', coalesce(round(sum(quantity * cost), 2), 0)) from public.repair_parts where active),
      'categories', coalesce((select jsonb_agg(c order by c) from (select distinct category as c from public.repair_parts where category is not null) x), '[]'::jsonb),
      'items', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', id, 'name', name, 'models', models, 'code', code, 'category', category,
          'quantity', quantity, 'minStock', min_stock, 'cost', cost, 'active', active) order by pos)
        from chosen where pos <= greatest(coalesce(p_limit, 40), 1)), '[]'::jsonb)));
end $$;

-- Ficha da peça com os movimentos mais recentes
create function public.repair_part_record(p_id uuid, p_limit integer default 40)
returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;
  return (
    select jsonb_build_object(
      'id', p.id, 'name', p.name, 'models', p.models, 'code', p.code, 'category', p.category,
      'quantity', p.quantity, 'minStock', p.min_stock, 'cost', p.cost, 'active', p.active, 'notes', p.notes,
      'supplier', f.name,
      'totalMoves', (select count(*) from public.repair_part_moves where part_id = p.id),
      'moves', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', m.id, 'at', m.created_at, 'by', m.created_by, 'kind', m.kind, 'delta', m.delta, 'balance', m.balance,
          'unitCost', m.unit_cost, 'reason', m.reason, 'supplier', mf.name, 'orderId', m.service_order_id, 'orderNumber', o.number) order by m.id desc)
        from (select * from public.repair_part_moves where part_id = p.id order by id desc limit greatest(coalesce(p_limit, 40), 1)) m
        left join public.service_suppliers mf on mf.id = m.supplier_id
        left join public.service_orders o on o.id = m.service_order_id), '[]'::jsonb))
    from public.repair_parts p left join public.service_suppliers f on f.id = p.supplier_id
    where p.id = p_id);
end $$;

-- Peças do estoque e devoluções ao fornecedor de uma OS
create function public.service_order_stock(p_order uuid)
returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;
  return jsonb_build_object(
    'parts', coalesce((
      select jsonb_agg(jsonb_build_object('partId', l.part_id, 'returnId', l.return_id, 'name', l.name, 'quantity', l.quantity,
                                          'unitCost', l.unit_cost, 'available', p.quantity) order by l.name)
      from public.service_order_parts l join public.repair_parts p on p.id = l.part_id
      where l.service_order_id = p_order), '[]'::jsonb),
    'refunds', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'orderId', r.service_order_id, 'supplier', r.supplier_name, 'cost', r.cost,
                                          'amount', r.amount, 'createdAt', r.created_at, 'refundedOn', r.refunded_on) order by r.created_at desc)
      from public.part_refunds r where r.service_order_id = p_order), '[]'::jsonb));
end $$;

-- Devoluções a fornecedores: aguardando | recebidas | todas
create function public.part_refund_list(p_filter text default 'aguardando', p_search text default null, p_limit integer default 40)
returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  v_search text := ltrim(public.plain_text(p_search), '#');
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;
  return (
    with found as (
      select r.*, s.number, s.device_brand || ' ' || s.device_model as device
      from public.part_refunds r join public.service_orders s on s.id = r.service_order_id
      where v_search = ''
         or strpos(public.plain_text(concat_ws(' ', s.number::text, r.supplier_name, s.device_brand, s.device_model, s.customer_name)), v_search) > 0
    ),
    chosen as (
      select f.*, row_number() over (order by f.refunded_on is not null, f.created_at desc, f.id) as pos from found f
      where case p_filter when 'aguardando' then f.refunded_on is null when 'recebidas' then f.refunded_on is not null else true end
    )
    select jsonb_build_object(
      'total', (select count(*) from chosen),
      'counts', (select jsonb_build_object('aguardando', count(*) filter (where refunded_on is null),
                                           'recebidas', count(*) filter (where refunded_on is not null), 'todas', count(*)) from found),
      'pending', (select coalesce(sum(amount), 0) from public.part_refunds where refunded_on is null),
      'items', coalesce((
        select jsonb_agg(jsonb_build_object('id', id, 'orderId', service_order_id, 'number', number, 'device', device, 'supplier', supplier_name,
                                            'cost', cost, 'amount', amount, 'createdAt', created_at, 'refundedOn', refunded_on) order by pos)
        from chosen where pos <= greatest(coalesce(p_limit, 40), 1)), '[]'::jsonb)));
end $$;

-- ---------------------------------------------------------------------
-- Garantias e painel (iguais ao 0018, contando as peças do estoque usadas
-- nos retornos; o painel avisa peças no mínimo e reembolsos a receber)
-- ---------------------------------------------------------------------
create or replace function public.service_warranty_list(p_filter text default 'vigentes', p_search text default null, p_limit integer default 40)
returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'America/Fortaleza')::date;
  v_search text := public.plain_text(p_search);
  v_digits text := case when v_search !~ '[a-z]' then regexp_replace(v_search, '\D', '', 'g') else '' end;
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;

  return (
    with found as materialized (
      select s.id, s.number, w.ends_on, w.ends_on - v_today as days_left,
             coalesce(r.n, 0) as returns, coalesce(r.open, 0) as open_returns, coalesce(r.cost, 0) as returns_cost
      from public.service_orders s
      cross join lateral (select public.service_warranty_end(s.delivered_at, s.warranty_days) as ends_on) w
      left join (
        select service_order_id, count(*) as n, count(*) filter (where resolved_on is null) as open,
               sum(part_cost + part_shipping + stock_cost) as cost
        from public.service_returns group by service_order_id
      ) r on r.service_order_id = s.id
      where s.status = 'entregue' and s.delivered_at is not null
        and (v_search = ''
             or strpos(public.plain_text(s.customer_name), v_search) > 0
             or strpos(public.plain_text(s.device_brand || ' ' || s.device_model), v_search) > 0
             or (v_digits <> '' and (
               strpos(s.number::text, v_digits) > 0
               or strpos(regexp_replace(s.customer_phone, '\D', '', 'g'), v_digits) > 0)))
    ),
    chosen as (
      -- no prazo: a que vence antes primeiro; depois as vencidas, da mais recente para a mais antiga
      select f.*, row_number() over (order by f.days_left < 0, abs(f.days_left), f.number desc) as pos
      from found f
      where case p_filter
        when 'vigentes' then f.days_left >= 0
        when 'a-vencer' then f.days_left between 0 and 15
        when 'vencidas' then f.days_left < 0
        when 'retorno' then f.open_returns > 0
        else true end
    )
    select jsonb_build_object(
      'total', (select count(*) from chosen),
      'counts', (select jsonb_build_object(
          'todas', count(*), 'vigentes', count(*) filter (where days_left >= 0),
          'a-vencer', count(*) filter (where days_left between 0 and 15),
          'vencidas', count(*) filter (where days_left < 0),
          'retorno', count(*) filter (where open_returns > 0)) from found),
      'items', coalesce((
        select jsonb_agg(public.service_order_card(s) || jsonb_build_object(
                 'warrantyDays', s.warranty_days, 'endsOn', c.ends_on, 'daysLeft', c.days_left,
                 'returns', c.returns, 'openReturns', c.open_returns, 'returnsCost', c.returns_cost) order by c.pos)
        from chosen c join public.service_orders s on s.id = c.id
        where c.pos <= greatest(coalesce(p_limit, 40), 1)), '[]'::jsonb)));
end $$;

create or replace function public.service_dashboard()
returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'America/Fortaleza')::date;
  v_month date := date_trunc('month', now() at time zone 'America/Fortaleza')::date;
  v_out jsonb;
  v_warranty numeric;
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;

  select jsonb_build_object(
    'open', count(*) filter (where status not in ('entregue', 'sem-conserto', 'cancelado')),
    'awaitingApproval', count(*) filter (where status = 'aguardando-aprovacao'),
    'awaitingPart', count(*) filter (where status = 'aguardando-peca'),
    'ready', count(*) filter (where status = 'pronto'),
    'late', count(*) filter (where public.service_order_late(status, due_date)))
    into v_out from public.service_orders;

  v_out := v_out || (
    select jsonb_build_object('receivedToday', coalesce(sum(amount), 0)) from public.finance_entries
    where area = 'assistencia' and type = 'entrada'
      and date >= (v_today::timestamp at time zone 'America/Fortaleza')
      and date < ((v_today + 1)::timestamp at time zone 'America/Fortaleza'));

  select coalesce(sum(part_cost + part_shipping + stock_cost), 0) into v_warranty from public.service_returns
    where returned_on >= v_month and returned_on < (v_month + interval '1 month')::date;
  v_out := v_out || jsonb_build_object(
    'warrantyCost', v_warranty,
    'lowParts', (select count(*) from public.repair_parts where active and min_stock > 0 and quantity <= min_stock),
    'pendingRefunds', (select count(*) from public.part_refunds where refunded_on is null),
    'openReturns', (select count(*) from public.service_returns where resolved_on is null));

  v_out := v_out || (
    select jsonb_build_object('delivered', count(*), 'revenue', coalesce(sum(revenue), 0), 'profit', coalesce(sum(profit), 0) - v_warranty)
    from public.service_order_results
    where delivered_on >= v_month and delivered_on < (v_month + interval '1 month')::date);

  v_out := v_out || jsonb_build_object(
    'month', to_char(v_month, 'YYYY-MM'),
    'goal', (select amount from public.service_goals where month <= v_month order by month desc limit 1),
    'attention', coalesce((
      select jsonb_agg(public.service_order_card(x) order by public.service_order_late(x.status, x.due_date) desc, x.due_date nulls last, x.created_at)
      from (
        select s.* from public.service_orders s
        where public.service_order_late(s.status, s.due_date)
           or s.status in ('recebido', 'aguardando-aprovacao', 'aguardando-peca', 'pronto')
        order by public.service_order_late(s.status, s.due_date) desc, s.due_date nulls last, s.created_at
        limit 8
      ) x), '[]'::jsonb));
  return v_out;
end $$;

-- Quem pode chamar o quê (só a equipe; nada disto é público)
revoke execute on function
  public.service_supplier_for(text), public.repair_part_entry(uuid, integer, numeric, text, text, uuid),
  public.repair_part_adjust(uuid, integer, text, numeric), public.save_repair_part(uuid, jsonb),
  public.apply_part_lines(uuid, uuid, jsonb), public.settle_part_refund(uuid, numeric), public.undo_part_refund(uuid),
  public.save_service_return(uuid, jsonb), public.delete_service_return(uuid), public.save_service_order(uuid, jsonb),
  public.set_service_status(uuid, text, text, jsonb, jsonb), public.repair_part_list(text, text, text, text, integer),
  public.repair_part_record(uuid, integer), public.service_order_stock(uuid), public.part_refund_list(text, text, integer),
  public.service_warranty_list(text, text, integer), public.service_dashboard()
  from public, anon;
grant execute on function
  public.service_supplier_for(text), public.repair_part_entry(uuid, integer, numeric, text, text, uuid),
  public.repair_part_adjust(uuid, integer, text, numeric), public.save_repair_part(uuid, jsonb),
  public.apply_part_lines(uuid, uuid, jsonb), public.settle_part_refund(uuid, numeric), public.undo_part_refund(uuid),
  public.save_service_return(uuid, jsonb), public.delete_service_return(uuid), public.save_service_order(uuid, jsonb),
  public.set_service_status(uuid, text, text, jsonb, jsonb), public.repair_part_list(text, text, text, text, integer),
  public.repair_part_record(uuid, integer), public.service_order_stock(uuid), public.part_refund_list(text, text, integer),
  public.service_warranty_list(text, text, integer), public.service_dashboard()
  to authenticated;

commit;
