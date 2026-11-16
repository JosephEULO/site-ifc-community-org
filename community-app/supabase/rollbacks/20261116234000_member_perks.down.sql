-- Undo 20261116234000_member_perks.sql. This removes the module and every perk in it, so only run it if you mean to.
drop function if exists public.delete_member_perk(uuid);
drop function if exists public.save_member_perk(uuid, text, text, text, text, text, text, text, date, boolean);
drop table if exists public.member_perks;
drop function if exists private.perks_staff();
drop function if exists private.perks_visible();
drop function if exists private.perks_on();
delete from public.community_modules where id = 'member_perks';
-- The audit log keeps its entries, so its list of kinds keeps member_perk.
