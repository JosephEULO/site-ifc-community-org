-- Undo 20261112100300_reference_data.sql. Only safe before members exist: it removes the Lounge,
-- the Lab and the role list, and everything that points at them.
delete from public.space_modules where space_id in (select id from public.spaces where kind in ('lounge', 'lab'));
delete from public.spaces where kind in ('lounge', 'lab');
delete from public.module_access;
delete from public.community_modules;
delete from public.profile_roles;
delete from public.roles;
delete from public.departments;
delete from public.role_categories;
