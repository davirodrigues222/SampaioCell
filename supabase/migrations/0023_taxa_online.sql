-- =====================================================================
-- Pagamento online: taxa real do Mercado Pago no caixa da loja.
-- O servidor do site busca a taxa e chama esta função. Ela grava a taxa na
-- venda e na despesa "Taxas de cartão". Se o valor for estornado, o Mercado
-- Pago devolve a taxa e a despesa é corrigida. Repetir não muda nada.
-- Como usar: Supabase → SQL Editor → New query → cole este arquivo → Run.
-- (Precisa do 0022 já rodado. Rode uma vez só. Nenhum dado é apagado.)
-- =====================================================================

begin;

-- p_fee: o que ficou de taxa (já sem a parte devolvida em estorno)
create function public.set_online_payment_fee(p_token uuid, p_payment_id text, p_fee numeric)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  o public.orders%rowtype;
  v_fee numeric(10, 2) := round(p_fee, 2);
begin
  if v_fee is null or v_fee < 0 then return; end if;
  select * into o from public.orders where payment_token = p_token for update;
  -- só o pagamento que vale para a venda
  if not found or o.mp_payment_id is distinct from p_payment_id then return; end if;

  update public.orders set fee = v_fee where id = o.id and fee <> v_fee;
  if v_fee > 0 then
    insert into public.finance_entries (type, category, description, amount, ref_kind, ref_id, ref_number, created_by)
      values ('saida', 'Taxas de cartão', 'Taxa do Mercado Pago, pedido #' || o.number, v_fee, 'taxa', o.id, o.number, 'Mercado Pago')
      on conflict (ref_kind, ref_id) do update set amount = excluded.amount where public.finance_entries.amount <> excluded.amount;
  else
    delete from public.finance_entries where ref_kind = 'taxa' and ref_id = o.id;
  end if;
end $$;

-- Só o servidor do site (chave secreta) chama
revoke execute on function public.set_online_payment_fee(uuid, text, numeric) from public, anon, authenticated;
grant execute on function public.set_online_payment_fee(uuid, text, numeric) to service_role;

commit;
