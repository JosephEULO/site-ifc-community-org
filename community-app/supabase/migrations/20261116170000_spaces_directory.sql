-- The Spaces page (Joey's mockup 07, 2026-11-16, his yes to every default):
--   1. Topics: up to 5 short tags on each Space, set by staff or the Space's own moderators. The page filters by them.
--   2. Featured Spaces: a short list staff pick, shown first in a carousel.
--   3. Request a Space: any member can ask for a new Space; the Super Admin approves (the Space is made, with the
--      member as its moderator) or declines, with a note. The Super Admin can still create a Space directly.
--   4. Personal invites: a Space's moderators (and the Super Admin) invite a member by name; the member accepts or
--      declines under My Invites. This sits beside the existing invite links.
--   5. New-post dots: the page shows a dot on each of your Spaces with posts you haven't seen since you last opened it.
--   6. space_directory(): what the page needs per Space in one call (topics, featured order, recent activity, a few
--      member faces, the new-post dot).
-- Rollback: supabase/rollbacks/20261116170000_spaces_directory.down.sql

-- 1. Topics ---------------------------------------------------------------------------------------------------------

alter table public.spaces add column topics text[] not null default '{}' check (cardinality(topics) <= 5);

create function private.clean_topics(words text[]) returns text[]
language sql immutable set search_path = '' as $$
  select coalesce(array_agg(t order by ord), '{}') from (
    select distinct on (lower(t)) t, ord from (
      select regexp_replace(btrim(w), '\s+', ' ', 'g') t, ord from unnest(coalesce(words, '{}')) with ordinality as u (w, ord)
    ) x where char_length(t) between 2 and 30 order by lower(t), ord
  ) y
$$;

create function public.save_space_topics(space uuid, topics text[]) returns text[]
language plpgsql security definer set search_path = '' as $$
declare cleaned text[] := private.clean_topics(save_space_topics.topics);
begin
  if not private.can_moderate_space(save_space_topics.space) then raise exception 'Only the team or this Space''s moderators can set its topics.'; end if;
  if cardinality(cleaned) > 5 then raise exception 'A Space can have up to 5 topics.'; end if;
  update public.spaces s set topics = cleaned where s.id = save_space_topics.space;
  if not found then raise exception 'That Space isn''t here.'; end if;
  return cleaned;
end $$;

-- 2. Featured Spaces -----------------------------------------------------------------------------------------------

create table public.space_features (
  space_id uuid primary key references public.spaces (id) on delete cascade,
  rank smallint not null check (rank between 1 and 8),
  picked_by uuid references public.profiles (id) on delete set null,
  picked_at timestamptz not null default now()
);
alter table public.space_features enable row level security;
create policy "see featured Spaces you can see" on public.space_features for select using (private.can_see_space(space_id));
grant select on public.space_features to anon, authenticated;
grant select, insert, update, delete on public.space_features to service_role;

create function public.save_featured_spaces(spaces uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare picked uuid[] := coalesce((select array_agg(x order by ord) from (
  select distinct on (x) x, ord from unnest(coalesce(save_featured_spaces.spaces, '{}')) with ordinality as u (x, ord) order by x, ord) d), '{}');
begin
  if not private.can_moderate() then raise exception 'Only the team can pick featured Spaces.'; end if;
  if cardinality(picked) > 8 then raise exception 'Feature up to 8 Spaces.'; end if;
  if exists (select 1 from unnest(picked) x where not exists (select 1 from public.spaces s where s.id = x and s.kind = 'group' and s.trashed_at is null)) then
    raise exception 'Only Spaces (not the Lounge or the Lab) can be featured.';
  end if;
  delete from public.space_features where true;
  insert into public.space_features (space_id, rank, picked_by)
    select x, ord::smallint, auth.uid() from unnest(picked) with ordinality as u (x, ord);
  perform private.write_audit('space', 'Changed featured Spaces', cardinality(picked) || ' featured');
end $$;

-- 5. New-post dots ---------------------------------------------------------------------------------------------------

create table public.space_reads (
  profile_id uuid not null references public.profiles (id) on delete cascade,
  space_id uuid not null references public.spaces (id) on delete cascade,
  last_read_at timestamptz not null default now(),
  primary key (profile_id, space_id)
);
alter table public.space_reads enable row level security;
create policy "see your own read marks" on public.space_reads for select using (profile_id = auth.uid());
grant select on public.space_reads to authenticated;
grant select, insert, update, delete on public.space_reads to service_role;

create function public.mark_space_read(space uuid) returns void
language sql security definer set search_path = '' as $$
  insert into public.space_reads (profile_id, space_id, last_read_at)
  select auth.uid(), mark_space_read.space, now()
  where auth.uid() is not null and private.is_space_member(mark_space_read.space)
  on conflict (profile_id, space_id) do update set last_read_at = excluded.last_read_at
$$;

-- 6. What the page needs per Space -------------------------------------------------------------------------------------

create function public.space_directory() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', s.id, 'topics', s.topics,
      'featuredRank', (select f.rank from public.space_features f where f.space_id = s.id),
      'activeScore', (select count(*) from public.posts p where p.space_id = s.id and p.hidden_at is null and p.trashed_at is null
        and p.created_at > now() - interval '30 days'),
      'hasNew', auth.uid() is not null and exists (
        select 1 from public.space_members m where m.space_id = s.id and m.profile_id = auth.uid()
          and exists (select 1 from public.posts p where p.space_id = s.id and p.author_id <> auth.uid() and p.hidden_at is null
            and p.trashed_at is null and p.created_at > coalesce((select r.last_read_at from public.space_reads r
              where r.profile_id = auth.uid() and r.space_id = s.id), m.joined_at))),
      'faces', case when private.can_see_space_members(s.id) then coalesce((select jsonb_agg(jsonb_build_object(
          'id', x.id, 'handle', x.handle, 'display_name', x.display_name, 'avatar', x.avatar) order by x.joined_at desc)
        from (select p.id, p.handle, p.display_name, p.avatar, m.joined_at from public.space_members m join public.profiles p on p.id = m.profile_id
          where m.space_id = s.id and p.deleted_at is null and p.trashed_at is null and (not p.is_demo or private.demo_on())
          order by m.joined_at desc limit 3) x), '[]'::jsonb) else '[]'::jsonb end
    ) order by s.created_at), '[]'::jsonb)
  from public.spaces s
  where s.trashed_at is null and private.can_see_space(s.id) and (not s.is_demo or private.demo_on())
