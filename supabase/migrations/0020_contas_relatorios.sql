-- =====================================================================
-- Assistência técnica, fase 5: contas a pagar e relatórios.
-- - service_bills: contas da assistência. Pagar lança UMA saída no caixa;
--   desfazer tira essa saída. Conta repetida cria uma por mês.
-- - service_report: lucro do período, pelas OS entregues. É diferente do
--   caixa, que mostra o dinheiro que entrou e saiu.
-- Como usar: Supabase → SQL Editor → New query → cole este arquivo → Run.
-- (Precisa do 0019 já rodado. Rode uma vez só. Nenhum dado é apagado.)
-- =====================================================================

begin;

create table public.service_bills (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by text not null,
  description text not null check (length(trim(description)) > 0),
  category text not null check (length(trim(category)) > 0),
  amount numeric(10, 2) not null check (amount > 0),
  due_date date not null,
  supplier_id uuid references public.service_suppliers (id) on delete set null,
  supplier_name text,
  payment_method text,
  notes text,
  -- vazio = a pagar. paid_amount pode ser diferente do valor (juros, desconto)
  paid_on date,
  paid_amount numeric(10, 2) check (paid_amount > 0),
  -- conta repetida: as parcelas do mesmo grupo
  series_id uuid,
  series_pos integer,
  series_total integer,
  check ((paid_on is null) = (paid_amount is null))
);
create index service_bills_due_idx on public.service_bills (due_date);
create unique index service_bills_series_idx on public.service_bills (series_id, series_pos) where series_id is not null;

alter table public.service_bills enable row level security;
create policy "equipe" on public.service_bills for select to authenticated using ((select public.is_staff()));
-- a equipe só lê; criar, editar, pagar e apagar passam pelas funções
revoke all on public.service_bills from anon, authenticated;
grant select on public.service_bills to authenticated;

-- A conta paga é lançamento automático do caixa
alter table public.finance_entries drop constraint finance_entries_ref_kind_check;
alter table public.finance_entries add constraint finance_entries_ref_kind_check
  check (ref_kind in ('pedido', 'os', 'devolucao', 'taxa', 'reembolso', 'conta'));

