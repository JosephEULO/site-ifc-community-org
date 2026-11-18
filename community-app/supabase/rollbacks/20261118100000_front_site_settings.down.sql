-- Undo 20261118100000_front_site_settings: the front site's section switches go (it then shows every section, as a
-- missing setting counts as on), and so does the Front site switch in Admin.
-- If file 71 (the front page header) is in place, undo it first (Code check L2).
drop trigger if exists guard_front_site_settings on public.front_site_settings;
drop function if exists private.guard_front_site_settings();
drop table if exists public.front_site_settings;
delete from public.community_modules where id = 'front_site';