$$;

-- 3. Request a Space, and making one ---------------------------------------------------------------------------------

create table public.space_requests (
  id uuid primary key default gen_random_uuid(),
  requested_by uuid not null references public.profiles (id) on delete cascade,
  name text not null check (char_length(name) between 3 and 60),
  tagline text not null check (char_length(tagline) between 5 and 120),
  description text not null check (char_length(description) between 10 and 1800),
  visibility public.space_visibility not null check (visibility in ('public', 'members', 'private')),
  topics text[] not null default '{}' check (cardinality(topics) <= 5),
  reason text not null default '' check (char_length(reason) <= 1000),
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined')),
  note text not null default '' check (char_length(note) <= 500),
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  space_id uuid references public.spaces (id) on delete set null,
  created_at timestamptz not null default now()
);
create index space_requests_queue on public.space_requests (status, created_at);
alter table public.space_requests enable row level security;
create policy "see your own Space requests, or all of them as Super Admin" on public.space_requests for select
  using (requested_by = auth.uid() or private.is_super_admin());
grant select on public.space_requests to authenticated;
grant select, insert, update, delete on public.space_requests to service_role;

-- A Space's address from its name: lowercase words joined by dashes, numbered when taken.
create function private.new_space_slug(name text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare base text := left(btrim(regexp_replace(lower(name), '[^a-z0-9]+', '-', 'g'), '-'), 36); candidate text; n int := 1;
begin
  if base = '' then base := 'space'; end if;
  candidate := base;
  while candidate in ('lab', 'lounge', 'new', 'invites', 'requests') or exists (select 1 from public.spaces s where s.slug operator(extensions.=) candidate::extensions.citext) loop
    n := n + 1; candidate := base || '-' || n;
  end loop;
  return candidate;
end $$;

create function private.make_space(name text, tagline text, description text, visibility public.space_visibility, topics text[], moderators uuid[])
returns public.spaces
language plpgsql security definer set search_path = '' as $$
declare made public.spaces; who uuid;
begin
  if visibility not in ('public', 'members', 'private') then raise exception 'Choose who can join.'; end if;
  if exists (select 1 from public.spaces s where lower(s.name) = lower(btrim(make_space.name)) and s.trashed_at is null) then
    raise exception 'A Space with that name already exists.';
  end if;
  insert into public.spaces (slug, name, tagline, description, visibility, kind, topics, created_by)
    values (private.new_space_slug(make_space.name), btrim(make_space.name), btrim(make_space.tagline), btrim(make_space.description),
      make_space.visibility, 'group', private.clean_topics(make_space.topics), auth.uid())
    returning * into made;
  foreach who in array coalesce(moderators, '{}') loop
    insert into public.space_members (space_id, profile_id) values (made.id, who) on conflict do nothing;
    insert into public.space_moderators (space_id, profile_id) values (made.id, who) on conflict do nothing;
  end loop;
  return made;
end $$;

-- The Super Admin makes a Space directly.
create function public.create_space(name text, tagline text, description text, visibility public.space_visibility,
  moderators uuid[] default '{}', topics text[] default '{}') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare made public.spaces;
begin
  if not private.is_super_admin() then raise exception 'Only the Super Admin can create a Space directly. Members can request one.'; end if;
  if char_length(btrim(coalesce(name, ''))) not between 3 and 60 then raise exception 'Space names need 3 to 60 characters.'; end if;
  if char_length(btrim(coalesce(tagline, ''))) not between 5 and 120 then raise exception 'Taglines need 5 to 120 characters.'; end if;
  if char_length(btrim(coalesce(description, ''))) not between 10 and 1800 then raise exception 'Descriptions need 10 to 600 characters.'; end if;
  if exists (select 1 from unnest(coalesce(moderators, '{}')) m where not private.is_active_member(m)) then raise exception 'Choose moderators from the member list.'; end if;
  made := private.make_space(name, tagline, description, visibility, topics, moderators);
  perform private.write_audit_about('space', 'Created a Space', 'space', made.id::text, null, jsonb_build_object('name', made.name));
  return jsonb_build_object('id', made.id, 'slug', made.slug::text);
end $$;

create function public.request_space(name text, tagline text, description text, visibility public.space_visibility,
  topics text[] default '{}', reason text default '') returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); made uuid;