-- ---------------------------------------------------------------------
-- Paga a conta: uma saída só no caixa da assistência (repetir não duplica)
-- ---------------------------------------------------------------------
create function public.pay_service_bill(p_id uuid, p_paid_on date default null, p_amount numeric default null, p_method text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  b public.service_bills%rowtype;
  v_today date := (now() at time zone 'America/Fortaleza')::date;
  v_on date := coalesce(p_paid_on, (now() at time zone 'America/Fortaleza')::date);
  v_amount numeric(10, 2);
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;
  select * into b from public.service_bills where id = p_id for update;
  if not found then raise exception 'conta não encontrada'; end if;
  if b.paid_on is not null then return; end if;
  if v_on > v_today then raise exception 'a data do pagamento não pode ser no futuro'; end if;
  v_amount := round(coalesce(p_amount, b.amount), 2);
  if v_amount <= 0 then raise exception 'o valor pago precisa ser maior que zero'; end if;
  insert into public.finance_entries (type, area, category, description, amount, date, ref_kind, ref_id)
    values ('saida', 'assistencia', b.category,
            b.description || case when b.series_total > 1 then ' (' || b.series_pos || '/' || b.series_total || ')' else '' end,
            v_amount,
            -- hoje: a hora de agora; outro dia: meio-dia
            case when v_on = v_today then now() else (v_on + time '12:00') at time zone 'America/Fortaleza' end,
            'conta', b.id)
    on conflict (ref_kind, ref_id) do nothing;
  update public.service_bills
    set paid_on = v_on, paid_amount = v_amount, payment_method = coalesce(nullif(trim(p_method), ''), payment_method)
    where id = b.id;
end $$;

create function public.undo_service_bill_payment(p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;
  perform 1 from public.service_bills where id = p_id for update;
  if not found then return; end if;
  delete from public.finance_entries where ref_kind = 'conta' and ref_id = p_id;
  update public.service_bills set paid_on = null, paid_amount = null where id = p_id;
end $$;

-- ---------------------------------------------------------------------
-- Cria (p_id vazio) ou edita uma conta em aberto.
-- Criar: "newId" (gerado na tela) impede criar duas vezes; "repeat" é o
--   número de meses; "paidOn" = já foi paga (só a primeira).
-- Editar: "next" = muda também as próximas em aberto da repetição (menos o
--   vencimento).
-- ---------------------------------------------------------------------
create function public.save_service_bill(p_id uuid, p_data jsonb)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  b public.service_bills%rowtype;
  v_id uuid := coalesce(p_id, (p_data ->> 'newId')::uuid, gen_random_uuid());
  v_description text := nullif(trim(p_data ->> 'description'), '');
  v_category text := nullif(trim(p_data ->> 'category'), '');
  v_amount numeric(10, 2) := round((p_data ->> 'amount')::numeric, 2);
  v_due date := (p_data ->> 'dueDate')::date;
  v_supplier_name text := nullif(trim(p_data ->> 'supplier'), '');
  v_supplier uuid;
  v_method text := nullif(trim(p_data ->> 'method'), '');
  v_notes text := nullif(trim(p_data ->> 'notes'), '');
  v_repeat integer := coalesce((p_data ->> 'repeat')::integer, 1);
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;
  if v_description is null then raise exception 'informe a descrição da conta'; end if;
  if v_category is null then raise exception 'escolha a categoria'; end if;
  if v_amount is null or v_amount <= 0 then raise exception 'informe um valor maior que zero'; end if;
  if v_due is null or v_due not between date '2000-01-01' and date '2100-01-01' then raise exception 'informe o vencimento'; end if;
  if v_repeat not between 1 and 60 then raise exception 'repita por no máximo 60 meses'; end if;
  v_supplier := public.service_supplier_for(v_supplier_name);

  if p_id is null then
    insert into public.service_bills (id, created_by, description, category, amount, due_date, supplier_id, supplier_name, payment_method, notes,
                                      series_id, series_pos, series_total)
      values (v_id, public.staff_name(), v_description, v_category, v_amount, v_due, v_supplier, v_supplier_name, v_method, v_notes,
              case when v_repeat > 1 then v_id end, case when v_repeat > 1 then 1 end, case when v_repeat > 1 then v_repeat end)
      on conflict (id) do nothing;
    if not found then return v_id; end if; -- clique repetido
    if v_repeat > 1 then
      -- sempre a partir do primeiro vencimento: dia 31 vira 28 em fevereiro e volta a 31 em março
      insert into public.service_bills (created_by, description, category, amount, due_date, supplier_id, supplier_name, payment_method, notes,
                                        series_id, series_pos, series_total)
        select public.staff_name(), v_description, v_category, v_amount, (v_due + make_interval(months => n - 1))::date,
               v_supplier, v_supplier_name, v_method, v_notes, v_id, n, v_repeat
        from generate_series(2, v_repeat) n;
    end if;
    if (p_data ->> 'paidOn') is not null then perform public.pay_service_bill(v_id, (p_data ->> 'paidOn')::date); end if;
    return v_id;
  end if;

  select * into b from public.service_bills where id = p_id for update;
  if not found then raise exception 'conta não encontrada'; end if;
  if b.paid_on is not null then raise exception 'esta conta já foi paga: desfaça o pagamento para editar'; end if;
  update public.service_bills
    set description = v_description, category = v_category, amount = v_amount, supplier_id = v_supplier, supplier_name = v_supplier_name,
        payment_method = v_method, notes = v_notes, due_date = case when id = p_id then v_due else due_date end
    where id = p_id
       or (coalesce((p_data ->> 'next')::boolean, false) and series_id = b.series_id and series_pos > b.series_pos and paid_on is null);
  return p_id;
end $$;

-- Apaga uma conta em aberto (p_next: e as próximas em aberto da repetição)
create function public.delete_service_bill(p_id uuid, p_next boolean default false)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  b public.service_bills%rowtype;
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;
  select * into b from public.service_bills where id = p_id for update;
  if not found then return; end if;
  if b.paid_on is not null then raise exception 'esta conta já foi paga: desfaça o pagamento para apagar'; end if;
  delete from public.service_bills
    where id = p_id or (p_next and series_id = b.series_id and series_pos > b.series_pos and paid_on is null);
end $$;

-- ---------------------------------------------------------------------
-- Lista de contas. p_filter: pagar | vencidas | pagas | todas
-- p_month ("2026-12"): pelo vencimento. Os totais respeitam mês e busca.
-- ---------------------------------------------------------------------
create function public.service_bill_list(p_filter text default 'pagar', p_month text default null, p_search text default null, p_limit integer default 40)
returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'America/Fortaleza')::date;
  v_search text := public.plain_text(p_search);
  v_from date := case when p_month ~ '^\d{4}-(0[1-9]|1[0-2])$' then (p_month || '-01')::date end;
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;
  return (
    with found as (
      select b.*, coalesce(f.name, b.supplier_name) as supplier
      from public.service_bills b left join public.service_suppliers f on f.id = b.supplier_id
      where (v_from is null or (b.due_date >= v_from and b.due_date < (v_from + interval '1 month')::date))
        and (v_search = '' or strpos(public.plain_text(concat_ws(' ', b.description, b.category, f.name, b.supplier_name, b.notes)), v_search) > 0)
    ),
    chosen as (
      -- em aberto: a que vence antes primeiro; pagas: a mais recente primeiro
      select f.*, row_number() over (order by f.paid_on is not null, f.paid_on desc, f.due_date, f.created_at, f.id) as pos
      from found f
      where case p_filter
        when 'pagar' then f.paid_on is null
        when 'vencidas' then f.paid_on is null and f.due_date < v_today
        when 'pagas' then f.paid_on is not null
        else true end
    )
    select jsonb_build_object(
      'total', (select count(*) from chosen),
      'counts', (select jsonb_build_object(
          'pagar', count(*) filter (where paid_on is null),
          'vencidas', count(*) filter (where paid_on is null and due_date < v_today),
          'pagas', count(*) filter (where paid_on is not null), 'todas', count(*)) from found),
      'sums', (select jsonb_build_object(
          'open', coalesce(sum(amount) filter (where paid_on is null), 0),
          'late', coalesce(sum(amount) filter (where paid_on is null and due_date < v_today), 0),
          'week', coalesce(sum(amount) filter (where paid_on is null and due_date between v_today and v_today + 7), 0),
          'paid', coalesce(sum(paid_amount), 0)) from found),
      'items', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', id, 'description', description, 'category', category, 'amount', amount, 'dueDate', due_date, 'supplier', supplier,
          'method', payment_method, 'notes', notes, 'paidOn', paid_on, 'paidAmount', paid_amount,
          'seriesPos', series_pos, 'seriesTotal', series_total, 'late', paid_on is null and due_date < v_today) order by pos)
        from chosen where pos <= greatest(coalesce(p_limit, 40), 1)), '[]'::jsonb)));
