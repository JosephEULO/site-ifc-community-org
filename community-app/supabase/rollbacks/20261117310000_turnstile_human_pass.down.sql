-- Undo 20261117310000_turnstile_human_pass.sql: posts and comments no longer need a human pass.
drop trigger if exists require_human_pass on public.posts;
drop trigger if exists require_human_pass on public.comments;
drop function if exists private.require_human_pass();
drop function if exists public.human_check_status();
drop function if exists public.grant_human_pass(uuid, int);
drop function if exists private.has_human_pass(uuid);
drop function if exists private.human_check_required(uuid);
drop table if exists private.human_passes;
