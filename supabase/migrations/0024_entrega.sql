-- =====================================================================
-- Entrega em Fortaleza paga no site (Uber Direct).
-- - order_deliveries: endereço, frete pago e andamento da entrega do pedido.
-- - O custo cobrado pela transportadora entra no caixa da loja como "Frete".
--   Entrega de teste não mexe no caixa.
-- - Só o servidor do site (chave secreta) grava. A equipe vê; visitante, não.
-- Como usar: Supabase → SQL Editor → New query → cole este arquivo → Run.
-- (Precisa do 0023 já rodado. Rode uma vez só. Nenhum dado é apagado.)
-- =====================================================================

begin;

create table public.order_deliveries (
  order_id uuid primary key references public.orders (id) on delete cascade,
  -- { street, number, complement, district, city, zip }
  address jsonb not null,
  -- aguardando (falta chamar) → pedindo → procurando → buscando → coletado → a-caminho → entregue
  status text not null default 'aguardando' check (status in
    ('aguardando', 'pedindo', 'procurando', 'buscando', 'coletado', 'a-caminho', 'entregue', 'cancelada', 'devolvida')),
  -- código desta chamada: repetir o clique não chama dois entregadores
  attempt uuid,
  provider_id text unique,
  tracking_url text,
  courier_name text,
  -- quanto a transportadora cobrou da loja
  cost numeric(10, 2),
  -- falso = entrega simulada (modo de teste)
  live boolean,
  requested_at timestamptz,
  requested_by text,
  updated_at timestamptz not null default now()
);
alter table public.order_deliveries enable row level security;
create policy "equipe" on public.order_deliveries for select to authenticated using ((select public.is_staff()));
revoke all on public.order_deliveries from anon, authenticated;
grant select on public.order_deliveries to authenticated;

alter table public.finance_entries drop constraint finance_entries_ref_kind_check;
alter table public.finance_entries add constraint finance_entries_ref_kind_check
  check (ref_kind in ('pedido', 'os', 'devolucao', 'taxa', 'reembolso', 'conta', 'entrega'));

-- Pedido pago online com entrega: o frete (cotado pelo servidor) entra no total
create function public.create_delivery_order(p_name text, p_phone text, p_items jsonb, p_address jsonb, p_fee numeric)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_out jsonb;
  v_id uuid;
begin
  if p_fee is null or p_fee <= 0 or p_fee > 200 then raise exception 'frete inválido: calcule de novo'; end if;
  if length(trim(coalesce(p_address ->> 'street', ''))) < 3 or coalesce(trim(p_address ->> 'number'), '') = ''
     or coalesce(p_address ->> 'zip', '') !~ '^\d{8}$' then
    raise exception 'confira o endereço de entrega';
  end if;
  v_out := public.create_online_order(p_name, p_phone, p_items);
  update public.orders
    set shipping = round(p_fee, 2), customer_city = left(concat_ws(', ', nullif(trim(p_address ->> 'district'), ''), p_address ->> 'city'), 120)
    where payment_token = (v_out ->> 'token')::uuid
    returning id into v_id;
  insert into public.order_deliveries (order_id, address) values (v_id, p_address);
  return v_out || jsonb_build_object('shipping', round(p_fee, 2));
end $$;

