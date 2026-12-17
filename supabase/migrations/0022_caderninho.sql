-- =====================================================================
-- Loja: caderninho de produtos que os clientes pediram e não tinha.
-- Nome, telefone e observação são opcionais. Só a equipe vê.
-- Como usar: Supabase → SQL Editor → New query → cole este arquivo → Run.
-- (Precisa do 0021 já rodado. Rode uma vez só. Nenhum dado é apagado.)
-- =====================================================================

begin;

create table public.product_requests (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by text not null default public.staff_name(),
  product text not null check (length(trim(product)) > 0),
  quantity integer not null default 1 check (quantity between 1 and 999),
  customer_name text,
  customer_phone text,
  note text,
  -- vazio = ainda falta trazer
  arrived_at timestamptz
);
create index product_requests_list_idx on public.product_requests (arrived_at desc nulls first, created_at desc);

alter table public.product_requests enable row level security;
create policy "equipe" on public.product_requests for all to authenticated
  using ((select public.is_staff())) with check ((select public.is_staff()));
revoke all on public.product_requests from anon;
grant select, insert, update, delete on public.product_requests to authenticated;

commit;
