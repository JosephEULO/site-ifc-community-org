-- Undo 20261114110000_roles_cinematographer_dop: the old name comes back. DoP is removed if nobody holds it,
-- otherwise it's retired (members who chose it keep it, new members can't pick it).
update public.roles
set label = 'Cinematographer / DP', aliases = array['dp', 'dop', 'director of photography']::text[]
where id = 'cinematographer';

delete from public.roles r where r.id = 'dop' and not exists (select 1 from public.profile_roles pr where pr.role_id = 'dop');
update public.roles set active = false where id = 'dop';
