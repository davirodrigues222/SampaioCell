-- =====================================================================
-- Assistência técnica completa: garantia por OS, laudo, desconto, custos,
-- pagamento previsto com taxas, aprovação do orçamento, checklist, fotos
-- e os status "Aguardando peça" e "Cancelado".
-- Como usar: Supabase → SQL Editor → New query → cole este arquivo → Run.
-- (Precisa do 0001 ao 0007 já rodados. Rode uma vez só.)
--
-- As OS antigas continuam iguais: as colunas novas ficam vazias nelas.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- Catálogo de serviços (Configurações → Serviços da assistência)
-- ---------------------------------------------------------------------
create table public.repair_services (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 120),
  price numeric(10, 2) not null check (price > 0),
  warranty_days integer not null default 90 check (warranty_days between 90 and 3650),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.repair_services enable row level security;
create policy "equipe" on public.repair_services for all to authenticated
  using ((select public.is_staff())) with check ((select public.is_staff()));
revoke all on public.repair_services from anon;
grant select, insert, update, delete on public.repair_services to authenticated;

-- ---------------------------------------------------------------------
-- Colunas novas da OS
-- ---------------------------------------------------------------------
alter table public.service_orders
  add column customer_doc text,
  add column device_imei text,
  -- apagada quando a OS é encerrada (LGPD)
  add column device_password text,
  add column opened_on date,
  add column due_date date,
  add column diagnosis text,
  add column technician_id uuid references public.staff (id) on delete set null,
  -- vazio = OS antiga (3 meses)
  add column warranty_type text check (warranty_type in ('loja', 'legal')),
  add column warranty_days integer check (warranty_days between 90 and 3650),
  add column service_id uuid references public.repair_services (id) on delete set null,
  add column service_name text,
  -- price = subtotal - discount (o que o cliente paga)
  add column subtotal numeric(10, 2) check (subtotal > 0),
  add column discount numeric(10, 2) not null default 0 check (discount >= 0),
  add column parts_shipping numeric(10, 2) check (parts_shipping >= 0),
  add column parts_supplier text,
  add column part_type text check (part_type in ('sem-troca', 'original', 'compativel', 'usada')),
  add column part_authorized boolean not null default false,
  add column approval text check (approval in ('aguardando', 'presencial', 'whatsapp', 'telefone', 'email')),
  add column approved_at timestamptz,
  -- cópia do pagamento: [{ methodId, optionId, kind, label, amount, fee, net }]
  add column payments jsonb not null default '[]'::jsonb check (jsonb_typeof(payments) = 'array'),
  add column checklist jsonb not null default '{}'::jsonb check (jsonb_typeof(checklist) = 'object'),
  add column checklist_note text,
  add constraint service_orders_discount_below_subtotal check (subtotal is null or discount < subtotal);

-- Status novos
alter table public.service_orders drop constraint service_orders_status_check;
alter table public.service_orders add constraint service_orders_status_check
  check (status in ('recebido', 'em-analise', 'aguardando-aprovacao', 'aguardando-peca', 'em-reparo',
                    'pronto', 'entregue', 'sem-conserto', 'cancelado'));

-- ---------------------------------------------------------------------
-- Pagamento da OS: confere as formas e calcula as taxas com o que está cadastrado.
-- Entrada: [{ methodId, optionId, amount }] (uma ou duas formas).
-- ---------------------------------------------------------------------
create function public.service_payments(p_payments jsonb, p_total numeric)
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
    v_fee := round(v_amount * v_pct / 100 + v_fixed, 2);
    v_sum := v_sum + v_amount;

    v_out := v_out || jsonb_build_object(
      'methodId', m.id, 'optionId', v_opt ->> 'id', 'kind', m.kind,
      'label', m.name || case when jsonb_array_length(m.options) > 1 then ' · ' || (v_opt ->> 'label') else '' end,
      'amount', v_amount, 'fee', v_fee, 'net', v_amount - v_fee);
  end loop;

  if v_sum <> p_total then raise exception 'a soma das formas de pagamento precisa ser igual ao total'; end if;
  return v_out;
end $$;

