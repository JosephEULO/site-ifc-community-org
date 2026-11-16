-- Undo 20261117510000_push_notifications.sql. Removes push and every waiting push; members' settings lose the push tick.
drop trigger if exists queue_push on public.notifications;
drop function if exists public.prune_push_outbox();
drop function if exists public.push_admin_status();
drop function if exists public.push_mark(bigint[], text, text);
drop function if exists public.push_claim_batch(integer);
drop function if exists public.set_push_opt_in(boolean);
drop function if exists public.push_config();
drop function if exists private.queue_push();
drop function if exists private.push_text(text, uuid);
drop table if exists public.push_outbox;
alter table public.account_settings drop column if exists push_opt_in;
