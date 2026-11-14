-- @everyone (Joey, 2026-11-14): "add a @everyone tag that notifies everyone, only admins and moderators can use it".
--   * Written by a community moderator or the Super Admin in a post or comment, @everyone notifies every member who
--     can read that post (a private Space post reaches only its members), under each member's tag notification
--     setting. AI accounts, deleted and trashed accounts and the writer get nothing.
--   * Each post, and each comment, notifies once: editing it, or writing @everyone again, sends nothing new.
--   * From anyone else @everyone stays plain words. The database decides this, not the app's menu, and the writer
--     counts (a moderator editing a member's post doesn't send it).
--   * "everyone" becomes a reserved handle, so no member can take it.
-- Undo: supabase/rollbacks/20261114120000_everyone_mention.down.sql

create or replace function private.reserved_handles() returns text[]
language sql immutable set search_path = '' as $$
  select array[
    'admin', 'administrator', 'support', 'help', 'staff', 'moderator', 'mod', 'superadmin', 'root', 'system',
    'lab', 'thelab', 'indiefilmlab', 'lounge', 'thelounge', 'collective', 'indiefilmcollective', 'ifc', 'official',
    'settings', 'join', 'login', 'signin', 'signup', 'members', 'spaces', 'events', 'projects', 'talent', 'messages',
    'me', 'edit', 'api', 'null', 'undefined', 'joseph-eulo-official', 'everyone'
  ]::text[]
$$;

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'mention', 'reply', 'reaction', 'report_outcome', 'invite_accepted',
  'event_update', 'waitlist_spot', 'answer', 'best_answer', 'listing_contact', 'space_post',
  'message', 'application', 'application_update', 'join_request', 'join_answer', 'film_feedback', 'film_review', 'film_award',
  'live_now', 'everyone'));

-- Where an @everyone went out: the post itself (comment_id unset) or one comment. The app highlights @everyone there.
create table public.everyone_mentions (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts (id) on delete cascade,
  comment_id uuid references public.comments (id) on delete cascade,
  author_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint one_everyone_per_place unique nulls not distinct (post_id, comment_id)
);

alter table public.everyone_mentions enable row level security;
create policy "see @everyone on posts you can see" on public.everyone_mentions for select
  using (private.can_see_post(post_id));
revoke all on public.everyone_mentions from public, anon, authenticated;
grant select on public.everyone_mentions to anon, authenticated;
grant all on public.everyone_mentions to service_role;

-- Community moderators and the Super Admin, by the writer's own role.
create function private.can_mention_everyone(author uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p
    where p.id = author and p.platform_role in ('moderator', 'super_admin')
      and p.deleted_at is null and p.trashed_at is null and not p.is_ai)
$$;

create function private.sync_everyone(post uuid, comment uuid, author uuid, body text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  place uuid;
begin
  if not ('everyone' = any (private.mentioned_handles(body))) or not private.can_mention_everyone(author) then return; end if;
  insert into public.everyone_mentions (post_id, comment_id, author_id) values (post, comment, author)
    on conflict on constraint one_everyone_per_place do nothing
    returning id into place;
  if place is null then return; end if;
  insert into public.notifications (profile_id, kind, actor_id, post_id, comment_id)
    select p.id, 'everyone', author, sync_everyone.post, sync_everyone.comment from public.profiles p
    where p.id <> author and p.deleted_at is null and p.trashed_at is null and not p.is_ai
      and private.member_can_read_post(p.id, sync_everyone.post)
      and private.wants(p.id, 'notify_mentions');
end $$;

create function private.everyone_from_post() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform private.sync_everyone(new.id, null, new.author_id, new.body);
  return null;
end $$;

create function private.everyone_from_comment() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform private.sync_everyone(new.post_id, new.id, new.author_id, new.body);
  return null;
end $$;

create trigger everyone_notice after insert or update of body on public.posts
  for each row execute function private.everyone_from_post();
create trigger everyone_notice after insert or update of body on public.comments
  for each row execute function private.everyone_from_comment();
