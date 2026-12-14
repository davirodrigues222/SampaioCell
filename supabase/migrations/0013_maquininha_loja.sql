-- =====================================================================
-- Segunda maquininha: Point Smart 2 da loja (conta LOJA no Mercado Pago).
-- - Cadastra com as taxas reais tiradas das vendas dela (ago–dez/2026).
--   4x a 12x ficam de fora até alguém conferir no app do Mercado Pago:
--   adicione em Configurações quando precisar.
-- - Renomeia a "Maquininha Mercado Pago" (Point Pro 3, conta DAVI) para
--   não confundir as duas na hora da venda. Vendas antigas mantêm o nome.
-- Como usar: Supabase → SQL Editor → New query → cole este arquivo → Run.
-- (Precisa do 0011 já rodado.)
-- =====================================================================

update public.payment_methods set name = 'Maquininha Point Pro 3'
  where name = 'Maquininha Mercado Pago' and mp_account = 'DAVI';

insert into public.payment_methods (name, kind, options, mp_account)
select 'Maquininha Point Smart 2 (loja)', 'cartao', '[
   {"id":"debito","label":"Débito","percent":1.18,"fixed":0},
   {"id":"credito-1x","label":"Crédito à vista","percent":2.82,"fixed":0},
   {"id":"credito-2x","label":"Crédito 2x","percent":4.04,"fixed":0},
   {"id":"credito-3x","label":"Crédito 3x","percent":4.9,"fixed":0}]'::jsonb, 'LOJA'
where not exists (select 1 from public.payment_methods where mp_account = 'LOJA');