-- Reserva a chamada do entregador. Clique repetido recebe o mesmo código.
create function public.claim_order_delivery(p_order uuid, p_by text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  o public.orders%rowtype;
  d public.order_deliveries%rowtype;
begin
  select * into o from public.orders where id = p_order for update;
  select * into d from public.order_deliveries where order_id = p_order for update;
  if o.id is null or d.order_id is null then raise exception 'este pedido não tem entrega'; end if;
  if d.status = 'pedindo' then return d.attempt; end if;
  if not o.paid then raise exception 'o pedido ainda não foi pago'; end if;
  if o.status in ('entregue', 'cancelado', 'devolvido') then raise exception 'este pedido já foi encerrado'; end if;
  if d.status not in ('aguardando', 'cancelada', 'devolvida') then raise exception 'o entregador já foi chamado'; end if;
  update public.order_deliveries
    set status = 'pedindo', attempt = gen_random_uuid(), provider_id = null, tracking_url = null, courier_name = null,
        cost = null, live = null, requested_at = now(), requested_by = p_by, updated_at = now()
    where order_id = p_order returning * into d;
  return d.attempt;
end $$;

-- A transportadora recusou: volta para "falta chamar"
create function public.release_order_delivery(p_order uuid, p_attempt uuid)
returns void
language sql security definer set search_path = ''
as $$
  update public.order_deliveries set status = 'aguardando', attempt = null, requested_at = null, requested_by = null, updated_at = now()
    where order_id = p_order and attempt = p_attempt and status = 'pedindo';
$$;

-- Grava como a entrega está. Repetir não muda nada; entrega encerrada não reabre.
create function public.save_order_delivery(
  p_order uuid, p_attempt uuid, p_provider_id text, p_status text, p_tracking text, p_courier text, p_cost numeric, p_live boolean
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  o public.orders%rowtype;
  d public.order_deliveries%rowtype;
  v_cost numeric(10, 2) := round(greatest(coalesce(p_cost, 0), 0), 2);
  v_status text;
begin
  select * into o from public.orders where id = p_order for update;
  select * into d from public.order_deliveries where order_id = p_order for update;
  if d.order_id is null then return; end if;
  -- chamada antiga, já trocada por outra: só acerta no caixa o que ela custou
  if d.attempt is distinct from p_attempt then
    if v_cost > 0 then update public.finance_entries set amount = v_cost where ref_kind = 'entrega' and ref_id = p_attempt;
    else delete from public.finance_entries where ref_kind = 'entrega' and ref_id = p_attempt; end if;
    return;
  end if;
  if d.status in ('entregue', 'cancelada', 'devolvida') then p_status := d.status; end if;

  update public.order_deliveries
    set provider_id = p_provider_id, status = p_status, tracking_url = p_tracking, courier_name = coalesce(nullif(trim(p_courier), ''), courier_name),
        cost = v_cost, live = p_live, updated_at = now()
    where order_id = p_order;

  -- custo real no caixa da loja (um lançamento por chamada)
  if p_live and v_cost > 0 then
    insert into public.finance_entries (type, category, description, amount, ref_kind, ref_id, ref_number, created_by)
      values ('saida', 'Frete', 'Entregador do pedido #' || o.number, v_cost, 'entrega', p_attempt, o.number, 'Uber Direct')
      on conflict (ref_kind, ref_id) do update set amount = excluded.amount where public.finance_entries.amount <> excluded.amount;
  else
    delete from public.finance_entries where ref_kind = 'entrega' and ref_id = p_attempt;
  end if;

  if p_status = d.status then return; end if;
  -- o pedido acompanha: saiu da loja = enviado; chegou = entregue
  v_status := o.status;
  if o.paid and o.stock_taken then
    if p_status in ('coletado', 'a-caminho') and o.status in ('novo', 'confirmado', 'separado') then v_status := 'enviado';
    elsif p_status = 'entregue' and o.status not in ('entregue', 'cancelado', 'devolvido') then v_status := 'entregue';
    end if;
    if v_status <> o.status then update public.orders set status = v_status where id = o.id; end if;
  end if;
  if d.status = 'pedindo' then
    insert into public.order_events (order_id, status, note, created_by)
      values (o.id, o.status, 'Entregador chamado' || case when p_live then '' else ' (teste)' end, coalesce(d.requested_by, 'Uber Direct'));
  end if;
  if p_status in ('entregue', 'cancelada', 'devolvida') or (p_status in ('coletado', 'a-caminho') and d.status not in ('coletado', 'a-caminho')) then
    -- 1 ms depois, para ficar em ordem quando os dois avisos chegam juntos
    insert into public.order_events (order_id, status, created_at, note, created_by) values (o.id, v_status, now() + interval '1 millisecond',
      case p_status when 'coletado' then 'Entregador pegou o pacote'
                    when 'a-caminho' then 'Entregador pegou o pacote'
                    when 'entregue' then 'Pacote entregue ao cliente'
                    when 'cancelada' then 'Entrega cancelada'
                    else 'O cliente não recebeu: o pacote voltou para a loja' end,
      'Uber Direct');
  end if;
end $$;

-- De qual pedido é esta entrega (para os avisos da transportadora)
create function public.order_delivery_ref(p_provider_id text)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('order', order_id, 'attempt', attempt) from public.order_deliveries where provider_id = p_provider_id;
$$;

-- Página do cliente (igual ao 0007, mais o frete e o andamento da entrega)
create or replace function public.online_order(p_token uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'number', o.number, 'name', o.customer_name, 'paid', o.paid, 'status', o.status,
    'paymentId', o.mp_payment_id, 'paymentLabel', o.payment_label, 'mpOrderId', o.mp_order_id,
    'total', (select sum(i.price * i.quantity) from public.order_items i where i.order_id = o.id)
             + o.shipping - o.discount + o.surcharge,
    'shipping', o.shipping,
    'delivery', (select jsonb_build_object('status', d.status, 'trackingUrl', d.tracking_url)
                 from public.order_deliveries d where d.order_id = o.id),
    'items', (select jsonb_agg(jsonb_build_object('name', i.name, 'price', i.price, 'quantity', i.quantity) order by i.name)
              from public.order_items i where i.order_id = o.id))
  from public.orders o
  where o.payment_token = p_token and o.payment = 'mercado-pago';
$$;

-- Só o servidor do site (chave secreta) chama
revoke execute on function
  public.create_delivery_order(text, text, jsonb, jsonb, numeric), public.claim_order_delivery(uuid, text), public.release_order_delivery(uuid, uuid),
  public.save_order_delivery(uuid, uuid, text, text, text, text, numeric, boolean), public.order_delivery_ref(text), public.online_order(uuid)
  from public, anon, authenticated;
grant execute on function
  public.create_delivery_order(text, text, jsonb, jsonb, numeric), public.claim_order_delivery(uuid, text), public.release_order_delivery(uuid, uuid),
  public.save_order_delivery(uuid, uuid, text, text, text, text, numeric, boolean), public.order_delivery_ref(text), public.online_order(uuid)
  to service_role;

commit;