-- ---------------------------------------------------------------------
-- Abre (p_id vazio) ou edita uma OS. Tudo ou nada.
-- Depois que a OS entra no caixa, o valor e o pagamento não mudam mais.
-- ---------------------------------------------------------------------
drop function public.create_service_order(text, text, text, text, text, text, text, numeric, text);

create function public.save_service_order(p_id uuid, p_data jsonb)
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
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;
  if jsonb_typeof(p_data) is distinct from 'object' then raise exception 'dados da OS inválidos'; end if;

  if not v_new then
    select * into s from public.service_orders where id = p_id for update;
    if not found then raise exception 'OS não encontrada'; end if;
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
    customer_doc = nullif(trim(p_data ->> 'customerDoc'), ''),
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
    parts_supplier = nullif(trim(p_data ->> 'supplier'), ''),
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
-- Muda o status. Ao entregar: grava o pagamento, lança no caixa (uma vez só)
-- e apaga a senha do aparelho.
-- ---------------------------------------------------------------------
drop function public.set_service_status(uuid, text, text);

create function public.set_service_status(p_id uuid, p_status text, p_note text default null, p_payments jsonb default null)
returns void
language plpgsql security invoker set search_path = ''
as $$
declare
  s public.service_orders%rowtype;
  v_in_cash boolean;
  v_fee numeric(10, 2);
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
    insert into public.finance_entries (type, category, description, amount, ref_kind, ref_id, ref_number)
      values ('entrada', 'Assistência técnica', 'OS #' || s.number, s.price, 'os', s.id, s.number)
      on conflict (ref_kind, ref_id) do nothing;
    select coalesce(sum((x ->> 'fee')::numeric), 0) into v_fee from jsonb_array_elements(s.payments) x;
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

-- ---------------------------------------------------------------------
-- Consulta pública: agora com o prazo de garantia da OS (vazio = 3 meses).
-- Continua sem nome, telefone, CPF, IMEI, senha, laudo, custos e anotações.
-- ---------------------------------------------------------------------
drop function public.lookup_service_order(integer, text);

create function public.lookup_service_order(p_number integer, p_last4 text)
returns table (
  number integer, device text, status text, public_note text,
  created_at timestamptz, updated_at timestamptz, delivered_at timestamptz, price numeric, warranty_days integer
)
language sql stable security definer set search_path = ''
as $$
  select s.number, s.device_brand || ' ' || s.device_model, s.status, s.public_note,
         coalesce((s.opened_on + time '12:00') at time zone 'America/Fortaleza', s.created_at),
         s.updated_at, s.delivered_at,
         case when s.status in ('aguardando-aprovacao', 'pronto', 'entregue') then s.price end,
         s.warranty_days
  from public.service_orders s
  where s.number = p_number and s.phone_last4 = regexp_replace(coalesce(p_last4, ''), '\D', '', 'g')
    and length(regexp_replace(coalesce(p_last4, ''), '\D', '', 'g')) = 4;
$$;

-- Quem pode chamar o quê
revoke execute on function public.service_payments(jsonb, numeric) from public, anon;
revoke execute on function public.save_service_order(uuid, jsonb) from public, anon;
revoke execute on function public.set_service_status(uuid, text, text, jsonb) from public, anon;
revoke execute on function public.lookup_service_order(integer, text) from public;
grant execute on function public.service_payments(jsonb, numeric) to authenticated;
grant execute on function public.save_service_order(uuid, jsonb) to authenticated;
grant execute on function public.set_service_status(uuid, text, text, jsonb) to authenticated;
grant execute on function public.lookup_service_order(integer, text) to anon, authenticated;

-- ---------------------------------------------------------------------
-- Fotos dos aparelhos: bucket privado, só a equipe vê, envia e apaga
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('os-fotos', 'os-fotos', false, 5242880, array['image/jpeg'])
on conflict (id) do nothing;

create policy "equipe vê fotos de OS" on storage.objects
  for select to authenticated using (bucket_id = 'os-fotos' and (select public.is_staff()));
create policy "equipe envia fotos de OS" on storage.objects
  for insert to authenticated with check (bucket_id = 'os-fotos' and (select public.is_staff()));
create policy "equipe apaga fotos de OS" on storage.objects
  for delete to authenticated using (bucket_id = 'os-fotos' and (select public.is_staff()));

commit;
