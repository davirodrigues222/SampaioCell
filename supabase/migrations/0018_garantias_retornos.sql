-- =====================================================================
-- Assistência técnica, fase 3: garantias e retornos.
-- - service_returns: aparelho que voltou na garantia. Só aceita OS entregue
--   e data dentro do prazo (o último dia ainda vale).
-- - service_warranty_list: OS entregues com os dias de garantia que faltam.
-- - O custo do retorno sai do lucro no mês em que o retorno aconteceu. Não
--   muda o status da OS e não mexe no caixa.
-- Como usar: Supabase → SQL Editor → New query → cole este arquivo → Run.
-- (Precisa do 0017 já rodado. Rode uma vez só. Nenhum dado é apagado.)
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- Último dia da garantia, contado da entrega. Sem prazo = OS antiga, 3 meses
-- (o mesmo de lib/warranty.ts: 30/11 + 3 meses passa para o começo de março).
-- ---------------------------------------------------------------------
create function public.service_warranty_end(p_delivered timestamptz, p_days integer)
returns date
language sql stable set search_path = ''
as $$
  select case when p_days is not null then d + p_days
              else (date_trunc('month', d::timestamp) + interval '3 months')::date + (extract(day from d)::integer - 1) end
  from (select (p_delivered at time zone 'America/Fortaleza')::date as d) x;
$$;

-- ---------------------------------------------------------------------
-- Retornos em garantia. Uma OS pode ter vários.
-- ---------------------------------------------------------------------
create table public.service_returns (
  id uuid primary key default gen_random_uuid(),
  service_order_id uuid not null references public.service_orders (id) on delete restrict,
  created_at timestamptz not null default now(),
  created_by text not null default public.staff_name(),
  returned_on date not null,
  problem text not null check (length(trim(problem)) > 0),
  part text,
  part_cost numeric(10, 2) not null default 0 check (part_cost >= 0),
  part_shipping numeric(10, 2) not null default 0 check (part_shipping >= 0),
  -- vazio = em andamento
  resolved_on date check (resolved_on >= returned_on)
);
create index service_returns_order_idx on public.service_returns (service_order_id);
create index service_returns_date_idx on public.service_returns (returned_on);
alter table public.service_returns enable row level security;
create policy "equipe" on public.service_returns for all to authenticated
  using ((select public.is_staff())) with check ((select public.is_staff()));
revoke all on public.service_returns from anon;
grant select, insert, update, delete on public.service_returns to authenticated;

-- Confere a OS e o prazo em todo retorno novo, ou quando a data dele muda
create function public.check_service_return() returns trigger
language plpgsql security invoker set search_path = ''
as $$
declare
  s public.service_orders%rowtype;
  v_today date := (now() at time zone 'America/Fortaleza')::date;
  v_end date;
begin
  if new.resolved_on > v_today then raise exception 'a data em que foi resolvido não pode ser no futuro'; end if;
  if tg_op = 'UPDATE' then
    if new.service_order_id <> old.service_order_id then raise exception 'o retorno não pode mudar de OS'; end if;
    if new.returned_on = old.returned_on then return new; end if;
  end if;
  select * into s from public.service_orders where id = new.service_order_id for share;
  if not found then raise exception 'OS não encontrada'; end if;
  if s.status <> 'entregue' or s.delivered_at is null then raise exception 'só dá para registrar retorno de OS entregue'; end if;
  v_end := public.service_warranty_end(s.delivered_at, s.warranty_days);
  if new.returned_on > v_today then raise exception 'a data do retorno não pode ser no futuro'; end if;
  if new.returned_on < (s.delivered_at at time zone 'America/Fortaleza')::date then
    raise exception 'a data do retorno não pode ser antes da entrega';
  end if;
  if new.returned_on > v_end then
    raise exception 'a garantia desta OS terminou em %', to_char(v_end, 'DD/MM/YYYY');
  end if;
  return new;
end $$;
create trigger service_returns_check before insert or update on public.service_returns
  for each row execute function public.check_service_return();

-- ---------------------------------------------------------------------
-- Garantias das OS entregues, com busca e filtro.
--   p_filter: vigentes (todas no prazo) | a-vencer (faltam até 15 dias) |
--             vencidas | retorno (com retorno em andamento) | todas
--   daysLeft: 0 = hoje é o último dia; negativo = vencida
-- ---------------------------------------------------------------------
create function public.service_warranty_list(p_filter text default 'vigentes', p_search text default null, p_limit integer default 40)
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
               sum(part_cost + part_shipping) as cost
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

-- ---------------------------------------------------------------------
-- Painel da assistência (igual ao 0016, mais os retornos: o custo dos que
-- aconteceram no mês sai do lucro do mês)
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

  select coalesce(sum(part_cost + part_shipping), 0) into v_warranty from public.service_returns
    where returned_on >= v_month and returned_on < (v_month + interval '1 month')::date;
  v_out := v_out || jsonb_build_object(
    'warrantyCost', v_warranty,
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
revoke execute on function public.service_warranty_end(timestamptz, integer) from public, anon;
revoke execute on function public.check_service_return() from public, anon;
revoke execute on function public.service_warranty_list(text, text, integer) from public, anon;
revoke execute on function public.service_dashboard() from public, anon;
grant execute on function public.service_warranty_end(timestamptz, integer) to authenticated;
grant execute on function public.service_warranty_list(text, text, integer) to authenticated;
grant execute on function public.service_dashboard() to authenticated;

commit;