end $$;

-- ---------------------------------------------------------------------
-- Relatórios. Regra (para não contar duas vezes):
--   líquido = pago pelo cliente − taxas − estornos
--   lucro das OS = líquido − peças e frete usados − retornos em garantia
--   resultado = lucro das OS − perdas de peças − despesas
-- As OS contam pela data da entrega; os retornos, pela data do retorno.
-- Despesas: saídas do caixa da assistência que ainda não estão na conta.
-- Esta função diz se uma saída NÃO é despesa (taxa, estorno, compra de peça).
-- ---------------------------------------------------------------------
create function public.service_entry_in_os(e public.finance_entries)
returns boolean
language sql stable set search_path = ''
as $$
  select coalesce(e.ref_kind = 'taxa', false)
      or e.category in ('Taxas de cartão', 'Devolução', 'Peças de reparo', 'Frete de peças')
      or exists (select 1 from public.card_matches where reversal_entry = e.id);
$$;

create function public.service_report_totals(p_from date, p_to date)
returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  v_start timestamptz := p_from::timestamp at time zone 'America/Fortaleza';
  v_end timestamptz := (p_to + 1)::timestamp at time zone 'America/Fortaleza';
  v_out jsonb;
  v_profit numeric;
  v_warranty numeric;
  v_losses numeric;
  v_expenses numeric;
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;
  select jsonb_build_object('orders', count(*), 'revenue', coalesce(sum(revenue), 0), 'fees', coalesce(sum(fees), 0),
                            'reversals', coalesce(sum(reversals), 0), 'net', coalesce(sum(revenue - fees - reversals), 0),
                            'parts', coalesce(sum(parts), 0)), coalesce(sum(profit), 0)
    into v_out, v_profit
    from public.service_order_results where delivered_on between p_from and p_to;
  select coalesce(sum(part_cost + part_shipping + stock_cost), 0) into v_warranty
    from public.service_returns where returned_on between p_from and p_to;
  -- OS sem conserto: o que não voltou (peça, frete) e o que o fornecedor não devolveu
  select coalesce((select sum(coalesce(parts_cost, 0) + coalesce(parts_shipping, 0) + stock_cost)
                   from public.service_orders where parts_lost_on between p_from and p_to), 0)
       + coalesce((select sum(cost - amount) from public.part_refunds where refunded_on between p_from and p_to), 0)
    into v_losses;
  select coalesce(sum(f.amount), 0) into v_expenses from public.finance_entries f
    where f.area = 'assistencia' and f.type = 'saida' and f.date >= v_start and f.date < v_end and not public.service_entry_in_os(f);
  return v_out || jsonb_build_object('warranty', v_warranty, 'profit', v_profit - v_warranty, 'losses', v_losses,
                                     'expenses', v_expenses, 'result', v_profit - v_warranty - v_losses - v_expenses);
