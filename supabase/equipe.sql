-- =====================================================================
-- Cadastra a equipe da loja no painel.
-- Antes: crie as duas contas em Authentication → Users → Add user → Create new user
-- (e-mail + senha, marcando "Auto Confirm User").
-- Depois: troque os e-mails e nomes abaixo, cole no SQL Editor e clique em Run.
-- =====================================================================

insert into public.staff (id, name, role)
select id, 'NOME DO DONO', 'dono' from auth.users where email = 'email-do-dono@exemplo.com';

insert into public.staff (id, name, role)
select id, 'NOME DO TÉCNICO', 'tecnico' from auth.users where email = 'email-do-tecnico@exemplo.com';

-- Confere: deve listar as duas pessoas
select s.name, s.role, u.email from public.staff s join auth.users u on u.id = s.id;
