-- =====================================================================
-- Assistência técnica, fase 6: orçamento rápido pelo WhatsApp (sem OS).
-- - service_quotes: orçamento com 1 a 6 opções de preço. O cliente abre um
--   link secreto, escolhe uma opção e autoriza, ou recusa.
-- - Quem não é da equipe só chega a UM orçamento, com o código do link, pelas
--   funções public_quote e answer_public_quote. Elas mostram só o primeiro
--   nome e nada interno. Ninguém de fora consegue listar orçamentos.
-- - Orçamento autorizado abre no máximo uma OS (open_quote_order).
-- - Apagar dados pessoais (LGPD) limpa também os orçamentos do cliente.
-- Como usar: Supabase → SQL Editor → New query → cole este arquivo → Run.
-- (Precisa do 0020 já rodado. Rode uma vez só. Nenhum dado é apagado.)
-- =====================================================================

begin;

create table public.service_quotes (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by text not null,
  -- código do link: 32 letras e números sorteados
  token text not null unique default replace(gen_random_uuid()::text, '-', ''),
  -- muda a cada edição: o cliente não autoriza um preço que já mudou
  revision integer not null default 1,
  customer_name text not null,
  customer_phone text not null,
  device_type text not null check (device_type in ('celular', 'tablet')),
  device_brand text not null,
  device_model text not null,
  service_id uuid references public.repair_services (id) on delete set null,
  service_name text not null,
  warranty_days integer not null check (warranty_days between 90 and 3650),
  gift text,
  payment_text text,
  note text,
  -- [{ "quality", "price", "description" }]
  options jsonb not null check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) between 1 and 6),
  -- vazio = sem validade (o link para de funcionar em 90 dias)
  valid_days integer check (valid_days in (3, 7, 15, 30)),
  valid_until date,
  link_expires_at timestamptz not null default now() + interval '90 days',
  status text not null default 'aguardando' check (status in ('aguardando', 'autorizado', 'recusado')),
  -- posição da opção escolhida (0 = a primeira)
  chosen integer,
  refuse_reason text,
  answered_at timestamptz,
  -- "cliente" (pelo link) ou o nome de quem da equipe registrou
  answered_by text,
  service_order_id uuid unique references public.service_orders (id) on delete set null,
  anonymized_at timestamptz,
  check ((status = 'aguardando') = (answered_at is null)),
  check ((status = 'autorizado') = (chosen is not null))
);
create index service_quotes_created_idx on public.service_quotes (created_at desc);

alter table public.service_quotes enable row level security;
create policy "equipe" on public.service_quotes for select to authenticated using ((select public.is_staff()));
-- a equipe só lê; todo o resto passa pelas funções. Visitante não tem acesso nenhum à tabela.
revoke all on public.service_quotes from anon, authenticated;
grant select on public.service_quotes to authenticated;

-- Situação de agora: aguardando | autorizado | recusado | vencido
create function public.service_quote_state(q public.service_quotes)
returns text
language sql stable set search_path = ''
as $$
  select case when q.status <> 'aguardando' then q.status
              when q.link_expires_at <= now() or q.valid_until < (now() at time zone 'America/Fortaleza')::date then 'vencido'
              else 'aguardando' end;
$$;

-- Orçamento como o painel mostra
create function public.service_quote_card(q public.service_quotes)
returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object(
    'id', q.id, 'createdAt', q.created_at, 'createdBy', q.created_by, 'token', q.token, 'state', public.service_quote_state(q),
    'name', q.customer_name, 'phone', q.customer_phone, 'deviceType', q.device_type, 'brand', q.device_brand, 'model', q.device_model,
    'serviceId', q.service_id, 'service', q.service_name, 'warrantyDays', q.warranty_days, 'gift', q.gift, 'payment', q.payment_text,
    'note', q.note, 'options', q.options, 'validDays', q.valid_days, 'validUntil', q.valid_until, 'linkExpiresAt', q.link_expires_at,
    'chosen', q.chosen, 'refuseReason', q.refuse_reason, 'answeredAt', q.answered_at, 'answeredBy', q.answered_by,
    'orderId', q.service_order_id, 'orderNumber', (select number from public.service_orders where id = q.service_order_id),
    'erased', q.anonymized_at is not null);
$$;

