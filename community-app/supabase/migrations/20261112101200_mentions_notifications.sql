-- Phase 2, milestone 3: @mentions and notifications (plan, sections 2c, 2d and 2e).
--   * Tags come from the words themselves: every @handle in a post or comment is looked up (an old handle
--     still held for its owner counts) and becomes a tag only when the writer may tag that member ("Who
--     can tag me": everyone, people in a shared Space other than the Lounge, or nobody) and the member can
--     read the post. A "nobody" setting blocks the tag itself, not just the notice, and a tag never shows
--     a private post to someone outside it. Writing @someone who can't be tagged just leaves the words.
--   * The tagged member can remove their tag (remove_my_tag); editing the post later doesn't put it back.
--   * Notifications, readable and markable by their owner only: a tag, a reply to your post, a reaction to
--     your post, the outcome of a report you made (20261112101300) and someone joining through your invite
--     link (20261112101400). Tags and replies follow the member's notification settings. A notice holds no
--     copy of the words: the app shows the post only if its owner can still read it.
--   * A deleted account's tags and notices go with it.
-- Email notices (Resend) come later; this is the in-app inbox.
-- Undo: supabase/rollbacks/20261112101200_mentions_notifications.down.sql

-- Who may tag whom ----------------------------------------------------------------------------------------

-- canTagMember with the writer named (a moderator editing someone's post doesn't tag as themselves).
create function private.can_tag_as(actor uuid, target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when actor is null or target is null or target = actor then false
    when not exists (select 1 from public.profiles p where p.id = target and p.deleted_at is null) then false
    when not exists (select 1 from public.profiles p where p.id = actor and p.deleted_at is null) then false
    else case coalesce((select s.who_can_tag from public.account_settings s where s.profile_id = target), 'everyone')
      when 'everyone' then true
      when 'nobody' then false
      else exists (
        select 1 from public.space_members a
        join public.space_members b on b.space_id = a.space_id
        join public.spaces sp on sp.id = a.space_id
        where a.profile_id = actor and b.profile_id = target and sp.kind <> 'lounge')
    end
  end
$$;

create or replace function private.can_tag(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.can_tag_as(auth.uid(), target)
$$;

-- Whether a member (not necessarily the one asking) can read a post.
create function private.member_can_read_post(member uuid, post uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.posts p where p.id = post and case p.visibility
      when 'public' then true
      when 'members' then member is not null
      else exists (select 1 from public.space_members m where m.space_id = p.space_id and m.profile_id = member) end)
$$;

-- Handles written as @handle, by the parser's rules: at the start of a line or after a space or opening
-- punctuation, not escaped, and not inside a [link](…). Lowercase, each once.
create function private.mentioned_handles(body text) returns text[]
language sql immutable set search_path = '' as $$
  select coalesce(array_agg(distinct lower(m[2])), '{}')
  from regexp_matches(
    regexp_replace(regexp_replace(coalesce(body, ''), '\\.', 'x', 'g'), '\[[^\]\n]*\]\([^)\s]*\)', ' ', 'g'),
    '(^|[\s(\[{"''“‘,;:!?*_])@([A-Za-z0-9]+(-[A-Za-z0-9]+)*)', 'gn') as m
$$;

-- Tags ---------------------------------------------------------------------------------------------------

create table public.mentions (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts (id) on delete cascade,
  -- Set when the tag is in a comment on the post.
  comment_id uuid references public.comments (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  author_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  -- The tagged member took their tag off. Kept, so an edit doesn't tag them again.
  removed_at timestamptz,
  constraint one_tag_per_member unique nulls not distinct (post_id, comment_id, profile_id)
);
create index mentions_tagged on public.mentions (profile_id, created_at desc);

-- Notifications -------------------------------------------------------------------------------------------

create table public.notifications (
  id bigint generated always as identity primary key,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('mention', 'reply', 'reaction', 'report_outcome', 'invite_accepted')),
  actor_id uuid references public.profiles (id) on delete set null,
  post_id uuid references public.posts (id) on delete cascade,
  comment_id uuid references public.comments (id) on delete cascade,
  space_id uuid references public.spaces (id) on delete cascade,
  reaction public.reaction_kind,
  -- A short fixed word for the app, never the member's words: 'hidden' or 'dismissed' for a report.
  detail text check (char_length(detail) <= 40),
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index notifications_inbox on public.notifications (profile_id, created_at desc);

create function private.notify(recipient uuid, what text, actor uuid, post uuid default null, comment uuid default null,
  space uuid default null, reaction public.reaction_kind default null, detail text default null) returns void
language sql security definer set search_path = '' as $$
  insert into public.notifications (profile_id, kind, actor_id, post_id, comment_id, space_id, reaction, detail)
  select recipient, what, actor, post, comment, space, reaction, detail
  where recipient is not null and recipient is distinct from actor
    and exists (select 1 from public.profiles p where p.id = recipient and p.deleted_at is null)
$$;

-- A member's notification switch (Settings), on unless they turned it off.
create function private.wants(member uuid, setting text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select (to_jsonb(s) ->> setting)::boolean from public.account_settings s where s.profile_id = member), true)
$$;

-- Keeping tags in step with the words ---------------------------------------------------------------------

create function private.sync_mentions(post uuid, comment uuid, author uuid, body text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  h text;
  target uuid;
  wanted uuid[] := '{}';
begin
  foreach h in array private.mentioned_handles(body) loop
    select p.id into target from public.profiles p
      where p.handle operator(extensions.=) coalesce(public.resolve_handle(h), h)::extensions.citext and p.deleted_at is null;
    if target is not null and private.can_tag_as(author, target) and private.member_can_read_post(target, post) then
      wanted := wanted || target;
    end if;
  end loop;
  -- Tags whose @handle is gone from the words go too (a removed tag stays removed).
  delete from public.mentions m
    where m.post_id = sync_mentions.post and m.comment_id is not distinct from sync_mentions.comment
      and m.removed_at is null and not (m.profile_id = any (wanted));
  for target in
    insert into public.mentions (post_id, comment_id, profile_id, author_id)
      select sync_mentions.post, sync_mentions.comment, t, author from unnest(wanted) t
      on conflict on constraint one_tag_per_member do nothing
      returning profile_id
  loop
    if private.wants(target, 'notify_mentions') then
      perform private.notify(target, 'mention', author, sync_mentions.post, sync_mentions.comment);
    end if;
  end loop;
end $$;

create function private.mentions_from_post() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform private.sync_mentions(new.id, null, new.author_id, new.body);
  return null;
end $$;

create function private.mentions_from_comment() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform private.sync_mentions(new.post_id, new.id, new.author_id, new.body);
  return null;
end $$;

create trigger mentions_sync after insert or update of body on public.posts
  for each row execute function private.mentions_from_post();
create trigger mentions_sync after insert or update of body on public.comments
  for each row execute function private.mentions_from_comment();

-- Replies and reactions ---------------------------------------------------------------------------------

-- A comment tells the post's author (once: not again if the comment already tagged them).
create function private.notify_reply() returns trigger
language plpgsql security definer set search_path = '' as $$
declare post_author uuid := (select p.author_id from public.posts p where p.id = new.post_id);
begin
  if private.wants(post_author, 'notify_comments')
     and not exists (select 1 from public.notifications n where n.comment_id = new.id and n.profile_id = post_author and n.kind = 'mention') then
    perform private.notify(post_author, 'reply', new.author_id, new.post_id, new.id);
  end if;
  return null;
end $$;
create trigger notify_reply after insert on public.comments for each row execute function private.notify_reply();

-- A reaction tells the post's author; taking it back takes back the notice if it hasn't been read.
create function private.notify_reaction() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform private.notify((select p.author_id from public.posts p where p.id = new.post_id), 'reaction', new.profile_id, new.post_id, null, null, new.kind);
  else
    delete from public.notifications n
      where n.kind = 'reaction' and n.post_id = old.post_id and n.actor_id = old.profile_id and n.reaction = old.kind and n.read_at is null;
  end if;
  return null;
end $$;
create trigger notify_reaction after insert or delete on public.reactions for each row execute function private.notify_reaction();

-- Deleted accounts ----------------------------------------------------------------------------------------

-- When an account is deleted (request_account_deletion), its tags and notices go too.
create function private.forget_deleted_account() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.mentions where profile_id = new.id;
  delete from public.notifications where profile_id = new.id;
  return null;
end $$;
create trigger forget_deleted_account after update of deleted_at on public.profiles
  for each row when (old.deleted_at is null and new.deleted_at is not null) execute function private.forget_deleted_account();

-- What members call -----------------------------------------------------------------------------------------

-- Take your own tag off a post (comment null) or one of its comments. Returns how many tags came off.
create function public.remove_my_tag(post uuid, comment uuid default null) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if auth.uid() is null then raise exception 'Sign in to change your tags.'; end if;
  update public.mentions m set removed_at = now()
    where m.post_id = remove_my_tag.post and m.comment_id is not distinct from remove_my_tag.comment
      and m.profile_id = auth.uid() and m.removed_at is null;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'You aren''t tagged there.'; end if;
  update public.notifications set read_at = coalesce(read_at, now())
    where profile_id = auth.uid() and kind = 'mention' and post_id = remove_my_tag.post and comment_id is not distinct from remove_my_tag.comment;
  return n;
end $$;

-- Mark some notifications (or all, with null) as read. Returns how many changed.
create function public.mark_notifications_read(ids bigint[] default null) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if auth.uid() is null then raise exception 'Sign in to see your notifications.'; end if;
  update public.notifications set read_at = now()
    where profile_id = auth.uid() and read_at is null and (ids is null or id = any (ids));
  get diagnostics n = row_count;
  return n;
end $$;

-- Members to suggest after "@": only people the asker may tag, best matches first (handle or name starting
-- with what was typed, then a word of the name, then anywhere). Empty when the directory is switched off.
create function public.mention_suggestions(q text, max_results int default 6) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x.card order by x.score desc, x.display_name), '[]'::jsonb) from (
    select s.* from (
      select private.member_card(p) as card, p.display_name,
        case
          when coalesce(btrim(q), '') = '' then 0
          when p.handle::text like lower(btrim(q)) || '%' or lower(p.display_name) like lower(btrim(q)) || '%' then 3
          when exists (select 1 from regexp_split_to_table(lower(p.display_name), '[\s-]+') w where w like lower(btrim(q)) || '%') then 2
          when p.handle::text like '%' || lower(btrim(q)) || '%' or lower(p.display_name) like '%' || lower(btrim(q)) || '%' then 1
          else -1 end as score
      from public.profiles p
      where p.deleted_at is null and private.can_tag(p.id)
        and coalesce((select m.enabled from public.community_modules m where m.id = 'members'), true)
    ) s
    where s.score >= 0
    order by s.score desc, s.display_name
    limit greatest(1, least(coalesce(max_results, 6), 20))
  ) x
$$;

-- Row-level security and API access --------------------------------------------------------------------

alter table public.mentions enable row level security;
alter table public.notifications enable row level security;

-- Tags show with the post they're on, to whoever can see it (and always to the tagged member).
create policy "see tags on posts you can see" on public.mentions for select
  using (profile_id = auth.uid() or private.can_see_post(post_id));
create policy "see your own notifications" on public.notifications for select using (profile_id = auth.uid());

revoke all on public.mentions, public.notifications from anon, authenticated;
grant select on public.mentions to anon, authenticated;
grant select on public.notifications to authenticated;
grant all on public.mentions, public.notifications to service_role;
grant usage, select on all sequences in schema public to service_role;

revoke execute on function public.remove_my_tag(uuid, uuid), public.mark_notifications_read(bigint[]), public.mention_suggestions(text, int) from public, anon;
grant execute on function public.remove_my_tag(uuid, uuid), public.mark_notifications_read(bigint[]), public.mention_suggestions(text, int) to authenticated;