begin
  if me is null or not private.is_active_member(me) or private.is_ai_account(me) then raise exception 'Join the Collective to request a Space.'; end if;
  if char_length(btrim(coalesce(name, ''))) not between 3 and 60 then raise exception 'Space names need 3 to 60 characters.'; end if;
  if char_length(btrim(coalesce(tagline, ''))) not between 5 and 120 then raise exception 'Taglines need 5 to 120 characters.'; end if;
  if char_length(btrim(coalesce(description, ''))) not between 10 and 1800 then raise exception 'Tell us what the Space is for in 10 characters or more.'; end if;
  if visibility not in ('public', 'members', 'private') then raise exception 'Choose who can join.'; end if;
  if char_length(coalesce(reason, '')) > 1000 then raise exception 'Keep the reason to 1,000 characters.'; end if;
  if (select count(*) from public.space_requests r where r.requested_by = me and r.status = 'pending') >= 3 then
    raise exception 'You have 3 requests waiting already. The team will answer those first.';
  end if;
  if exists (select 1 from public.spaces s where lower(s.name) = lower(btrim(request_space.name)) and s.trashed_at is null) then
    raise exception 'A Space with that name already exists.';
  end if;
  insert into public.space_requests (requested_by, name, tagline, description, visibility, topics, reason)
    values (me, btrim(name), btrim(tagline), btrim(description), visibility, private.clean_topics(topics), coalesce(btrim(reason), ''))
    returning id into made;
  perform private.notify_link(p.id, 'space_request', me, '/admin/spaces', btrim(request_space.name))
    from public.profiles p where p.platform_role = 'super_admin' and p.deleted_at is null;
  return made;
end $$;

