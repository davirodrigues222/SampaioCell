-- =====================================================================
-- Pagamento online: guarda o nº da cobrança (order) no Mercado Pago, para o
-- site conseguir conferir se o cliente pagou mesmo sem receber o aviso.
-- Como usar: Supabase → SQL Editor → New query → cole este arquivo → Run.
-- (Precisa do 0006 já rodado.)
-- =====================================================================

alter table public.orders add column mp_order_id text unique;

create function public.set_online_order_mp_id(p_token uuid, p_mp_order_id text)
returns void
language sql security definer set search_path = ''
as $$
  update public.orders set mp_order_id = p_mp_order_id
    where payment_token = p_token and mp_order_id is null;
$$;

create or replace function public.online_order(p_token uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'number', o.number, 'name', o.customer_name, 'paid', o.paid, 'status', o.status,
    'paymentId', o.mp_payment_id, 'paymentLabel', o.payment_label, 'mpOrderId', o.mp_order_id,
    'total', (select sum(i.price * i.quantity) from public.order_items i where i.order_id = o.id)
             + o.shipping - o.discount + o.surcharge,
    'items', (select jsonb_agg(jsonb_build_object('name', i.name, 'price', i.price, 'quantity', i.quantity) order by i.name)
              from public.order_items i where i.order_id = o.id))
  from public.orders o
  where o.payment_token = p_token and o.payment = 'mercado-pago';
$$;

-- Só o servidor do site (chave secreta) chama
revoke execute on function public.set_online_order_mp_id(uuid, text) from public, anon, authenticated;
grant execute on function public.set_online_order_mp_id(uuid, text) to service_role;