end $$;

create function public.service_report(p_from date, p_to date, p_prev_from date, p_prev_to date)
returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  v_start timestamptz := p_from::timestamp at time zone 'America/Fortaleza';
  v_end timestamptz := (p_to + 1)::timestamp at time zone 'America/Fortaleza';
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'período inválido'; end if;
  return (
    with done as materialized (
      select r.*, s.service_name, s.device_brand, s.device_model, s.technician_id, s.payments
      from public.service_order_results r join public.service_orders s on s.id = r.id
      where r.delivered_on between p_from and p_to
    ),
    -- uma linha por forma de pagamento; OS antiga sem forma guardada fica sem nome
    paid as (
      select d.id, coalesce(m.name, split_part(x.line ->> 'label', ' · ', 1)) as name,
             coalesce((x.line ->> 'charged')::numeric, (x.line ->> 'amount')::numeric) as amount, coalesce((x.line ->> 'fee')::numeric, 0) as fee
      from done d cross join lateral jsonb_array_elements(d.payments) x(line)
      left join public.payment_methods m on m.id::text = x.line ->> 'methodId'
      where d.revenue > 0
      union all
      select d.id, null, d.revenue, d.fees from done d where d.revenue > 0 and jsonb_array_length(d.payments) = 0
    ),
    cash as (
      select f.type, f.category, f.amount, f.ref_kind, f.type = 'saida' and not public.service_entry_in_os(f) as expense
      from public.finance_entries f
      where f.area = 'assistencia' and f.date >= v_start and f.date < v_end
    )
    select jsonb_build_object(
      'current', public.service_report_totals(p_from, p_to),
      'previous', public.service_report_totals(p_prev_from, p_prev_to),
      'expenses', coalesce((select jsonb_agg(jsonb_build_object('name', category, 'total', total) order by total desc, category)
        from (select category, sum(amount) as total from cash where expense group by category) c), '[]'::jsonb),
      -- no caixa, mas fora do lucro: compra de peças e entradas sem OS
      'partsBought', (select coalesce(sum(amount), 0) from cash where type = 'saida' and category in ('Peças de reparo', 'Frete de peças')),
      'otherIncome', (select coalesce(sum(amount), 0) from cash where type = 'entrada' and ref_kind is null),
      'payments', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'count', n, 'revenue', total, 'fees', fees) order by total desc, name)
        from (select name, count(distinct id) as n, sum(amount) as total, sum(fee) as fees from paid group by name) c), '[]'::jsonb),
      'services', coalesce((select jsonb_agg(jsonb_build_object('name', service_name, 'count', n, 'revenue', total, 'profit', gain) order by total desc, service_name)
        from (select service_name, count(*) as n, sum(revenue) as total, sum(profit) as gain from done group by service_name) c), '[]'::jsonb),
      'models', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'count', n, 'revenue', total, 'profit', gain) order by n desc, total desc, name)
        from (select max(device_brand || ' ' || device_model) as name, count(*) as n, sum(revenue) as total, sum(profit) as gain
              from done group by public.plain_text(device_brand || ' ' || device_model)) c), '[]'::jsonb),
      'technicians', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'count', n, 'revenue', total, 'profit', gain) order by total desc, name)
        from (select t.name, count(*) as n, sum(d.revenue) as total, sum(d.profit) as gain
              from done d left join public.staff t on t.id = d.technician_id group by t.id, t.name) c), '[]'::jsonb)));
