-- Undo 20261116100000_fiscal_sponsorship.sql. This removes the module and everything in it (applications, project
-- pages, settings), so only run it if you mean to.
drop function if exists public.save_fiscal_settings(text, text, boolean);
drop function if exists public.update_fiscal_project(uuid, text, text, text, int, boolean);
drop function if exists public.decide_fiscal_application(uuid, text, text);
drop function if exists public.withdraw_fiscal_application(uuid);
drop function if exists public.submit_fiscal_application(text, text, text, int, text, boolean, boolean, boolean);
drop table if exists public.fiscal_projects;
drop table if exists public.fiscal_applications;
drop table if exists public.fiscal_settings;
drop function if exists private.fiscal_staff();
drop function if exists private.fiscal_visible();
drop function if exists private.fiscal_on();
delete from public.community_modules where id = 'fiscal_sponsorship';
-- The audit log keeps its entries, so its list of kinds keeps the fiscal ones.
