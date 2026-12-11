-- Phase 2, milestone 1: access rules. Row-level security on every core table, mirroring the
-- Phase 1 policy module (src/core/permissions). Helpers run as their owner so policies don't
-- recurse, and live in the private schema so the API can't call them directly.
-- Undo: supabase/rollbacks/20261112100100_access_rules.down.sql

grant usage on schema private to anon, authenticated, service_role;

-- Who is asking -----------------------------------------------------------------------------------

create function private.my_role() returns public.platform_role
language sql stable security definer set search_path = '' as $$
  select p.platform_role from public.profiles p where p.id = auth.uid()
$$;

create function private.is_super_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.my_role() = 'super_admin', false)
$$;

-- Community moderators and the super-admin (Joey, 2026-11-12).
create function private.can_moderate() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.my_role() in ('moderator', 'super_admin'), false)
$$;

create function private.is_space_member(space uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.space_members m where m.space_id = space and m.profile_id = auth.uid())
$$;

create function private.is_space_moderator(space uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.space_moderators m where m.space_id = space and m.profile_id = auth.uid())
$$;

create function private.space_visibility_of(space uuid) returns public.space_visibility
language sql stable security definer set search_path = '' as $$
  select s.visibility from public.spaces s where s.id = space
$$;

create function private.space_kind_of(space uuid) returns public.space_kind
language sql stable security definer set search_path = '' as $$
  select s.kind from public.spaces s where s.id = space
$$;

