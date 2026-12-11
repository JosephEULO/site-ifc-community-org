-- Undo 20261112101000_rich_text.sql. Words already saved keep their cleaned form.
drop trigger if exists check_rich_text on public.posts;
drop trigger if exists check_rich_text on public.comments;
drop trigger if exists check_rich_text on public.profiles;
drop trigger if exists check_rich_text on public.spaces;
drop trigger if exists check_rich_text on public.events;
drop function if exists private.check_rich_text();
drop function if exists private.rich_text_problems(text, int, text);
drop function if exists private.rich_text_players(text);
drop function if exists private.player_site(text);
drop function if exists private.is_safe_href(text);
drop function if exists private.clean_rich_text(text);