create function public.review_space_request(request uuid, approve boolean, note text default '') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.space_requests; made public.spaces;
begin
  if not private.is_super_admin() then raise exception 'Only the Super Admin answers Space requests.'; end if;
  if char_length(coalesce(note, '')) > 500 then raise exception 'Keep the note to 500 characters.'; end if;
  select * into r from public.space_requests x where x.id = review_space_request.request for update;
  if r.id is null then raise exception 'That request isn''t here.'; end if;
  if r.status <> 'pending' then raise exception 'That request has been answered already.'; end if;
  if approve then
    made := private.make_space(r.name, r.tagline, r.description, r.visibility, r.topics, array[r.requested_by]);
    update public.space_requests set status = 'approved', note = coalesce(btrim(review_space_request.note), ''), reviewed_by = auth.uid(),
      reviewed_at = now(), space_id = made.id where id = r.id;
    perform private.notify_link(r.requested_by, 'space_request_answer', auth.uid(), '/spaces/' || made.slug::text, 'approved');
    perform private.write_audit_about('space', 'Approved a Space request', 'space', made.id::text, null, jsonb_build_object('name', made.name));
    return jsonb_build_object('status', 'approved', 'spaceId', made.id, 'slug', made.slug::text);
  end if;
  update public.space_requests set status = 'declined', note = coalesce(btrim(review_space_request.note), ''), reviewed_by = auth.uid(),
    reviewed_at = now() where id = r.id;
  perform private.notify_link(r.requested_by, 'space_request_answer', auth.uid(), '/spaces/requests', 'declined');
  perform private.write_audit('space', 'Declined a Space request', r.name);
  return jsonb_build_object('status', 'declined');
end $$;

-- 4. Personal invites ----------------------------------------------------------------------------------------------------

create table public.space_member_invites (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references public.spaces (id) on delete cascade,
  invitee_id uuid not null references public.profiles (id) on delete cascade,
  invited_by uuid references public.profiles (id) on delete set null,
  note text not null default '' check (char_length(note) <= 300),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'cancelled')),
  created_at timestamptz not null default now(),
  responded_at timestamptz
);
create unique index space_member_invites_one_pending on public.space_member_invites (space_id, invitee_id) where status = 'pending';
create index space_member_invites_mine on public.space_member_invites (invitee_id, status);
alter table public.space_member_invites enable row level security;
create policy "see invites sent to you, or to a Space you run" on public.space_member_invites for select
  using (invitee_id = auth.uid() or private.can_manage_invites(space_id));
grant select on public.space_member_invites to authenticated;
grant select, insert, update, delete on public.space_member_invites to service_role;

create function public.invite_to_space(space uuid, member uuid, note text default '') returns uuid
language plpgsql security definer set search_path = '' as $$
declare made uuid; sp public.spaces;
begin
  select * into sp from public.spaces s where s.id = invite_to_space.space and s.trashed_at is null;
  if sp.id is null then raise exception 'That Space isn''t here.'; end if;
  if sp.kind <> 'group' or not (private.is_super_admin() or private.is_space_moderator(sp.id)) then
    raise exception 'Only this Space''s moderators can invite people to it.';
  end if;
  if not private.is_active_member(member) or private.is_ai_account(member) then raise exception 'Choose a member to invite.'; end if;
  if exists (select 1 from public.space_members m where m.space_id = sp.id and m.profile_id = member) then raise exception 'They''re in this Space already.'; end if;
  if private.blocked_between(auth.uid(), member) then raise exception 'You can''t invite them.'; end if;
  if char_length(coalesce(note, '')) > 300 then raise exception 'Keep the note to 300 characters.'; end if;
  insert into public.space_member_invites (space_id, invitee_id, invited_by, note)
    values (sp.id, member, auth.uid(), coalesce(btrim(note), ''))
    on conflict (space_id, invitee_id) where status = 'pending' do nothing
    returning id into made;
  if made is null then raise exception 'They have an invite to this Space waiting already.'; end if;
  perform private.notify_link(member, 'space_invite', auth.uid(), '/spaces/invites', sp.name);
  return made;
end $$;

