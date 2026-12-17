-- =====================================================================
-- Cadastro dos produtos da lista "Produtos Sampaio Cell" (22 produtos).
-- Preço e estoque da lista; custo e foto ficam para preencher no painel.
-- Fica de fora a Capinha de Silicone iPhone 16: entra no Top Case, pelo painel.
-- Não mexe no que já está cadastrado. Se rodar de novo, avisa e não repete.
-- Como usar: Supabase → SQL Editor → New query → cole este arquivo → Run.
-- =====================================================================
begin;

do $$
begin
  if exists (select 1 from public.products where slug in ('carregador-turbo-20w-skaiky', 'power-bank-skaiky-10-000-mah', 'capinha-com-anel-iphone-11')) then
    raise exception 'Estes produtos já foram cadastrados. Nada foi feito agora.';
  end if;
end $$;

create temp table lista (slug text, name text, category text, price numeric, stock integer, description text, variant text) on commit drop;
insert into lista values
  ('carregador-turbo-20w-skaiky', 'Carregador Turbo 20W Skaiky', 'carregadores-e-cabos', 75, 3, 'Carregador de tomada Skaiky com carregamento turbo de 20W. Fale com a gente se tiver dúvida sobre o seu aparelho.', null),
  ('capinha-premium-iphone-17-pro-max', 'Capinha Premium iPhone 17 Pro Max', 'capinhas', 75, 1, 'Capinha premium para iPhone 17 Pro Max.', null),
  ('garrafa-termica', 'Garrafa Térmica', 'casa-e-variedades', 129.90, 5, 'Garrafa térmica para levar sua bebida no dia a dia.', null),
  ('copo-termico-brasil', 'Copo Térmico Brasil', 'casa-e-variedades', 49.90, 1, 'Copo térmico verde com tema do Brasil.', null),
  ('headphone-bluetooth', 'Headphone Bluetooth', 'fones', 139.90, 1, 'Headphone sem fio, com conexão Bluetooth.', null),
  ('caixa-de-som-basike-80w', 'Caixa de Som Basike 80W', 'caixas-de-som', 475, 1, 'Caixa de som Basike de 80W.', null),
  ('fone-bluetooth-skaiky', 'Fone Bluetooth Skaiky', 'fones', 135, 4, 'Fone sem fio Skaiky, com estojo.', null),
  ('controle-sem-fio-compativel-com-ps4', 'Controle Sem Fio compatível com PS4', 'games', 140, 1, 'Controle sem fio compatível com PlayStation 4.', null),
  ('fone-sem-fio-gold-pro', 'Fone Sem Fio Gold Pro', 'fones', 140, 4, 'Fone sem fio Gold Pro, com estojo.', null),
  ('redmi-15c-256gb', 'Redmi 15C 256GB', 'celulares', 1290, 1, 'Celular Redmi 15C com 256GB de armazenamento. Fale com a gente para saber mais.', null),
  ('fone-sem-fio', 'Fone Sem Fio', 'fones', 145, 3, 'Fone sem fio. Consulte a disponibilidade pelo WhatsApp.', null),
  ('headphone-skaiky', 'Headphone Skaiky', 'fones', 165, 2, 'Headphone Skaiky. Consulte a cor disponível pelo WhatsApp.', null),
  ('capinha-magsafe-iphone-16', 'Capinha MagSafe iPhone 16', 'capinhas', 45, 2, 'Capinha para iPhone 16 compatível com MagSafe. Consulte as cores disponíveis pelo WhatsApp.', null),
  ('pulseira-para-relogio', 'Pulseira para Relógio', 'smartwatches', 25, 15, 'Pulseira para relógio inteligente. Consulte os modelos e as cores disponíveis pelo WhatsApp.', null),
  ('bone', 'Boné', 'bones', 45, 30, 'Vários modelos e cores. Consulte os disponíveis pelo WhatsApp.', null),
  ('luz-de-selfie-com-clipe', 'Luz de Selfie com Clipe', 'casa-e-variedades', 45, 4, 'Luz com clipe para prender no celular e melhorar suas fotos e vídeos.', null),
  ('camera-ip-lehmox', 'Câmera IP Lehmox', 'casa-e-variedades', 155, 2, 'Câmera IP Lehmox. Fale com a gente se tiver dúvida sobre a instalação.', null),
  ('power-bank-skaiky-10-000-mah', 'Power Bank Skaiky 10.000 mAh', 'carregadores-e-cabos', 150, 2, 'Bateria portátil Skaiky de 10.000 mAh para carregar o celular fora de casa.', null),
  ('caixa-de-som-sing-e-20w', 'Caixa de Som Sing-e 20W', 'caixas-de-som', 290, 1, 'Caixa de som Sing-e de 20W.', null),
  -- um produto só na loja, com três modelos
  ('capinha-com-anel-iphone-11', 'Capinha com Anel iPhone 11', 'capinhas', 70, 3, 'Capinha com anel. Escolha o modelo do seu iPhone e consulte as cores pelo WhatsApp.', 'iPhone 11'),
  ('capinha-com-anel-iphone-13', 'Capinha com Anel iPhone 13', 'capinhas', 70, 4, 'Capinha com anel. Escolha o modelo do seu iPhone e consulte as cores pelo WhatsApp.', 'iPhone 13'),
  ('capinha-com-anel-iphone-17-pro-max', 'Capinha com Anel iPhone 17 Pro Max', 'capinhas', 70, 2, 'Capinha com anel. Escolha o modelo do seu iPhone e consulte as cores pelo WhatsApp.', 'iPhone 17 Pro Max');

with grupo as (select gen_random_uuid() as id),
novos as (
  insert into public.products (slug, name, category, price, stock, min_stock, description, group_id, group_name, group_slug, variant)
  select l.slug, l.name, l.category, l.price, l.stock, least(1, l.stock - 1), l.description,
         case when l.variant is not null then g.id end, case when l.variant is not null then 'Capinha com Anel' end,
         case when l.variant is not null then 'capinha-com-anel' end, l.variant
    from lista l cross join grupo g
  returning id, stock
)
insert into public.stock_moves (product_id, delta, reason, note, created_by)
  select id, stock, 'compra', 'Estoque inicial', 'Cadastro inicial' from novos;

commit;

-- Confere como ficou
select name as produto, price as preco, stock as estoque, coalesce(group_name, '') as dentro_de from public.products order by name;
