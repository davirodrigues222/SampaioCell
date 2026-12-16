-- =====================================================================
-- Assistência técnica, fase 1: painel próprio e lista de OS no banco.
-- - service_goals: meta de lucro de cada mês.
-- - service_order_results: quanto cada OS entregue rendeu (pago, taxas,
--   estornos, peças e lucro). Base do painel e, depois, dos relatórios.
-- - service_dashboard e service_order_list: as contas e os filtros são
--   feitos aqui, então continuam certos com qualquer quantidade de OS.
-- - Entregar de novo uma OS que voltou de status não muda mais a data da
--   entrega (a garantia e o mês do lucro contam da primeira entrega).
-- Como usar: Supabase → SQL Editor → New query → cole este arquivo → Run.
-- (Precisa do 0015 já rodado. Rode uma vez só. Nenhum dado é apagado.)
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- Meta de lucro do mês. Vale também para os meses seguintes, até mudar.
-- ---------------------------------------------------------------------
create table public.service_goals (
  month date primary key check (extract(day from month) = 1),
  -- vazio = sem meta a partir deste mês
  amount numeric(10, 2) check (amount > 0),
  updated_at timestamptz not null default now(),
  updated_by text not null default public.staff_name()
);
alter table public.service_goals enable row level security;
create policy "equipe" on public.service_goals for all to authenticated
  using ((select public.is_staff())) with check ((select public.is_staff()));
revoke all on public.service_goals from anon;
grant select, insert, update, delete on public.service_goals to authenticated;

-- ---------------------------------------------------------------------
-- Texto para comparar: sem acento, minúsculo e sem espaço sobrando
-- ---------------------------------------------------------------------
create function public.plain_text(p_text text)
returns text
language sql immutable set search_path = ''
as $$
  select translate(lower(regexp_replace(trim(coalesce(p_text, '')), '\s+', ' ', 'g')),
                   'áàâãäéèêëíìîïóòôõöúùûüçñ', 'aaaaaeeeeiiiiooooouuuucn');
$$;

-- ---------------------------------------------------------------------
-- Resultado de cada OS entregue (dia da entrega no horário de Fortaleza)
--   lucro = pago pelo cliente − taxas − estornos − peças e frete
-- ---------------------------------------------------------------------
create view public.service_order_results with (security_invoker = true) as
select
  s.id,
  (s.delivered_at at time zone 'America/Fortaleza')::date as delivered_on,
  coalesce(e.amount, 0) as revenue,
  coalesce(t.amount, 0) as fees,
  coalesce(r.amount, 0) as reversals,
  coalesce(s.parts_cost, 0) + coalesce(s.parts_shipping, 0) as parts,
  coalesce(e.amount, 0) - coalesce(t.amount, 0) - coalesce(r.amount, 0)
    - coalesce(s.parts_cost, 0) - coalesce(s.parts_shipping, 0) as profit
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

revoke all on public.service_order_results from anon;
grant select on public.service_order_results to authenticated;

-- ---------------------------------------------------------------------
-- Uma OS nas listas. Atrasada = previsão vencida e conserto em andamento
-- (pronta para retirar não conta: está esperando o cliente).
-- ---------------------------------------------------------------------
create function public.service_order_late(p_status text, p_due date)
returns boolean
language sql stable set search_path = ''
as $$
  select coalesce(p_due < (now() at time zone 'America/Fortaleza')::date, false)
    and p_status in ('recebido', 'em-analise', 'aguardando-aprovacao', 'aguardando-peca', 'em-reparo');
$$;

create function public.service_order_card(s public.service_orders)
returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object(
    'id', s.id, 'number', s.number, 'status', s.status,
    'deviceType', s.device_type, 'device', s.device_brand || ' ' || s.device_model,
    'customer', s.customer_name, 'problem', s.problem, 'price', s.price,
    'createdAt', s.created_at, 'dueDate', s.due_date, 'deliveredAt', s.delivered_at,
    'late', public.service_order_late(s.status, s.due_date));
$$;

