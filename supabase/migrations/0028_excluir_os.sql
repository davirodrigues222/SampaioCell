-- =====================================================================
-- Assistência: excluir uma OS em definitivo (criada por engano, por exemplo).
-- Some de tudo: lista, caixa, taxas, conferência da maquininha, relatórios,
-- retornos em garantia e reembolsos de peça. As peças do estoque usadas nela
-- voltam para o estoque. O cliente só é apagado se não tiver outra OS.
-- As fotos do aparelho são apagadas pelo painel.
-- Como usar: Supabase → SQL Editor → New query → cole este arquivo → Run.
-- (Precisa do 0027 já rodado. Rode uma vez só. Nenhum dado é apagado ao rodar.)
-- =====================================================================

begin;

create function public.delete_service_order(p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  s public.service_orders%rowtype;
  l record;
  p public.repair_parts%rowtype;
  v_note text;
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;
  select * into s from public.service_orders where id = p_id for update;
  if not found then raise exception 'OS não encontrada'; end if;
  v_note := 'OS #' || s.number || ' excluída';

  -- peças do estoque usadas na OS e nos retornos: voltam para o estoque
  for l in select * from public.service_order_parts where service_order_id = s.id loop
    select * into p from public.repair_parts where id = l.part_id for update;
    update public.repair_parts
      set quantity = p.quantity + l.quantity,
          cost = round((p.quantity * p.cost + l.quantity * l.unit_cost) / (p.quantity + l.quantity), 4)
      where id = p.id;
    insert into public.repair_part_moves (part_id, created_by, kind, delta, balance, unit_cost, reason)
      values (p.id, public.staff_name(), 'devolucao', l.quantity, p.quantity + l.quantity, l.unit_cost, v_note);
  end loop;
  delete from public.service_order_parts where service_order_id = s.id;
  -- o histórico do estoque continua (para o saldo bater), mas sem ligação com a OS
  update public.repair_part_moves
    set service_order_id = null, reason = coalesce(reason || ' · ', '') || v_note
    where service_order_id = s.id;

  -- dinheiro: entrada da OS, taxa do cartão, reembolsos de peça e conferência da maquininha
  delete from public.finance_entries
    where (ref_kind in ('os', 'taxa') and ref_id = s.id)
       or (ref_kind = 'reembolso' and ref_id in (select id from public.part_refunds where service_order_id = s.id));
  delete from public.card_matches where ref_kind = 'os' and ref_id = s.id;
  delete from public.part_refunds where service_order_id = s.id;

  delete from public.service_returns where service_order_id = s.id;
  -- service_events some junto (cascade); orçamento ligado a ela fica sem OS
  delete from public.service_orders where id = s.id;

  -- cliente sem nenhuma outra OS e sem cadastro extra: some também
  delete from public.service_customers c
    where c.id = s.customer_id and c.email is null and c.notes is null
      and not exists (select 1 from public.service_orders o where o.customer_id = c.id);
end $$;

revoke execute on function public.delete_service_order(uuid) from public, anon;
grant execute on function public.delete_service_order(uuid) to authenticated;

commit;
