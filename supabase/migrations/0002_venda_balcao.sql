-- =====================================================================
-- Venda no balcão com produtos: baixa o estoque e lança no caixa juntos.
-- Como usar: Supabase → SQL Editor → New query → cole este arquivo → Run.
-- =====================================================================

-- Itens vendidos ficam guardados no lançamento (para desfazer, se apagar)
alter table public.finance_entries add column items jsonb;

-- Registra a venda: tudo ou nada (se faltar estoque de um item, nada é gravado)
create function public.register_counter_sale(
  p_items jsonb, p_amount numeric, p_description text default null, p_date timestamptz default now()
) returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare
  v_item jsonb;
  v_qty integer;
  p public.products%rowtype;
  v_items jsonb := '[]'::jsonb;
  v_names text[] := '{}';
  v_id uuid;
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'escolha pelo menos um produto';
  end if;
  if p_amount is null or p_amount <= 0 then raise exception 'informe um valor maior que zero'; end if;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := (v_item ->> 'quantity')::integer;
    if v_qty is null or v_qty < 1 then raise exception 'quantidade inválida'; end if;
    select * into p from public.products where id = (v_item ->> 'productId')::uuid;
    if not found then raise exception 'produto não encontrado'; end if;
    if p.stock < v_qty then raise exception 'estoque insuficiente de "%" (há % un.)', p.name, p.stock; end if;

    perform public.move_stock(p.id, -v_qty, 'venda', 'Venda no balcão');
    v_items := v_items || jsonb_build_object('productId', p.id, 'name', p.name, 'price', p.price, 'quantity', v_qty);
    v_names := v_names || (v_qty || 'x ' || p.name);
  end loop;

  insert into public.finance_entries (type, category, description, amount, date, items)
    values ('entrada', 'Venda no balcão',
            coalesce(nullif(trim(p_description), ''), left('Venda: ' || array_to_string(v_names, ', '), 200)),
            round(p_amount, 2), coalesce(p_date, now()), v_items)
    returning id into v_id;
  return v_id;
end $$;

-- Apaga um lançamento; se for venda com produtos, devolve ao estoque
create function public.delete_finance_entry(p_id uuid)
returns void
language plpgsql security invoker set search_path = ''
as $$
declare
  e public.finance_entries%rowtype;
  v_item jsonb;
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;
  select * into e from public.finance_entries where id = p_id for update;
  if not found then return; end if;
  if e.ref_kind is not null then raise exception 'lançamento automático de pedido/OS não pode ser apagado aqui'; end if;

  if e.items is not null then
    for v_item in select * from jsonb_array_elements(e.items) loop
      if exists (select 1 from public.products where id = (v_item ->> 'productId')::uuid) then
        perform public.move_stock((v_item ->> 'productId')::uuid, (v_item ->> 'quantity')::integer,
                                  'devolucao', 'Venda no balcão apagada');
      end if;
    end loop;
  end if;
  delete from public.finance_entries where id = p_id;
end $$;

revoke execute on function public.register_counter_sale(jsonb, numeric, text, timestamptz) from public, anon;
revoke execute on function public.delete_finance_entry(uuid) from public, anon;
grant execute on function public.register_counter_sale(jsonb, numeric, text, timestamptz) to authenticated;
grant execute on function public.delete_finance_entry(uuid) to authenticated;
