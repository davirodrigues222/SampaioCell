-- =====================================================================
-- Limpeza dos testes, passo 2: APAGAR. Rode o passo 1 antes e confira.
--
-- APAGA: vendas e pedidos, ordens de serviço, orçamentos, garantias e
--   retornos, clientes da assistência, contas a pagar, os dois caixas,
--   conferência da maquininha, histórico do estoque, peças, serviços,
--   fornecedores, metas e todos os produtos, menos a capinha de R$ 30.
-- MANTÉM: a capinha de R$ 30 (com o estoque de agora), formas de pagamento
--   com as maquininhas e taxas, equipe e logins.
-- A próxima venda e a próxima OS voltam a ser a #1001.
--
-- Antes de apagar, guarda uma cópia de tudo em "copia_testes", que o site e
-- o painel não enxergam. Se qualquer coisa falhar, nada é apagado.
-- Trava: não roda depois de 24/12/2026, nem uma segunda vez enquanto a cópia
-- existir, para nunca apagar dados de verdade por engano.
-- Como usar: Supabase → SQL Editor → New query → cole este arquivo → Run.
-- =====================================================================
begin;

do $$
begin
  if now() >= timestamptz '2026-12-25 00:00-03' then
    raise exception 'Esta limpeza venceu em 24/12/2026. Nada foi apagado.';
  end if;
  if to_regnamespace('copia_testes') is not null then
    raise exception 'A limpeza já foi feita. Nada foi apagado agora.';
  end if;
  if (select count(*) from public.products where price = 30 and name ilike '%capinha%') <> 1 then
    raise exception 'Não achei exatamente uma capinha de R$ 30. Nada foi apagado.';
  end if;
end $$;

-- ninguém grava nada entre a cópia e a limpeza
lock table public.orders, public.service_orders, public.service_customers, public.service_quotes, public.service_bills,
  public.finance_entries, public.card_matches, public.stock_moves, public.repair_part_moves,
  public.products, public.repair_parts, public.repair_services, public.service_suppliers, public.service_goals in access exclusive mode;

create schema copia_testes;
revoke all on schema copia_testes from public;
create table copia_testes.orders as table public.orders;
create table copia_testes.order_items as table public.order_items;
create table copia_testes.order_events as table public.order_events;
create table copia_testes.stock_moves as table public.stock_moves;
create table copia_testes.service_customers as table public.service_customers;
create table copia_testes.service_orders as table public.service_orders;
create table copia_testes.service_events as table public.service_events;
create table copia_testes.service_returns as table public.service_returns;
create table copia_testes.service_order_parts as table public.service_order_parts;
create table copia_testes.repair_part_moves as table public.repair_part_moves;
create table copia_testes.part_refunds as table public.part_refunds;
create table copia_testes.service_quotes as table public.service_quotes;
create table copia_testes.service_bills as table public.service_bills;
create table copia_testes.finance_entries as table public.finance_entries;
create table copia_testes.card_matches as table public.card_matches;
create table copia_testes.products as table public.products;
create table copia_testes.repair_parts as table public.repair_parts;
create table copia_testes.repair_services as table public.repair_services;
create table copia_testes.service_suppliers as table public.service_suppliers;
create table copia_testes.service_goals as table public.service_goals;

-- sem "cascade": se outra tabela depender destas, o banco recusa em vez de apagar junto
truncate public.orders, public.order_items, public.order_events, public.stock_moves,
  public.service_customers, public.service_orders, public.service_events, public.service_returns,
  public.service_order_parts, public.repair_part_moves, public.part_refunds,
  public.service_quotes, public.service_bills, public.finance_entries, public.card_matches,
  public.repair_parts, public.repair_services, public.service_suppliers, public.service_goals
  restart identity;

delete from public.products where not (price = 30 and name ilike '%capinha%');

commit;

-- Confere: a primeira parte tem que estar zerada
select 'vendas' as o_que, count(*) as quantos from public.orders
union all select 'ordens de serviço', count(*) from public.service_orders
union all select 'orçamentos', count(*) from public.service_quotes
union all select 'clientes', count(*) from public.service_customers
union all select 'contas a pagar', count(*) from public.service_bills
union all select 'lançamentos dos caixas', count(*) from public.finance_entries
union all select 'peças', count(*) from public.repair_parts
union all select 'serviços', count(*) from public.repair_services
union all select 'fornecedores', count(*) from public.service_suppliers
union all select 'FICA: ' || name, count(*) from public.products group by name
union all select 'FICA: forma de pagamento ' || name, count(*) from public.payment_methods group by name
union all select 'FICA: login de ' || name, count(*) from public.staff group by name;
