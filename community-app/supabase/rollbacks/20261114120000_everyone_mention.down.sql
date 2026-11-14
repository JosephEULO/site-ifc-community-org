-- Undo 20261114120000_everyone_mention.sql. Notices already sent for @everyone go too.
drop trigger if exists everyone_notice on public.posts;
drop trigger if exists everyone_notice on public.comments;
drop function if exists private.everyone_from_post();
drop function if exists private.everyone_from_comment();
drop function if exists private.sync_everyone(uuid, uuid, uuid, text);
drop function if exists private.can_mention_everyone(uuid);
drop table if exists public.everyone_mentions;

delete from public.notifications where kind = 'everyone';
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'mention', 'reply', 'reaction', 'report_outcome', 'invite_accepted',
  'event_update', 'waitlist_spot', 'answer', 'best_answer', 'listing_contact', 'space_post',
  'message', 'application', 'application_update', 'join_request', 'join_answer', 'film_feedback', 'film_review', 'film_award',
  'live_now'));

create or replace function private.reserved_handles() returns text[]
language sql immutable set search_path = '' as $$
  select array[
    'admin', 'administrator', 'support', 'help', 'staff', 'moderator', 'mod', 'superadmin', 'root', 'system',
    'lab', 'thelab', 'indiefilmlab', 'lounge', 'thelounge', 'collective', 'indiefilmcollective', 'ifc', 'official',
    'settings', 'join', 'login', 'signin', 'signup', 'members', 'spaces', 'events', 'projects', 'talent', 'messages',
    'me', 'edit', 'api', 'null', 'undefined', 'joseph-eulo-official'
  ]::text[]
$$;