-- Private Spaces are listed only to their members and the super-admin.
create function private.can_see_space(space uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case private.space_visibility_of(space)
    when 'private' then private.is_space_member(space) or private.is_super_admin()
    when null then false
    else true end
$$;

-- Reading and posting inside a Space. Lab content needs actual membership, which only the
-- super-admin's approval creates: a pending application is not access.
create function private.can_participate_in_space(space uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case private.space_visibility_of(space)
    when 'public' then auth.uid() is not null
    when 'members' then auth.uid() is not null
    when 'private' then private.is_space_member(space)
    when 'application' then private.is_space_member(space)
    else false end
$$;

create function private.can_read_post(vis public.post_visibility, space uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case vis
    when 'public' then true
    when 'members' then auth.uid() is not null
    when 'space' then private.is_space_member(space)
    else false end
$$;

-- A post as this viewer may see it: readable, and not hidden unless they moderate.
create function private.can_see_post(post uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.posts p
    where p.id = post and private.can_read_post(p.visibility, p.space_id) and (p.hidden_at is null or private.can_moderate())
  )
$$;

-- The visibility a new post in a Space must have: public Spaces stay readable by everyone,
-- members-only Spaces by members, and private Spaces and the Lab by their members only.
create function private.post_visibility_for_space(space uuid) returns public.post_visibility
language sql stable security definer set search_path = '' as $$
  select case private.space_visibility_of(space) when 'public' then 'public' when 'members' then 'members' else 'space' end::public.post_visibility
$$;

grant execute on all functions in schema private to anon, authenticated, service_role;

-- Row-level security ------------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.role_categories enable row level security;
alter table public.departments enable row level security;
alter table public.roles enable row level security;
alter table public.profile_roles enable row level security;
alter table public.spaces enable row level security;
alter table public.space_members enable row level security;
alter table public.space_moderators enable row level security;
alter table public.posts enable row level security;
alter table public.comments enable row level security;
alter table public.reactions enable row level security;
alter table public.lab_applications enable row level security;
alter table public.lab_application_events enable row level security;
alter table public.community_modules enable row level security;
alter table public.space_modules enable row level security;
alter table public.module_access enable row level security;
alter table public.audit_log enable row level security;

-- Profiles: public pages. Members edit their own; moderators and the super-admin can change
-- anyone's pictures (the guard trigger limits what each may change).
create policy "profiles are public" on public.profiles for select using (true);
create policy "edit own profile, or pictures as a moderator" on public.profiles for update
  using (id = auth.uid() or private.can_moderate())
  with check (id = auth.uid() or private.can_moderate());

-- Taxonomy: everyone reads it; the super-admin edits it.
create policy "categories are public" on public.role_categories for select using (true);
create policy "super-admin edits categories" on public.role_categories for all using (private.is_super_admin()) with check (private.is_super_admin());
create policy "departments are public" on public.departments for select using (true);
create policy "super-admin edits departments" on public.departments for all using (private.is_super_admin()) with check (private.is_super_admin());
create policy "roles are public" on public.roles for select using (true);
create policy "super-admin adds roles" on public.roles for insert with check (private.is_super_admin());
create policy "super-admin edits roles" on public.roles for update using (private.is_super_admin()) with check (private.is_super_admin());

create policy "profile roles are public" on public.profile_roles for select using (true);
create policy "choose own roles from active ones" on public.profile_roles for insert
  with check ((profile_id = auth.uid() or private.is_super_admin())
    and exists (select 1 from public.roles r where r.id = role_id and r.active));
create policy "change own roles" on public.profile_roles for update
  using (profile_id = auth.uid() or private.is_super_admin())
  with check (profile_id = auth.uid() or private.is_super_admin());
create policy "remove own roles" on public.profile_roles for delete
  using (profile_id = auth.uid() or private.is_super_admin());

-- Spaces.
create policy "see Spaces you may know about" on public.spaces for select using (private.can_see_space(id));
create policy "super-admin creates Spaces" on public.spaces for insert with check (private.is_super_admin());
create policy "super-admin, Space moderators and moderators edit Spaces" on public.spaces for update
  using (private.is_super_admin() or private.is_space_moderator(id) or private.can_moderate())
  with check (private.is_super_admin() or private.is_space_moderator(id) or private.can_moderate());

-- Memberships. Joining the Lab never happens here: only review_lab_application() adds Lab members.
create policy "see members of Spaces you can see" on public.space_members for select
  using (private.is_super_admin() or private.is_space_member(space_id)
    or (private.space_visibility_of(space_id) in ('public', 'members') and auth.uid() is not null));
create policy "join open Spaces, or add people to non-Lab Spaces you run" on public.space_members for insert
  with check (
    (profile_id = auth.uid() and private.space_visibility_of(space_id) in ('public', 'members'))
    or ((private.is_super_admin() or private.is_space_moderator(space_id)) and private.space_kind_of(space_id) <> 'lab')
  );
create policy "leave a Space, or remove people from one you run (never the Lounge)" on public.space_members for delete
  using (private.space_kind_of(space_id) <> 'lounge'
    and (profile_id = auth.uid() or private.is_super_admin() or private.is_space_moderator(space_id)));

create policy "see who moderates Spaces you can see" on public.space_moderators for select using (private.can_see_space(space_id));
create policy "super-admin picks Space moderators" on public.space_moderators for all using (private.is_super_admin()) with check (private.is_super_admin());

-- Posts. Nothing is deleted: moderators hide instead.
create policy "read posts you are allowed to" on public.posts for select
  using (private.can_read_post(visibility, space_id) and (hidden_at is null or private.can_moderate()));
create policy "post as yourself where you can take part" on public.posts for insert
  with check (
    author_id = auth.uid() and hidden_at is null and pinned = false
    and (
      (space_id is null and visibility in ('public', 'members'))
      or (space_id is not null and private.can_participate_in_space(space_id) and visibility = private.post_visibility_for_space(space_id))
    )
  );
create policy "edit own posts, or any post as a moderator" on public.posts for update
  using (author_id = auth.uid() or private.can_moderate())
  with check (author_id = auth.uid() or private.can_moderate());

create policy "read comments on posts you can see" on public.comments for select
  using (private.can_see_post(post_id) and (hidden_at is null or private.can_moderate()));
create policy "comment as yourself on posts you can see" on public.comments for insert
  with check (author_id = auth.uid() and hidden_at is null and private.can_see_post(post_id));
create policy "edit own comments, or any comment as a moderator" on public.comments for update
  using (author_id = auth.uid() or private.can_moderate())
  with check (author_id = auth.uid() or private.can_moderate());

create policy "see reactions on posts you can see" on public.reactions for select using (private.can_see_post(post_id));
create policy "react as yourself" on public.reactions for insert with check (profile_id = auth.uid() and private.can_see_post(post_id));
create policy "take back your own reaction" on public.reactions for delete using (profile_id = auth.uid());

-- Lab applications: read your own (or all, as super-admin). Writes go through
-- submit_lab_application() and review_lab_application() only.
create policy "see your own application" on public.lab_applications for select
  using (profile_id = auth.uid() or private.is_super_admin());
create policy "see your own application's history" on public.lab_application_events for select
  using (private.is_super_admin() or exists (
    select 1 from public.lab_applications a where a.id = application_id and a.profile_id = auth.uid()));

-- Module switches: everyone can read them (the app hides switched-off modules); the super-admin changes them.
create policy "module switches are public" on public.community_modules for select using (true);
create policy "super-admin switches modules" on public.community_modules for update using (private.is_super_admin()) with check (private.is_super_admin());
create policy "Space switches are readable" on public.space_modules for select using (private.can_see_space(space_id));
create policy "super-admin switches Space modules" on public.space_modules for all using (private.is_super_admin()) with check (private.is_super_admin());
create policy "module tiers are public" on public.module_access for select using (true);
create policy "super-admin sets module tiers" on public.module_access for update using (private.is_super_admin()) with check (private.is_super_admin());

-- Audit log: the super-admin reads it; nobody writes it directly (no insert, update or delete policy).
create policy "super-admin reads the audit log" on public.audit_log for select using (private.is_super_admin());
