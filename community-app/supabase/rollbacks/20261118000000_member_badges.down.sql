-- Undo 20261118000000_member_badges: badges (and every pin) go away with their table, and the Badges switch goes.
drop trigger if exists forget_member_badges on public.profiles;
drop function if exists private.forget_member_badges();
drop function if exists public.member_pinned_badges(uuid);
drop function if exists public.pin_my_badge(text, boolean);
drop function if exists public.my_badges();
drop function if exists private.award_badges(uuid);
drop function if exists private.badge_shown(text);
drop table if exists public.member_badges;
delete from public.community_modules where id = 'badges';