end $$;

-- OS entregues no período. p_sort: recentes | lucro | prejuizo. p_limit vazio = todas (para o CSV)
create function public.service_report_orders(p_from date, p_to date, p_search text default null, p_sort text default 'recentes', p_limit integer default null)
returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  v_search text := ltrim(public.plain_text(p_search), '#');
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;
  return (
    with chosen as (
      select r.*, s.number, s.customer_name, s.device_brand || ' ' || s.device_model as device, s.service_name, t.name as technician,
             (select string_agg(x ->> 'label', ' + ') from jsonb_array_elements(s.payments) x) as payment,
             row_number() over (order by
               case when p_sort = 'lucro' then r.profit end desc nulls last,
               case when p_sort = 'prejuizo' then r.profit end,
               s.delivered_at desc, s.number desc) as pos
      from public.service_order_results r
      join public.service_orders s on s.id = r.id
      left join public.staff t on t.id = s.technician_id
      where r.delivered_on between p_from and p_to
        and (v_search = '' or strpos(public.plain_text(concat_ws(' ', s.number::text, s.customer_name, s.device_brand, s.device_model, s.service_name, t.name)), v_search) > 0)
    )
    select jsonb_build_object(
      'total', (select count(*) from chosen),
      'items', coalesce((
        select jsonb_agg(jsonb_build_object('id', id, 'number', number, 'deliveredOn', delivered_on, 'customer', customer_name, 'device', device,
          'service', service_name, 'technician', technician, 'payment', payment, 'revenue', revenue, 'fees', fees, 'reversals', reversals,
          'parts', parts, 'profit', profit) order by pos)
        from chosen where p_limit is null or pos <= greatest(p_limit, 1)), '[]'::jsonb)));
end $$;

-- ---------------------------------------------------------------------
-- Painel (igual ao 0019, mais as contas vencidas e as que vencem em 3 dias)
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
  public.save_service_bill(uuid, jsonb), public.delete_service_bill(uuid, boolean), public.pay_service_bill(uuid, date, numeric, text),
  public.undo_service_bill_payment(uuid), public.service_bill_list(text, text, text, integer),
  public.service_entry_in_os(public.finance_entries), public.service_report_totals(date, date), public.service_report(date, date, date, date),
  public.service_report_orders(date, date, text, text, integer), public.service_dashboard()
  from public, anon;
grant execute on function
  public.save_service_bill(uuid, jsonb), public.delete_service_bill(uuid, boolean), public.pay_service_bill(uuid, date, numeric, text),
  public.undo_service_bill_payment(uuid), public.service_bill_list(text, text, text, integer),
  public.service_entry_in_os(public.finance_entries), public.service_report_totals(date, date), public.service_report(date, date, date, date),
  public.service_report_orders(date, date, text, text, integer), public.service_dashboard()
  to authenticated;

commit;
