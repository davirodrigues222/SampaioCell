-- =====================================================================
-- Loja: produto com vários modelos (ex.: "Top Case" para iPhone 11, 13, 16…).
-- - Cada modelo continua sendo um produto, com preço, custo e estoque próprios:
--   vendas, caixa, devolução e histórico não mudam. O grupo só junta na loja.
-- - Segurança: o preço de custo deixa de ser visível para quem não é da equipe.
-- Como usar: Supabase → SQL Editor → New query → cole este arquivo → Run.
-- (Precisa do 0024 já rodado. Rode uma vez só. Nenhum dado é apagado.)
-- =====================================================================

begin;

alter table public.products
  add column group_id uuid,
  add column group_name text,
  add column group_slug text,
  -- só o modelo, ex.: "iPhone 13"; o nome do produto fica completo ("Top Case iPhone 13")
  add column variant text,
  add constraint products_group_check check (
    num_nonnulls(group_id, group_name, group_slug, variant) in (0, 4) and (variant is null or length(trim(variant)) > 0));
create unique index products_group_variant_idx on public.products (group_id, lower(variant)) where group_id is not null;

-- O visitante lê tudo do produto, menos o custo e o aviso de estoque
revoke select on public.products from anon;
grant select (id, slug, name, category, price, compare_at_price, description, stock, featured, active, image_url,
  created_at, updated_at, group_id, group_name, group_slug, variant) on public.products to anon;

-- Cria ou edita o produto e os modelos dele de uma vez (tudo ou nada).
-- O número do grupo vem da tela: repetir o clique não cria de novo.
-- p_data: { name, slug, category, description, featured, active, minStock, removed: [id],
--           models: [{ id?, variant, slug, price, cost, stock, stockWas }] }
create function public.save_product_group(p_group uuid, p_data jsonb)
returns void
language plpgsql security invoker set search_path = ''
as $$
declare
  m jsonb;
  v_id uuid;
  v_new boolean;
  v_variant text;
  v_name text := trim(coalesce(p_data ->> 'name', ''));
  v_slug text := p_data ->> 'slug';
  v_image text;
  v_delta integer;
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;
  if p_group is null or v_name = '' then raise exception 'informe o nome do produto'; end if;
  if jsonb_typeof(p_data -> 'models') is distinct from 'array' or jsonb_array_length(p_data -> 'models') not between 1 and 100 then
    raise exception 'coloque pelo menos um modelo';
  end if;
  -- duas telas salvando o mesmo grupo: uma espera a outra
  perform pg_advisory_xact_lock(hashtextextended(p_group::text, 0));
  if exists (select 1 from public.products where group_id is distinct from p_group and (slug = v_slug or group_slug = v_slug)) then
    raise exception 'já existe um produto com esse nome';
  end if;
  select image_url into v_image from public.products where group_id = p_group and image_url is not null limit 1;

  delete from public.products
    where group_id = p_group and id in (select x::uuid from jsonb_array_elements_text(coalesce(p_data -> 'removed', '[]')) x);

  -- o que é igual em todos os modelos
  update public.products
    set name = v_name || ' ' || variant, group_name = v_name, group_slug = v_slug, category = p_data ->> 'category',
        description = coalesce(p_data ->> 'description', ''), min_stock = (p_data ->> 'minStock')::integer,
        featured = (p_data ->> 'featured')::boolean, active = (p_data ->> 'active')::boolean
    where group_id = p_group;

  for m in select * from jsonb_array_elements(p_data -> 'models') loop
    v_variant := trim(coalesce(m ->> 'variant', ''));
    if v_variant = '' then raise exception 'tem um modelo sem nome'; end if;
    if coalesce((m ->> 'price')::numeric, 0) <= 0 then raise exception 'informe o preço de "%"', v_variant; end if;
    v_id := nullif(m ->> 'id', '')::uuid;
    v_new := v_id is null;
    if v_new then
      -- o primeiro clique já criou este modelo
      if exists (select 1 from public.products where group_id = p_group and lower(variant) = lower(v_variant)) then continue; end if;
      insert into public.products (slug, name, category, price, cost, description, min_stock, featured, active, image_url, group_id, group_name, group_slug, variant)
        values (m ->> 'slug', v_name || ' ' || v_variant, p_data ->> 'category', round((m ->> 'price')::numeric, 2), round((m ->> 'cost')::numeric, 2),
                coalesce(p_data ->> 'description', ''), (p_data ->> 'minStock')::integer, (p_data ->> 'featured')::boolean, (p_data ->> 'active')::boolean,
                v_image, p_group, v_name, v_slug, v_variant)
        returning id into v_id;
    else
      update public.products
        set slug = m ->> 'slug', name = v_name || ' ' || v_variant, variant = v_variant,
            price = round((m ->> 'price')::numeric, 2), cost = round((m ->> 'cost')::numeric, 2)
        where id = v_id and group_id = p_group;
      if not found then raise exception 'o modelo "%" não existe mais: abra o produto de novo', v_variant; end if;
    end if;
    -- só a diferença: uma venda feita enquanto a tela estava aberta não se perde
    v_delta := coalesce((m ->> 'stock')::integer, 0) - coalesce((m ->> 'stockWas')::integer, 0);
    if v_delta <> 0 then
      perform public.move_stock(v_id, v_delta, case when v_new then 'compra' else 'ajuste' end, case when v_new then 'Estoque inicial' else 'Editado no cadastro' end);
    end if;
  end loop;
end $$;
revoke execute on function public.save_product_group(uuid, jsonb) from public, anon;
grant execute on function public.save_product_group(uuid, jsonb) to authenticated;

commit;
