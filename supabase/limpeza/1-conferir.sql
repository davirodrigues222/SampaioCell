-- =====================================================================
-- Limpeza dos testes, passo 1: CONFERIR. Só mostra, não apaga nada.
-- Lista tudo o que o passo 2 vai apagar (menos as linhas que começam com ">>>"). Se aparecer algo de verdade,
-- NÃO rode o passo 2.
-- Como usar: Supabase → SQL Editor → New query → cole este arquivo → Run.
-- =====================================================================
select tipo, to_char(quando at time zone 'America/Fortaleza', 'DD/MM/YYYY HH24:MI') as quando, nome, detalhe, valor
from (
  select 1 as ordem, 'Venda / pedido da loja' as tipo, o.created_at as quando, coalesce(nullif(o.customer_name, ''), 'sem nome') as nome,
         '#' || o.number || ' ' || o.status || ': ' || coalesce((select string_agg(i.quantity || 'x ' || i.name, ', ') from public.order_items i where i.order_id = o.id), '') as detalhe,
         (select sum(i.price * i.quantity) from public.order_items i where i.order_id = o.id) - coalesce(o.discount, 0) + coalesce(o.surcharge, 0) as valor
    from public.orders o
  union all
  select 2, 'Ordem de serviço', s.created_at, s.customer_name, '#' || s.number || ' ' || s.status || ': ' || s.device_brand || ' ' || s.device_model || ', ' || s.problem, s.price
    from public.service_orders s
  union all
  select 3, 'Orçamento', q.created_at, q.customer_name, q.status || ': ' || q.service_name || ', ' || q.device_model, null from public.service_quotes q
  union all
  select 4, 'Cliente da assistência', c.created_at, c.name, c.phone, null from public.service_customers c
  union all
  select 5, 'Conta a pagar', b.created_at, b.description, 'vence em ' || to_char(b.due_date, 'DD/MM/YYYY') || case when b.paid_on is null then '' else ' (paga)' end, b.amount from public.service_bills b
  union all
  select 6, case when f.area = 'loja' then 'Caixa da loja' else 'Caixa da assistência' end, f.date, f.description, f.type || ', ' || f.category, f.amount from public.finance_entries f
  union all
  select 7, case when p.price = 30 and p.name ilike '%capinha%' then '>>> PRODUTO QUE FICA' else 'Produto da loja' end, p.created_at, p.name, 'estoque: ' || p.stock, p.price from public.products p
  union all
  select 8, 'Peça da assistência', p.created_at, p.name, 'estoque: ' || p.quantity, p.cost from public.repair_parts p
  union all
  select 9, 'Serviço', s.created_at, s.name, 'garantia de ' || s.warranty_days || ' dias', s.price from public.repair_services s
  union all
  select 10, 'Fornecedor', s.created_at, s.name, coalesce(s.phone, ''), null from public.service_suppliers s
  union all
  select 11, '>>> FICA: Caderninho', r.created_at, r.product, coalesce(r.customer_name, ''), null from public.product_requests r
) t
order by ordem, t.quando;