-- ---------------------------------------------------------------------
-- Painel da assistência
-- ---------------------------------------------------------------------
create function public.service_dashboard()
returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'America/Fortaleza')::date;
  v_month date := date_trunc('month', now() at time zone 'America/Fortaleza')::date;
  v_out jsonb;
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

  v_out := v_out || (
    select jsonb_build_object('delivered', count(*), 'revenue', coalesce(sum(revenue), 0), 'profit', coalesce(sum(profit), 0))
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
-- Lista de OS com busca, filtros e ordem. Devolve as primeiras p_limit e
-- quantas há em cada status (com a busca e os outros filtros aplicados).
--   p_status: abertas | atrasadas | todas | um status
--   p_technician: id do técnico, ou "sem" (OS sem técnico)
--   p_base: a data do período é a da "abertura" ou a da "entrega"
--   p_sort: recentes | antigas | valor
-- ---------------------------------------------------------------------
create function public.service_order_list(
  p_status text default 'abertas', p_search text default null, p_technician text default null,
  p_base text default 'abertura', p_from date default null, p_to date default null,
  p_sort text default 'recentes', p_limit integer default 40
) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  v_search text := public.plain_text(p_search);
  -- só números (nº da OS, telefone ou CPF); com letras, os números fazem parte do modelo
  v_digits text := case when v_search !~ '[a-z]' then regexp_replace(v_search, '\D', '', 'g') else '' end;
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;

  return (
    with found as materialized (
      select s.id, s.status, s.number, s.price, public.service_order_late(s.status, s.due_date) as late,
             coalesce((s.opened_on + time '12:00') at time zone 'America/Fortaleza', s.created_at) as opened_at
      from public.service_orders s
      where (v_search = ''
             or strpos(public.plain_text(s.customer_name), v_search) > 0
             or strpos(public.plain_text(s.device_brand || ' ' || s.device_model), v_search) > 0
             or (v_digits <> '' and (
               strpos(s.number::text, v_digits) > 0
               or strpos(regexp_replace(s.customer_phone, '\D', '', 'g'), v_digits) > 0
               or strpos(regexp_replace(coalesce(s.customer_doc, ''), '\D', '', 'g'), v_digits) > 0)))
        and (p_technician is null
             or (p_technician = 'sem' and s.technician_id is null)
             or s.technician_id::text = p_technician)
        and ((p_from is null and p_to is null) or (
          case when p_base = 'entrega' then (s.delivered_at at time zone 'America/Fortaleza')::date
               else coalesce(s.opened_on, (s.created_at at time zone 'America/Fortaleza')::date) end
          between coalesce(p_from, '-infinity'::date) and coalesce(p_to, 'infinity'::date)))
    ),
    chosen as (
      select f.*, row_number() over (order by
          case when p_sort = 'valor' then f.price end desc nulls last,
          case when p_sort = 'antigas' then f.opened_at end,
          case when p_sort = 'antigas' then f.number end,
          f.opened_at desc, f.number desc) as pos
      from found f
      where case p_status
        when 'todas' then true
        when 'abertas' then f.status not in ('entregue', 'sem-conserto', 'cancelado')
        when 'atrasadas' then f.late
        else f.status = p_status end
    )
    select jsonb_build_object(
      'total', (select count(*) from chosen),
      'late', (select count(*) from found where late),
      'byStatus', coalesce((select jsonb_object_agg(c.status, c.n) from (select status, count(*) as n from found group by status) c), '{}'::jsonb),
      'items', coalesce((
        select jsonb_agg(public.service_order_card(s) order by c.pos)
        from chosen c join public.service_orders s on s.id = c.id
        where c.pos <= greatest(coalesce(p_limit, 40), 1)), '[]'::jsonb)));
end $$;

-- ---------------------------------------------------------------------
-- Muda o status (igual ao 0010, mas a data da entrega é sempre a primeira)
-- ---------------------------------------------------------------------
create or replace function public.set_service_status(p_id uuid, p_status text, p_note text default null, p_payments jsonb default null)
returns void
language plpgsql security invoker set search_path = ''
as $$
declare
  s public.service_orders%rowtype;
  v_in_cash boolean;
  v_fee numeric(10, 2);
  v_surcharge numeric(10, 2);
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

  update public.service_orders
    set status = p_status,
        payments = s.payments,
        delivered_at = case when p_status = 'entregue' then coalesce(delivered_at, now()) else delivered_at end,
        device_password = case when p_status in ('entregue', 'sem-conserto', 'cancelado') then null else device_password end
    where id = s.id;
  insert into public.service_events (service_order_id, status, note, created_by)
    values (s.id, p_status, nullif(trim(p_note), ''), public.staff_name());
end $$;

-- Quem pode chamar o quê (só a equipe; nada disto é público)
revoke execute on function public.plain_text(text) from public, anon;
revoke execute on function public.service_order_late(text, date) from public, anon;
revoke execute on function public.service_order_card(public.service_orders) from public, anon;
revoke execute on function public.service_dashboard() from public, anon;
revoke execute on function public.service_order_list(text, text, text, text, date, date, text, integer) from public, anon;
revoke execute on function public.set_service_status(uuid, text, text, jsonb) from public, anon;
grant execute on function public.plain_text(text) to authenticated;
grant execute on function public.service_order_late(text, date) to authenticated;
grant execute on function public.service_order_card(public.service_orders) to authenticated;
grant execute on function public.service_dashboard() to authenticated;
grant execute on function public.service_order_list(text, text, text, text, date, date, text, integer) to authenticated;
grant execute on function public.set_service_status(uuid, text, text, jsonb) to authenticated;

commit;