create function public.respond_space_invite(invite uuid, accept boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare i public.space_member_invites; sp public.spaces;
begin
  select * into i from public.space_member_invites x where x.id = respond_space_invite.invite and x.invitee_id = auth.uid() for update;
  if i.id is null then raise exception 'That invite isn''t here.'; end if;
  if i.status <> 'pending' then raise exception 'That invite has been answered already.'; end if;
  select * into sp from public.spaces s where s.id = i.space_id and s.trashed_at is null;
  if sp.id is null then
    update public.space_member_invites set status = 'cancelled', responded_at = now() where id = i.id;
    raise exception 'That Space is gone.';
  end if;
  update public.space_member_invites set status = case when accept then 'accepted' else 'declined' end, responded_at = now() where id = i.id;
  if accept then
    insert into public.space_members (space_id, profile_id) values (sp.id, auth.uid()) on conflict do nothing;
    perform private.notify_link(i.invited_by, 'invite_accepted', auth.uid(), '/spaces/' || sp.slug::text, sp.name);
  end if;
  return jsonb_build_object('status', case when accept then 'accepted' else 'declined' end, 'slug', sp.slug::text);
end $$;

create function public.cancel_space_invite(invite uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare i public.space_member_invites;
begin
  select * into i from public.space_member_invites x where x.id = cancel_space_invite.invite for update;
  if i.id is null or not (i.invited_by = auth.uid() or private.can_manage_invites(i.space_id)) then raise exception 'That invite isn''t yours to cancel.'; end if;
  if i.status <> 'pending' then raise exception 'That invite has been answered already.'; end if;
  update public.space_member_invites set status = 'cancelled', responded_at = now() where id = i.id;
end $$;

-- Your waiting invites, with enough of each Space to decide (a private Space included: you were invited to it).
create function public.my_space_invites() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', i.id, 'note', i.note, 'createdAt', i.created_at,
      'space', jsonb_build_object('id', s.id, 'slug', s.slug::text, 'name', s.name, 'tagline', s.tagline, 'visibility', s.visibility,
        'cover', s.cover, 'memberCount', (select count(*) from public.space_members m where m.space_id = s.id)),
      'invitedBy', (select jsonb_build_object('id', p.id, 'handle', p.handle, 'display_name', p.display_name, 'avatar', p.avatar)
        from public.profiles p where p.id = i.invited_by and p.deleted_at is null)
    ) order by i.created_at desc), '[]'::jsonb)
  from public.space_member_invites i join public.spaces s on s.id = i.space_id
  where i.invitee_id = auth.uid() and i.status = 'pending' and s.trashed_at is null
$$;

-- Notifications for the new steps -----------------------------------------------------------------------------------------

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'mention', 'reply', 'reaction', 'report_outcome', 'invite_accepted',
  'event_update', 'waitlist_spot', 'answer', 'best_answer', 'listing_contact', 'space_post',
  'message', 'application', 'application_update', 'join_request', 'join_answer', 'film_feedback', 'film_review', 'film_award',
  'live_now', 'everyone', 'space_invite', 'space_request', 'space_request_answer'));

-- Grants --------------------------------------------------------------------------------------------------------------------

revoke execute on function public.save_space_topics(uuid, text[]), public.save_featured_spaces(uuid[]), public.mark_space_read(uuid),
  public.space_directory(), public.create_space(text, text, text, public.space_visibility, uuid[], text[]),
  public.request_space(text, text, text, public.space_visibility, text[], text), public.review_space_request(uuid, boolean, text),
  public.invite_to_space(uuid, uuid, text), public.respond_space_invite(uuid, boolean), public.cancel_space_invite(uuid),
  public.my_space_invites() from public, anon;
grant execute on function public.save_space_topics(uuid, text[]), public.save_featured_spaces(uuid[]), public.mark_space_read(uuid),
  public.space_directory(), public.create_space(text, text, text, public.space_visibility, uuid[], text[]),
  public.request_space(text, text, text, public.space_visibility, text[], text), public.review_space_request(uuid, boolean, text),
  public.invite_to_space(uuid, uuid, text), public.respond_space_invite(uuid, boolean), public.cancel_space_invite(uuid),
  public.my_space_invites() to authenticated;
grant execute on function public.space_directory() to anon;
revoke execute on function private.clean_topics(text[]), private.new_space_slug(text),
  private.make_space(text, text, text, public.space_visibility, text[], uuid[]) from public, anon, authenticated;