-- ---------------------------------------------------------------------
-- Cria (p_id vazio) ou edita um orçamento que ainda aguarda resposta.
-- "newId" (gerado na tela) impede criar duas vezes. A validade conta de hoje.
-- ---------------------------------------------------------------------
create function public.save_service_quote(p_id uuid, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  q public.service_quotes%rowtype;
  v_id uuid := coalesce(p_id, (p_data ->> 'newId')::uuid, gen_random_uuid());
  v_name text := nullif(trim(p_data ->> 'name'), '');
  v_phone text := nullif(trim(p_data ->> 'phone'), '');
  v_brand text := nullif(trim(p_data ->> 'brand'), '');
  v_model text := nullif(trim(p_data ->> 'model'), '');
  v_service_id uuid := (p_data ->> 'serviceId')::uuid;
  v_service text := nullif(trim(p_data ->> 'service'), '');
  v_warranty integer := (p_data ->> 'warrantyDays')::integer;
  v_days integer := (p_data ->> 'validDays')::integer;
  v_options jsonb := '[]'::jsonb;
  v_price numeric(10, 2);
  x jsonb;
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;
  if v_name is null then raise exception 'informe o nome do cliente'; end if;
  if length(regexp_replace(coalesce(v_phone, ''), '\D', '', 'g')) not between 10 and 13 then raise exception 'informe o WhatsApp com DDD'; end if;
  if coalesce(p_data ->> 'deviceType', '') not in ('celular', 'tablet') then raise exception 'escolha o tipo do aparelho'; end if;
  if v_brand is null or v_model is null then raise exception 'informe a marca e o modelo do aparelho'; end if;
  if v_service is null then raise exception 'informe o serviço'; end if;
  if v_warranty is null or v_warranty not between 90 and 3650 then raise exception 'a garantia precisa ter no mínimo 90 dias'; end if;
  if v_days is not null and v_days not in (3, 7, 15, 30) then raise exception 'validade inválida'; end if;
  if jsonb_typeof(p_data -> 'options') is distinct from 'array' or jsonb_array_length(p_data -> 'options') not between 1 and 6 then
    raise exception 'coloque de 1 a 6 opções de preço';
  end if;
  for x in select * from jsonb_array_elements(p_data -> 'options') loop
    v_price := round((x ->> 'price')::numeric, 2);
    if v_price is null or v_price <= 0 then raise exception 'cada opção precisa de um valor maior que zero'; end if;
    v_options := v_options || jsonb_build_object('quality', nullif(left(trim(x ->> 'quality'), 60), ''), 'price', v_price,
                                                 'description', nullif(left(trim(x ->> 'description'), 300), ''));
  end loop;

  if p_id is null then
    insert into public.service_quotes (id, created_by, customer_name, customer_phone, device_type, device_brand, device_model, service_name, warranty_days, options)
      values (v_id, public.staff_name(), v_name, v_phone, p_data ->> 'deviceType', v_brand, v_model, v_service, v_warranty, v_options)
      on conflict (id) do nothing;
    if not found then -- clique repetido
      select * into q from public.service_quotes where id = v_id;
      return public.service_quote_card(q);
    end if;
  else
    select * into q from public.service_quotes where id = p_id for update;
    if not found then raise exception 'orçamento não encontrado'; end if;
    if public.service_quote_state(q) <> 'aguardando' then
      raise exception 'este orçamento já foi respondido ou venceu: faça um novo com os mesmos dados';
    end if;
  end if;

  update public.service_quotes set
    customer_name = v_name, customer_phone = v_phone, device_type = p_data ->> 'deviceType', device_brand = v_brand, device_model = v_model,
    service_id = v_service_id, service_name = v_service, warranty_days = v_warranty,
    gift = nullif(trim(p_data ->> 'gift'), ''), payment_text = nullif(trim(p_data ->> 'payment'), ''), note = nullif(trim(p_data ->> 'note'), ''),
    options = v_options, valid_days = v_days, valid_until = (now() at time zone 'America/Fortaleza')::date + v_days,
    revision = case when p_id is null then 1 else revision + 1 end
  where id = v_id
  returning * into q;
  return public.service_quote_card(q);
end $$;

-- Apaga um orçamento que não virou OS
create function public.delete_service_quote(p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;
  if exists (select 1 from public.service_quotes where id = p_id and service_order_id is not null) then
    raise exception 'este orçamento já virou OS e não pode ser apagado';
  end if;
  delete from public.service_quotes where id = p_id and service_order_id is null;
end $$;

-- ---------------------------------------------------------------------
-- Lista. p_filter: aguardando | autorizado | recusado | vencido | todos
-- ---------------------------------------------------------------------
create function public.service_quote_list(p_filter text default 'todos', p_search text default null, p_limit integer default 40)
returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  v_search text := public.plain_text(p_search);
  v_digits text := case when v_search !~ '[a-z]' then regexp_replace(v_search, '\D', '', 'g') else '' end;
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;
  return (
    with found as materialized (
      select q as quote, q.id, q.created_at, q.answered_at, q.service_order_id, public.service_quote_state(q) as state
      from public.service_quotes q
      where v_search = ''
         or strpos(public.plain_text(concat_ws(' ', q.customer_name, q.device_brand, q.device_model, q.service_name)), v_search) > 0
         or (v_digits <> '' and strpos(public.phone_key(q.customer_phone), public.phone_key(v_digits)) > 0)
    ),
    chosen as (
      -- autorizado sem OS primeiro (falta abrir a OS); depois, o mais recente
      select f.*, row_number() over (order by not (f.state = 'autorizado' and f.service_order_id is null), coalesce(f.answered_at, f.created_at) desc, f.id) as pos
      from found f where p_filter = 'todos' or f.state = p_filter
    )
    select jsonb_build_object(
      'total', (select count(*) from chosen),
      'counts', (select jsonb_build_object(
          'todos', count(*), 'aguardando', count(*) filter (where state = 'aguardando'), 'autorizado', count(*) filter (where state = 'autorizado'),
          'recusado', count(*) filter (where state = 'recusado'), 'vencido', count(*) filter (where state = 'vencido')) from found),
      'items', coalesce((select jsonb_agg(public.service_quote_card(quote) order by pos) from chosen
                         where pos <= greatest(coalesce(p_limit, 40), 1)), '[]'::jsonb)));
end $$;

create function public.service_quote_record(p_id uuid)
returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;
  return (select public.service_quote_card(q) from public.service_quotes q where q.id = p_id);
end $$;

-- ---------------------------------------------------------------------
-- Página do cliente. Só o primeiro nome; nunca telefone, quem criou, motivo
-- da recusa ou qualquer dado interno. Código errado ou link expirado = nada.
-- ---------------------------------------------------------------------
create function public.public_quote(p_token text)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'firstName', split_part(trim(q.customer_name), ' ', 1), 'device', q.device_brand || ' ' || q.device_model, 'service', q.service_name,
    'warrantyDays', q.warranty_days, 'gift', q.gift, 'payment', q.payment_text, 'note', q.note, 'options', q.options,
    'validUntil', q.valid_until, 'state', public.service_quote_state(q), 'chosen', q.chosen, 'revision', q.revision)
  from public.service_quotes q
  where q.token = p_token and q.link_expires_at > now() and q.anonymized_at is null;
$$;

-- Grava a resposta uma vez só. p_option vazio = recusa.
create function public.record_quote_answer(p_id uuid, p_option integer, p_reason text, p_by text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  q public.service_quotes%rowtype;
begin
  select * into q from public.service_quotes where id = p_id for update;
  if not found then raise exception 'orçamento não encontrado'; end if;
  if public.service_quote_state(q) <> 'aguardando' then raise exception 'este orçamento já foi respondido ou venceu'; end if;
  if p_option is not null and p_option not between 0 and jsonb_array_length(q.options) - 1 then raise exception 'escolha uma das opções'; end if;
  update public.service_quotes
    set status = case when p_option is null then 'recusado' else 'autorizado' end, chosen = p_option,
        refuse_reason = case when p_option is null then nullif(left(trim(p_reason), 500), '') end,
        answered_at = now(), answered_by = p_by
    where id = q.id;
end $$;

-- Resposta do cliente. Devolve o orçamento como ficou (repetir não muda nada).
create function public.answer_public_quote(p_token text, p_revision integer, p_option integer default null, p_reason text default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  q public.service_quotes%rowtype;
begin
  select * into q from public.service_quotes
    where token = p_token and link_expires_at > now() and anonymized_at is null for update;
  if not found then return null; end if;
  if public.service_quote_state(q) = 'aguardando' then
    if p_revision is distinct from q.revision then raise exception 'o orçamento mudou: confira os valores e responda de novo'; end if;
    perform public.record_quote_answer(q.id, p_option, p_reason, 'cliente');
  end if;
  return public.public_quote(p_token);
end $$;

-- Resposta registrada pela equipe (o cliente respondeu por mensagem)
create function public.register_quote_answer(p_id uuid, p_option integer default null, p_reason text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;
  perform public.record_quote_answer(p_id, p_option, p_reason, public.staff_name());
end $$;

-- ---------------------------------------------------------------------
-- Abre a OS de um orçamento autorizado: tudo ou nada, no máximo uma
-- ---------------------------------------------------------------------
create function public.open_quote_order(p_quote uuid, p_data jsonb)
returns public.service_orders
language plpgsql security definer set search_path = ''
as $$
declare
  q public.service_quotes%rowtype;
  s public.service_orders%rowtype;
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;
  select * into q from public.service_quotes where id = p_quote for update;
  if not found then raise exception 'orçamento não encontrado'; end if;
  if q.service_order_id is not null then
    raise exception 'este orçamento já virou a OS #%', (select number from public.service_orders where id = q.service_order_id);
  end if;
  if q.status <> 'autorizado' or q.anonymized_at is not null then raise exception 'só orçamento autorizado abre OS'; end if;
  s := public.save_service_order(null, p_data);
  -- a aprovação vale desde a resposta do cliente
  if s.approval <> 'aguardando' then
    update public.service_orders set approved_at = q.answered_at where id = s.id returning * into s;
  end if;
  update public.service_quotes set service_order_id = s.id where id = q.id;
  return s;
end $$;

-- ---------------------------------------------------------------------
-- Apagar dados pessoais (igual ao 0017, mais os orçamentos do cliente: os
-- que viraram OS dele e os do mesmo telefone). O link deles para de abrir.
-- ---------------------------------------------------------------------
create function public.erase_customer_quotes(p_customer uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_phone text;
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;
  select phone_key into v_phone from public.service_customers where id = p_customer;
  update public.service_quotes
    set customer_name = 'Dados apagados', customer_phone = '', note = null, refuse_reason = null, anonymized_at = now(),
        link_expires_at = least(link_expires_at, now())
    where anonymized_at is null
      and (service_order_id in (select id from public.service_orders where customer_id = p_customer)
           or (coalesce(v_phone, '') <> '' and public.phone_key(customer_phone) = v_phone));
end $$;

create or replace function public.anonymize_service_customer(p_id uuid)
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

  perform public.erase_customer_quotes(p_id); -- antes de limpar o telefone do cadastro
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
-- Painel (igual ao 0020, mais os orçamentos autorizados sem OS)
-- ---------------------------------------------------------------------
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
    'lateBills', (select count(*) from public.service_bills where paid_on is null and due_date < v_today),
    'dueBills', (select count(*) from public.service_bills where paid_on is null and due_date between v_today and v_today + 3),
    'authorizedQuotes', (select count(*) from public.service_quotes where status = 'autorizado' and service_order_id is null and anonymized_at is null),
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

-- ---------------------------------------------------------------------
-- Quem pode chamar o quê
-- ---------------------------------------------------------------------
revoke execute on function
  public.save_service_quote(uuid, jsonb), public.delete_service_quote(uuid), public.service_quote_list(text, text, integer),
  public.service_quote_record(uuid), public.register_quote_answer(uuid, integer, text), public.open_quote_order(uuid, jsonb),
  public.service_quote_state(public.service_quotes), public.service_quote_card(public.service_quotes),
  public.erase_customer_quotes(uuid), public.anonymize_service_customer(uuid), public.service_dashboard()
  from public, anon;
grant execute on function
  public.save_service_quote(uuid, jsonb), public.delete_service_quote(uuid), public.service_quote_list(text, text, integer),
  public.service_quote_record(uuid), public.register_quote_answer(uuid, integer, text), public.open_quote_order(uuid, jsonb),
  public.service_quote_state(public.service_quotes), public.service_quote_card(public.service_quotes),
  public.erase_customer_quotes(uuid), public.anonymize_service_customer(uuid), public.service_dashboard()
  to authenticated;
-- só por dentro das outras funções
revoke execute on function public.record_quote_answer(uuid, integer, text, text) from public, anon, authenticated;
-- as únicas abertas ao visitante, e só com o código do link
revoke execute on function public.public_quote(text), public.answer_public_quote(text, integer, integer, text) from public;
grant execute on function public.public_quote(text), public.answer_public_quote(text, integer, integer, text) to anon, authenticated;

commit;
