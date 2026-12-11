-- Undo 20261116120000_roles_above_the_line: each new role is removed if nobody holds it, otherwise it's retired
-- (members who chose it keep it, new members can't pick it).
delete from public.roles r where r.id in ('showrunner', 'development')
  and not exists (select 1 from public.profile_roles pr where pr.role_id = r.id);
update public.roles set active = false where id in ('showrunner', 'development');
