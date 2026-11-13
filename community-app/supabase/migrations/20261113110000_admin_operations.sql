-- Milestone 7, admin and operations (Phase 2 plan, sections 2c, 2h, 2l and 6a).
--
--   1. A 30-day trash. The Super Admin can move any Space, event, project, post, comment or member profile to
--      the trash. It disappears for everyone at once (the database hides it, not only the screens), can be put
--      back for 30 days, and is then removed for good by the daily upkeep. Indie Film Lab and The Lounge can't be
--      trashed, and neither can a super-admin account.
--   2. Before and after in the audit log: every edit to a Space, event, project, post, comment or profile that the
--      log records now also keeps the old and new values of what changed.
--   3. Adding a member by email invite: the Super Admin fills in the member's details, the server makes the sign-in
--      account and emails a one-time link (Resend). The link works for 7 days; it can be sent again or cancelled.
--      The email address stays in the sign-in system, never in this database's tables or the audit log.
--   4. Data retention: how long old notifications, sent emails, support chats, bug reports, error reports and Stripe
--      events are kept, run by the daily upkeep (or by hand from Admin > Health).
--   5. Site health: errors the app reports, the email queue, backups and the last upkeep run, for Admin > Health,
--      with an alert email to the Super Admin when something needs a look.
--   6. Support: a Support chat on the Help page with an AI helper that answers from Joey's help text, steps back when
--      staff reply, can be asked for a person, and files bug reports for Admin > Bug reports. The helper is off until
--      the Super Admin turns it on (and needs the server's Claude key). It has no powers: it only writes text.
--
-- Rules kept: Indie Film Lab access still comes only from the Super Admin approving an application. Nothing here
-- can add anyone to the Lab: invited members can't be put in it, restoring a member doesn't restore anything Lab
-- related that wasn't theirs, and the support helper's account can't approve or decline anything.

-- 0. New audit areas and email templates ----------------------------------------------------------------------

alter type public.audit_area add value if not exists 'trash';
alter type public.audit_area add value if not exists 'support';
alter type public.audit_area add value if not exists 'operations';

alter table public.email_outbox drop constraint email_outbox_template_check;
alter table public.email_outbox add constraint email_outbox_template_check
  check (template in ('lab_received', 'lab_approved', 'lab_declined', 'lab_info_requested', 'trial_ending', 'payment_failed',
    'member_invite', 'bug_report', 'support_person', 'health_alert'));

-- 1. Before and after in the audit log ------------------------------------------------------------------------

alter table public.audit_log
  add column target_kind text check (target_kind in ('space', 'event', 'project', 'post', 'comment', 'member', 'support', 'bug_report')),
  add column target_id text check (char_length(target_id) <= 100),
  add column before jsonb check (before is null or jsonb_typeof(before) = 'object'),
  add column after jsonb check (after is null or jsonb_typeof(after) = 'object');
create index audit_log_target on public.audit_log (target_kind, target_id, at desc);

-- The values a change touched, old and new, without bookkeeping columns. Long text is kept whole up to 4,000
-- characters so the log stays readable.
create function private.audit_diff(a jsonb, b jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_object_agg(k, jsonb_build_object('before', a -> k, 'after', b -> k)), '{}'::jsonb)
  from (select k from jsonb_object_keys(coalesce(b, '{}'::jsonb) || coalesce(a, '{}'::jsonb)) k) keys
  where k not in ('updated_at', 'search', 'last_message_at') and (a -> k) is distinct from (b -> k)
$$;

-- Runs first among a row's after-update triggers (the name sorts before "audit_"): it notes what changed, and the
-- audit trigger that follows stores it with its summary line (private.write_audit reads and clears the note).
create function private.note_audit_change() returns trigger
language plpgsql set search_path = '' as $$
declare
  d jsonb;
begin
  if not private.from_app_user() then return null; end if;
  d := private.audit_diff(to_jsonb(old), to_jsonb(new));
  perform set_config('ifc.audit_target', case tg_table_name when 'spaces' then 'space' when 'events' then 'event'
    when 'projects' then 'project' when 'posts' then 'post' when 'comments' then 'comment' else 'member' end || ':' || new.id::text, true);
  perform set_config('ifc.audit_before', coalesce((select jsonb_object_agg(k, v -> 'before') from jsonb_each(d) e(k, v)), '{}')::text, true);
  perform set_config('ifc.audit_after', coalesce((select jsonb_object_agg(k, v -> 'after') from jsonb_each(d) e(k, v)), '{}')::text, true);
  return null;
end $$;

create trigger aa_note_change after update on public.spaces for each row execute function private.note_audit_change();
create trigger aa_note_change after update on public.events for each row execute function private.note_audit_change();
create trigger aa_note_change after update on public.projects for each row execute function private.note_audit_change();
create trigger aa_note_change after update on public.posts for each row execute function private.note_audit_change();
create trigger aa_note_change after update on public.comments for each row execute function private.note_audit_change();
create trigger aa_note_change after update on public.profiles for each row execute function private.note_audit_change();

-- write_audit now stores the noted change with the line it writes, when the line is about the same kind of thing.
create or replace function private.write_audit(area public.audit_area, summary text, detail text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  target text := nullif(current_setting('ifc.audit_target', true), '');
  kind text := split_part(coalesce(target, ''), ':', 1);
  fits boolean;
begin
  fits := target is not null and (kind, area::text) in (('space', 'space'), ('event', 'event'), ('project', 'project'),
    ('project', 'content'), ('post', 'content'), ('comment', 'content'), ('member', 'member'));
  insert into public.audit_log (actor_id, area, summary, detail, target_kind, target_id, before, after)
  values (auth.uid(), area, summary, detail,
    case when fits then kind end, case when fits then split_part(target, ':', 2) end,
    case when fits then nullif(current_setting('ifc.audit_before', true), '')::jsonb end,
    case when fits then nullif(current_setting('ifc.audit_after', true), '')::jsonb end);
  if fits then
    perform set_config('ifc.audit_target', '', true);
    perform set_config('ifc.audit_before', '', true);
    perform set_config('ifc.audit_after', '', true);
  end if;
end $$;

-- For the server's own steps (trash, invites, support): a line with its target and values given directly.
create function private.write_audit_about(area public.audit_area, summary text, kind text, target text,
  before_values jsonb default null, after_values jsonb default null, detail text default null) returns void
language sql security definer set search_path = '' as $$
  insert into public.audit_log (actor_id, area, summary, detail, target_kind, target_id, before, after)
  values (auth.uid(), area, summary, detail, kind, target, before_values, after_values)
$$;

-- 2. The trash ------------------------------------------------------------------------------------------------

alter table public.spaces add column trashed_at timestamptz, add column trashed_by uuid references public.profiles (id) on delete set null;
alter table public.events add column trashed_at timestamptz, add column trashed_by uuid references public.profiles (id) on delete set null;
alter table public.projects add column trashed_at timestamptz, add column trashed_by uuid references public.profiles (id) on delete set null;
alter table public.posts add column trashed_at timestamptz, add column trashed_by uuid references public.profiles (id) on delete set null;
alter table public.comments add column trashed_at timestamptz, add column trashed_by uuid references public.profiles (id) on delete set null;
alter table public.profiles add column trashed_at timestamptz, add column trashed_by uuid references public.profiles (id) on delete set null;

create table public.trash_items (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('space', 'event', 'project', 'post', 'comment', 'member')),
  item_id uuid not null,
  label text not null check (char_length(label) between 1 and 200),
  -- What it was when it went in (for the Trash list and the audit log); private fields are left out.
  snapshot jsonb not null default '{}'::jsonb check (jsonb_typeof(snapshot) = 'object'),
  note text check (char_length(note) <= 500),
  trashed_by uuid references public.profiles (id) on delete set null,
  trashed_at timestamptz not null default now(),
  purge_after timestamptz not null default now() + interval '30 days',
  restored_at timestamptz,
  restored_by uuid references public.profiles (id) on delete set null,
  purged_at timestamptz
);
create unique index trash_items_one_open on public.trash_items (kind, item_id) where restored_at is null and purged_at is null;
create index trash_items_open on public.trash_items (purge_after) where restored_at is null and purged_at is null;
alter table public.trash_items enable row level security;
create policy "the Super Admin sees the trash" on public.trash_items for select using (private.is_super_admin());

create function private.is_trashed_space(space uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select s.trashed_at is not null from public.spaces s where s.id = space), false)
$$;
create function private.is_trashed_profile(who uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select p.trashed_at is not null from public.profiles p where p.id = who), false)
$$;
-- A post that's on show: not trashed, its author not trashed, its Space not trashed.
create function private.post_is_live(post uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.posts p left join public.profiles a on a.id = p.author_id left join public.spaces s on s.id = p.space_id
    where p.id = post and p.trashed_at is null and a.trashed_at is null and s.trashed_at is null)
$$;

-- Trashed rows are hidden from everyone, the Super Admin included (they see them in Admin > Trash). These policies
-- are "restrictive", so they apply on top of every other reading rule. A member in the trash can still read their
-- own profile, so the app can tell them their account is paused.
create policy "trashed Spaces are hidden" on public.spaces as restrictive for select using (trashed_at is null);
create policy "trashed events are hidden" on public.events as restrictive for select
  using (trashed_at is null and (space_id is null or not private.is_trashed_space(space_id)));
create policy "trashed projects are hidden" on public.projects as restrictive for select
  using (trashed_at is null and (space_id is null or not private.is_trashed_space(space_id)));
create policy "trashed posts are hidden" on public.posts as restrictive for select
  using (trashed_at is null and not private.is_trashed_profile(author_id) and (space_id is null or not private.is_trashed_space(space_id)));
create policy "trashed comments are hidden" on public.comments as restrictive for select
  using (trashed_at is null and not private.is_trashed_profile(author_id) and private.post_is_live(post_id));
create policy "trashed members are hidden" on public.profiles as restrictive for select using (trashed_at is null or id = auth.uid());

-- Nothing in the trash can be edited from the app; it has to be restored first.
create policy "trashed Spaces can't be edited" on public.spaces as restrictive for update using (trashed_at is null);
create policy "trashed events can't be edited" on public.events as restrictive for update using (trashed_at is null);
create policy "trashed projects can't be edited" on public.projects as restrictive for update using (trashed_at is null);
create policy "trashed posts can't be edited" on public.posts as restrictive for update using (trashed_at is null);
create policy "trashed comments can't be edited" on public.comments as restrictive for update using (trashed_at is null);
create policy "trashed members can't be edited" on public.profiles as restrictive for update using (trashed_at is null);

-- A trashed Space can't be seen, joined or taken part in (every access rule reads its visibility here).
create or replace function private.space_visibility_of(space uuid) returns public.space_visibility
language sql stable security definer set search_path = '' as $$
  select s.visibility from public.spaces s where s.id = space and s.trashed_at is null
$$;

create or replace function private.can_see_post(post uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.posts p
    where p.id = post and private.post_is_live(p.id) and private.can_read_post(p.visibility, p.space_id)
      and (p.space_id is null or private.space_module_on(p.space_id, 'activity') or private.can_moderate_space(p.space_id))
      and (p.hidden_at is null or private.can_moderate_space(p.space_id))
  )
$$;

-- A member in the trash can't post, comment, react, join, or add anything (like a deleted account).
create or replace function private.refuse_deleted_account() returns trigger
language plpgsql set search_path = '' as $$
begin
  if private.from_app_user() and exists (select 1 from public.profiles p where (p.deleted_at is not null or p.trashed_at is not null)
      and p.id in (auth.uid(), (to_jsonb(new)->>'profile_id')::uuid)) then
    raise exception 'This account was deleted.';
  end if;
  return new;
end $$;

-- Wiping an account (the member's own deletion, and a trashed member removed for good): what used to be the body of
-- request_account_deletion, now shared.
create function private.erase_account(target uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  p public.profiles;
begin
  select * into p from public.profiles x where x.id = target for update;
  if p.id is null or p.deleted_at is not null then return; end if;
  delete from public.posts where author_id = target;
  delete from public.comments where author_id = target;
  delete from public.reactions where profile_id = target;
  delete from public.profile_reels where profile_id = target;
  delete from public.profile_roles where profile_id = target;
  delete from public.space_moderators where profile_id = target;
  delete from public.space_members where profile_id = target;
  delete from public.account_settings where profile_id = target;
  delete from public.member_invites where profile_id = target;
  delete from public.support_conversations where member_id = target;
  update public.lab_applications set answers = '{"removed": "Deleted with the account"}'::jsonb, reviewer_message = null where profile_id = target;
  update public.lab_application_events set note = null where application_id in (select a.id from public.lab_applications a where a.profile_id = target);

  delete from private.handle_holds where profile_id = target;
  insert into private.handle_holds (handle, profile_id, held_until) values (lower(p.handle::text), target, now() + interval '90 days')
    on conflict (handle) do update set profile_id = excluded.profile_id, held_until = excluded.held_until;
  update public.profiles set
    handle = 'deleted-' || left(replace(target::text, '-', ''), 12), display_name = 'Deleted member', pronouns = null, location = '', bio = '',
    avatar = null, banner = null, open_to_collaborate = false, platform_role = 'member', tier = 'community', deleted_at = now(),
    trashed_at = null, trashed_by = null
    where id = target;
  insert into public.account_deletions (profile_id) values (target) on conflict do nothing;

  -- End their sign-in sessions where Supabase Auth's tables are reachable (not in the test stand-in).
  begin
    if to_regclass('auth.sessions') is not null then execute 'delete from auth.sessions where user_id = $1' using target; end if;
    if to_regclass('auth.refresh_tokens') is not null then execute 'delete from auth.refresh_tokens where user_id = $1' using target::text; end if;
  exception when insufficient_privilege or undefined_column or undefined_table then null;
  end;
end $$;

create or replace function public.request_account_deletion(confirm_handle text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  p public.profiles;
begin
  if me is null then raise exception 'Sign in to delete your account.'; end if;
  select * into p from public.profiles x where x.id = me for update;
  if p.id is null then raise exception 'Profile not found.'; end if;
  if p.deleted_at is not null then raise exception 'This account is already deleted.'; end if;
  if p.platform_role = 'super_admin' then raise exception 'The super-admin account can''t be deleted here.'; end if;
  if lower(regexp_replace(btrim(coalesce(confirm_handle, '')), '^@', '')) <> lower(p.handle::text) then
    raise exception 'Type your handle to confirm.';
  end if;
  perform private.erase_account(me);
  perform private.write_audit('member', 'A member deleted their account');
end $$;

-- What a trash entry is called in the list.
create function private.trash_label(kind text, item uuid) returns text
language sql stable security definer set search_path = '' as $$
  select left(coalesce(case kind
    when 'space' then (select 'Space: ' || s.name from public.spaces s where s.id = item)
    when 'event' then (select 'Event: ' || e.title from public.events e where e.id = item)
    when 'project' then (select initcap(p.kind::text) || ': ' || p.title from public.projects p where p.id = item)
    when 'post' then (select 'Post by ' || a.display_name || ': ' || coalesce(nullif(left(regexp_replace(p.body, '<[^>]*>', ' ', 'g'), 80), ''), '(no text)')
      from public.posts p join public.profiles a on a.id = p.author_id where p.id = item)
    when 'comment' then (select 'Comment by ' || a.display_name || ': ' || left(regexp_replace(c.body, '<[^>]*>', ' ', 'g'), 80)
      from public.comments c join public.profiles a on a.id = c.author_id where c.id = item)
    when 'member' then (select 'Member: ' || p.display_name || ' (@' || p.handle || ')' from public.profiles p where p.id = item)
  end, 'Item'), 200)
$$;

-- What it was, for the list and the log. A member's snapshot is their public card, never their email or settings.
create function private.trash_snapshot(kind text, item uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(case kind
    when 'space' then (select to_jsonb(s) - 'trashed_at' - 'trashed_by' from public.spaces s where s.id = item)
    when 'event' then (select to_jsonb(e) - 'trashed_at' - 'trashed_by' from public.events e where e.id = item)
    when 'project' then (select to_jsonb(p) - 'trashed_at' - 'trashed_by' from public.projects p where p.id = item)
    when 'post' then (select jsonb_build_object('id', p.id, 'author_id', p.author_id, 'space_id', p.space_id, 'body', p.body, 'created_at', p.created_at)
      from public.posts p where p.id = item)
    when 'comment' then (select jsonb_build_object('id', c.id, 'author_id', c.author_id, 'post_id', c.post_id, 'body', c.body, 'created_at', c.created_at)
      from public.comments c where c.id = item)
    when 'member' then (select jsonb_build_object('id', p.id, 'handle', p.handle, 'display_name', p.display_name, 'platform_role', p.platform_role,
      'tier', p.tier, 'location', p.location, 'created_at', p.created_at) from public.profiles p where p.id = item)
  end, '{}'::jsonb)
$$;

-- Move one thing to the trash. Super Admin only. Returns the trash entry's id.
create function public.trash_item(kind text, item uuid, note text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  entry uuid;
  label text;
  snap jsonb;
  found boolean;
begin
  if not private.is_super_admin() then raise exception 'Only the Super Admin can move things to the trash.'; end if;
  if kind not in ('space', 'event', 'project', 'post', 'comment', 'member') then raise exception 'That can''t go in the trash.'; end if;
  case kind
    when 'space' then
      select true into found from public.spaces s where s.id = item and s.trashed_at is null;
      if found and exists (select 1 from public.spaces s where s.id = item and s.kind in ('lab', 'lounge')) then
        raise exception 'Indie Film Lab and The Lounge can''t be moved to the trash.';
      end if;
    when 'event' then select true into found from public.events e where e.id = item and e.trashed_at is null;
    when 'project' then select true into found from public.projects p where p.id = item and p.trashed_at is null;
    when 'post' then select true into found from public.posts p where p.id = item and p.trashed_at is null;
    when 'comment' then select true into found from public.comments c where c.id = item and c.trashed_at is null;
    when 'member' then
      select true into found from public.profiles p where p.id = item and p.trashed_at is null and p.deleted_at is null;
      if found and item = me then raise exception 'You can''t move your own account to the trash.'; end if;
      if found and exists (select 1 from public.profiles p where p.id = item and p.platform_role = 'super_admin') then
        raise exception 'A super-admin account can''t be moved to the trash.';
      end if;
  end case;
  if not coalesce(found, false) then raise exception 'Not found, or already in the trash.'; end if;

  label := private.trash_label(kind, item);
  snap := private.trash_snapshot(kind, item);
  case kind
    when 'space' then update public.spaces set trashed_at = now(), trashed_by = me where id = item;
    when 'event' then update public.events set trashed_at = now(), trashed_by = me where id = item;
    when 'project' then update public.projects set trashed_at = now(), trashed_by = me where id = item;
    when 'post' then update public.posts set trashed_at = now(), trashed_by = me where id = item;
    when 'comment' then update public.comments set trashed_at = now(), trashed_by = me where id = item;
    when 'member' then
      update public.profiles set trashed_at = now(), trashed_by = me where id = item;
      -- Their sign-in sessions end while they're in the trash.
      begin
        if to_regclass('auth.sessions') is not null then execute 'delete from auth.sessions where user_id = $1' using item; end if;
        if to_regclass('auth.refresh_tokens') is not null then execute 'delete from auth.refresh_tokens where user_id = $1' using item::text; end if;
      exception when insufficient_privilege or undefined_column or undefined_table then null;
      end;
  end case;
  insert into public.trash_items (kind, item_id, label, snapshot, note, trashed_by)
    values (kind, item, label, snap, nullif(btrim(coalesce(note, '')), ''), me) returning id into entry;
  perform private.write_audit_about('trash', 'Moved to the trash: ' || label, kind, item::text, snap, null, nullif(btrim(coalesce(note, '')), ''));
  return entry;
end $$;

-- Put it back, within the 30 days. Super Admin only.
create function public.restore_item(entry uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  t public.trash_items;
begin
  if not private.is_super_admin() then raise exception 'Only the Super Admin can restore from the trash.'; end if;
  select * into t from public.trash_items x where x.id = entry for update;
  if t.id is null or t.restored_at is not null or t.purged_at is not null then raise exception 'That isn''t in the trash any more.'; end if;
  case t.kind
    when 'space' then update public.spaces set trashed_at = null, trashed_by = null where id = t.item_id;
    when 'event' then update public.events set trashed_at = null, trashed_by = null where id = t.item_id;
    when 'project' then update public.projects set trashed_at = null, trashed_by = null where id = t.item_id;
    when 'post' then update public.posts set trashed_at = null, trashed_by = null where id = t.item_id;
    when 'comment' then update public.comments set trashed_at = null, trashed_by = null where id = t.item_id;
    when 'member' then update public.profiles set trashed_at = null, trashed_by = null where id = t.item_id;
  end case;
  update public.trash_items set restored_at = now(), restored_by = auth.uid() where id = entry;
  perform private.write_audit_about('trash', 'Restored from the trash: ' || t.label, t.kind, t.item_id::text, null, t.snapshot);
end $$;

-- Remove for good: what the daily upkeep does after 30 days, and what "Delete for good" does sooner.
create function private.purge_trash_entry(entry uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  t public.trash_items;
begin
  select * into t from public.trash_items x where x.id = entry for update;
  if t.id is null or t.restored_at is not null or t.purged_at is not null then return; end if;
  case t.kind
    when 'space' then
      -- Its events and projects were hidden with it, so they go with it.
      delete from public.events where space_id = t.item_id;
      delete from public.projects where space_id = t.item_id;
      delete from public.spaces where id = t.item_id and kind = 'group';
    when 'event' then delete from public.events where id = t.item_id;
    when 'project' then delete from public.projects where id = t.item_id;
    when 'post' then delete from public.posts where id = t.item_id;
    when 'comment' then delete from public.comments where id = t.item_id;
    when 'member' then perform private.erase_account(t.item_id);
  end case;
  update public.trash_items set purged_at = now(), snapshot = jsonb_build_object('removed', true) where id = entry;
end $$;

create function public.purge_item(entry uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  t public.trash_items;
begin
  if not private.is_super_admin() then raise exception 'Only the Super Admin can delete things for good.'; end if;
  select * into t from public.trash_items x where x.id = entry;
  if t.id is null or t.restored_at is not null or t.purged_at is not null then raise exception 'That isn''t in the trash any more.'; end if;
  perform private.purge_trash_entry(entry);
  perform private.write_audit_about('trash', 'Deleted for good: ' || t.label, t.kind, t.item_id::text);
end $$;

-- 3. Adding members by email invite ---------------------------------------------------------------------------

create table public.member_invites (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  invited_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  -- Only a hash of the link's code is kept; the code itself is made when the email is sent and is never stored.
  token_hash text unique,
  token_issued_at timestamptz,
  expires_at timestamptz,
  send_count int not null default 0 check (send_count >= 0),
  accepted_at timestamptz,
  cancelled_at timestamptz
);
alter table public.member_invites enable row level security;
create policy "the Super Admin sees invites" on public.member_invites for select using (private.is_super_admin());

-- The checks the Super Admin's form runs before any sign-in account is made. Returns the handle to use.
create function private.new_member_problems(display_name text, handle text, role_ids text[], tier public.tier_id, space_ids uuid[]) returns text[]
language plpgsql stable security definer set search_path = '' as $$
declare
  problems text[] := '{}';
  h text := lower(regexp_replace(btrim(coalesce(handle, '')), '^@', ''));
begin
  if char_length(btrim(coalesce(display_name, ''))) not between 1 and 80 then problems := array_append(problems, 'Add their name (up to 80 characters).'); end if;
  if h <> '' then
    if h !~ '^[a-z0-9][a-z0-9_-]{2,29}$' then problems := array_append(problems, 'A handle is 3 to 30 letters, numbers, dashes or underscores.');
    elsif private.handle_taken(h, null) or private.is_reserved_handle(h) then problems := array_append(problems, 'That handle is taken.');
    end if;
  end if;
  if coalesce(array_length(role_ids, 1), 0) not between 1 and 3 then problems := array_append(problems, 'Choose a primary role, and up to two more.');
  elsif exists (select 1 from unnest(role_ids) r where not exists (select 1 from public.roles x where x.id = r and x.active)) then
    problems := array_append(problems, 'One of those roles isn''t on offer.');
  elsif (select count(distinct r) from unnest(role_ids) r) <> array_length(role_ids, 1) then problems := array_append(problems, 'Each role can be chosen once.');
  end if;
  if exists (select 1 from unnest(coalesce(space_ids, '{}')) s join public.spaces x on x.id = s where x.kind = 'lab') then
    problems := array_append(problems, 'Indie Film Lab can''t be chosen here. Lab access only comes from an approved application.');
  elsif exists (select 1 from unnest(coalesce(space_ids, '{}')) s where not exists (select 1 from public.spaces x where x.id = s and x.trashed_at is null)) then
    problems := array_append(problems, 'One of those Spaces doesn''t exist.');
  end if;
  return problems;
end $$;

create function public.check_new_member(display_name text, handle text, role_ids text[], tier public.tier_id, space_ids uuid[]) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  problems text[];
begin
  if not private.is_super_admin() then raise exception 'Only the Super Admin adds members.'; end if;
  problems := private.new_member_problems(display_name, handle, role_ids, tier, space_ids);
  return jsonb_build_object('ok', coalesce(array_length(problems, 1), 0) = 0, 'problems', to_jsonb(problems));
end $$;

-- The server's step after it has made the sign-in account (the trigger has already made a bare profile): fill the
-- profile in, add roles, tier and Spaces, and queue the invite email. Service role only (the invite-member function).
create function public.prepare_invited_member(member uuid, invited_by uuid, display_name text, handle text, location text,
  role_ids text[], tier public.tier_id, space_ids uuid[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  problems text[];
  p public.profiles;
  h text := lower(regexp_replace(btrim(coalesce(handle, '')), '^@', ''));
  s uuid;
begin
  if not exists (select 1 from public.profiles x where x.id = invited_by and x.platform_role = 'super_admin' and x.deleted_at is null) then
    raise exception 'Only the Super Admin adds members.';
  end if;
  select * into p from public.profiles x where x.id = member for update;
  if p.id is null then raise exception 'The new sign-in account has no profile yet.'; end if;
  if exists (select 1 from public.member_invites i where i.profile_id = member) then raise exception 'This member was already invited.'; end if;
  if h = lower(p.handle::text) then h := ''; end if;
  problems := private.new_member_problems(display_name, h, role_ids, tier, space_ids);
  if coalesce(array_length(problems, 1), 0) > 0 then raise exception '%', array_to_string(problems, ' '); end if;

  update public.profiles x set display_name = btrim(prepare_invited_member.display_name),
    location = left(btrim(coalesce(prepare_invited_member.location, '')), 120),
    handle = case when h <> '' then h::extensions.citext else x.handle end
    where x.id = member;
  perform private.replace_roles(member, (select jsonb_agg(jsonb_build_object('roleId', r, 'rank', n)) from unnest(role_ids) with ordinality u(r, n)));
  if tier <> 'community' then
    insert into public.tier_grants (profile_id, tier, granted_by) values (member, tier, invited_by)
      on conflict (profile_id) do update set tier = excluded.tier, ends_at = null, granted_by = excluded.granted_by, granted_at = now();
    perform private.sync_tier(member);
  end if;
  foreach s in array coalesce(space_ids, '{}') loop
    insert into public.space_members (space_id, profile_id) select s, member
      where exists (select 1 from public.spaces x where x.id = s and x.kind = 'group') on conflict do nothing;
  end loop;
  insert into public.member_invites (profile_id, invited_by, expires_at) values (member, invited_by, now() + interval '7 days');
  perform private.queue_email('member_invite', member, null,
    jsonb_build_object('inviterName', (select x.display_name from public.profiles x where x.id = invited_by)));
  insert into public.audit_log (actor_id, area, summary, target_kind, target_id, after)
    values (invited_by, 'member', 'Added ' || btrim(display_name) || ' and sent an email invite', 'member', member::text,
      jsonb_build_object('handle', (select x.handle from public.profiles x where x.id = member), 'tier', tier, 'roles', to_jsonb(role_ids)));
  return jsonb_build_object('id', member, 'handle', (select x.handle from public.profiles x where x.id = member));
end $$;

-- Makes the link's code when the email is sent (the send-emails function, service role). A new code replaces the
-- old one, and the link works for 7 days from now.
create function public.issue_member_invite_token(member uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  code text := translate(rtrim(encode(decode(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'hex'), 'base64'), '='), '+/', '-_');
begin
  update public.member_invites set token_hash = encode(sha256(convert_to(code, 'UTF8')), 'hex'), token_issued_at = now(),
    expires_at = now() + interval '7 days', send_count = send_count + 1
    where profile_id = member and accepted_at is null and cancelled_at is null;
  if not found then return null; end if;
  return code;
end $$;

-- The invitee opens the link (the accept-invite function, service role): the code is checked and used up, and the
-- function signs them in so they can choose a password or connect Google or Facebook.
create function public.redeem_member_invite(code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  i public.member_invites;
begin
  select * into i from public.member_invites x where x.token_hash = encode(sha256(convert_to(coalesce(code, ''), 'UTF8')), 'hex') for update;
  if i.profile_id is null then raise exception 'This invite link isn''t valid. Ask for a new one.'; end if;
  if i.cancelled_at is not null then raise exception 'This invite was cancelled.'; end if;
  if i.accepted_at is not null then raise exception 'This invite was already used. Sign in instead.'; end if;
  if i.expires_at < now() then raise exception 'This invite link has expired. Ask for a new one.'; end if;
  if private.is_trashed_profile(i.profile_id) then raise exception 'This invite was cancelled.'; end if;
  update public.member_invites set accepted_at = now(), token_hash = null where profile_id = i.profile_id;
  insert into public.audit_log (actor_id, area, summary, target_kind, target_id)
    values (i.profile_id, 'member', 'Accepted the email invite', 'member', i.profile_id::text);
  return i.profile_id;
end $$;

create function public.resend_member_invite(member uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_super_admin() then raise exception 'Only the Super Admin sends invites.'; end if;
  if not exists (select 1 from public.member_invites i where i.profile_id = member and i.accepted_at is null) then
    raise exception 'There''s no invite waiting for this member.';
  end if;
  if private.is_trashed_profile(member) then raise exception 'Restore the member from the trash first.'; end if;
  update public.member_invites set cancelled_at = null, token_hash = null where profile_id = member;
  update public.email_outbox set status = 'cancelled', last_error = 'Replaced by a new invite' where profile_id = member and template = 'member_invite' and status = 'queued';
  perform private.queue_email('member_invite', member, null, jsonb_build_object('inviterName', (select x.display_name from public.profiles x where x.id = auth.uid()), 'again', true));
  perform private.write_audit_about('member', 'Sent the email invite again to ' || (select x.display_name from public.profiles x where x.id = member), 'member', member::text);
end $$;

-- Cancelling stops the link at once and moves the unused profile to the trash (restorable for 30 days).
create function public.cancel_member_invite(member uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_super_admin() then raise exception 'Only the Super Admin cancels invites.'; end if;
  if not exists (select 1 from public.member_invites i where i.profile_id = member and i.accepted_at is null and i.cancelled_at is null) then
    raise exception 'There''s no invite waiting for this member.';
  end if;
  update public.member_invites set cancelled_at = now(), token_hash = null where profile_id = member;
  update public.email_outbox set status = 'cancelled', last_error = 'Invite cancelled' where profile_id = member and template = 'member_invite' and status = 'queued';
  perform private.write_audit_about('member', 'Cancelled the email invite to ' || (select x.display_name from public.profiles x where x.id = member), 'member', member::text);
  perform public.trash_item('member', member, 'Invite cancelled before it was used');
end $$;

-- 4. Data retention -------------------------------------------------------------------------------------------

create table public.retention_settings (
  id boolean primary key default true check (id),
  notifications_read_days int not null default 90 check (notifications_read_days between 7 and 3650),
  notifications_unread_days int not null default 365 check (notifications_unread_days between 30 and 3650),
  emails_days int not null default 90 check (emails_days between 7 and 3650),
  support_days int not null default 365 check (support_days between 30 and 3650),
  bug_reports_days int not null default 365 check (bug_reports_days between 30 and 3650),
  client_errors_days int not null default 30 check (client_errors_days between 7 and 365),
  stripe_events_days int not null default 400 check (stripe_events_days between 90 and 3650),
  -- Empty keeps the audit log for good.
  audit_days int check (audit_days is null or audit_days between 365 and 3650),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
insert into public.retention_settings default values;
alter table public.retention_settings enable row level security;
create policy "the Super Admin sees retention settings" on public.retention_settings for select using (private.is_super_admin());

create table public.retention_runs (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  by_hand boolean not null default false,
  removed jsonb not null default '{}'::jsonb
);
alter table public.retention_runs enable row level security;
create policy "the Super Admin sees upkeep runs" on public.retention_runs for select using (private.is_super_admin());

create function public.save_retention_settings(settings jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  before_row jsonb;
begin
  if not private.is_super_admin() then raise exception 'Only the Super Admin changes how long things are kept.'; end if;
  select to_jsonb(r) into before_row from public.retention_settings r;
  update public.retention_settings set
    notifications_read_days = coalesce((settings->>'notificationsReadDays')::int, notifications_read_days),
    notifications_unread_days = coalesce((settings->>'notificationsUnreadDays')::int, notifications_unread_days),
    emails_days = coalesce((settings->>'emailsDays')::int, emails_days),
    support_days = coalesce((settings->>'supportDays')::int, support_days),
    bug_reports_days = coalesce((settings->>'bugReportsDays')::int, bug_reports_days),
    client_errors_days = coalesce((settings->>'clientErrorsDays')::int, client_errors_days),
    stripe_events_days = coalesce((settings->>'stripeEventsDays')::int, stripe_events_days),
    audit_days = case when settings ? 'auditDays' then (settings->>'auditDays')::int else audit_days end,
    updated_at = now(), updated_by = auth.uid();
  perform private.write_audit_about('operations', 'Changed how long data is kept', null, null,
    before_row - 'updated_at' - 'updated_by' - 'id', (select to_jsonb(r) - 'updated_at' - 'updated_by' - 'id' from public.retention_settings r));
exception when check_violation then raise exception 'One of those numbers is outside what''s allowed.';
end $$;

-- 5. Site health ----------------------------------------------------------------------------------------------

create table public.client_errors (
  id bigint generated always as identity primary key,
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  times int not null default 1 check (times >= 1),
  profile_id uuid references public.profiles (id) on delete set null,
  message text not null check (char_length(message) between 1 and 500),
  stack text check (char_length(stack) <= 4000),
  page text check (char_length(page) <= 300),
  browser text check (char_length(browser) <= 300),
  app_version text check (char_length(app_version) <= 60)
);
create index client_errors_recent on public.client_errors (last_at desc);
alter table public.client_errors enable row level security;
create policy "the Super Admin sees error reports" on public.client_errors for select using (private.is_super_admin());

-- Anyone's browser can report an error (signed in or not). Repeats of the same error on the same page within an hour
-- count up instead of adding rows, and the site takes at most 500 new reports an hour, so this can't be flooded.
create function public.report_client_error(message text, stack text default null, page text default null, browser text default null,
  app_version text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  m text := left(btrim(coalesce(message, '')), 500);
  pg text := left(regexp_replace(coalesce(page, ''), '[?#].*$', ''), 300);
begin
  if m = '' then return; end if;
  update public.client_errors set times = times + 1, last_at = now()
    where id = (select e.id from public.client_errors e where e.message = m and coalesce(e.page, '') = pg and e.last_at > now() - interval '1 hour'
      order by e.last_at desc limit 1);
  if found then return; end if;
  if (select count(*) from public.client_errors e where e.first_at > now() - interval '1 hour') >= 500 then return; end if;
  insert into public.client_errors (profile_id, message, stack, page, browser, app_version)
    values (auth.uid(), m, left(stack, 4000), nullif(pg, ''), left(browser, 300), left(app_version, 60));
end $$;

create table public.backup_runs (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  ok boolean not null,
  note text check (char_length(note) <= 300)
);
alter table public.backup_runs enable row level security;
create policy "the Super Admin sees backups" on public.backup_runs for select using (private.is_super_admin());

-- 6. Support and bug reports ----------------------------------------------------------------------------------

create table public.support_settings (
  id boolean primary key default true check (id),
  -- Joey's help text: what the helper answers from. Plain text.
  help_text text not null default '' check (char_length(help_text) <= 20000),
  helper_name text not null default 'Support helper' check (char_length(helper_name) between 1 and 40),
  helper_on boolean not null default false,
  model text not null default 'claude-haiku-5-5' check (model ~ '^claude-[a-z0-9.-]{3,60}$'),
  daily_reply_cap int not null default 200 check (daily_reply_cap between 0 and 10000),
  monthly_reply_cap int not null default 3000 check (monthly_reply_cap between 0 and 100000),
  member_daily_cap int not null default 30 check (member_daily_cap between 1 and 500),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
insert into public.support_settings default values;
alter table public.support_settings enable row level security;
create policy "the support team reads support settings" on public.support_settings for select using (private.can_moderate());

-- The help text and the helper's name, for the Help page (anyone, signed in or not).
create function public.help_page() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('helpText', s.help_text, 'helperName', s.helper_name, 'helperOn', s.helper_on) from public.support_settings s
$$;

create table public.support_conversations (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.profiles (id) on delete cascade,
  subject text not null default '' check (char_length(subject) <= 120),
  status text not null default 'open' check (status in ('open', 'closed')),
  -- The helper stops answering once staff write, or when the member asks for a person, until staff hand it back.
  helper_paused boolean not null default false,
  wants_person boolean not null default false,
  created_at timestamptz not null default now(),
  last_message_at timestamptz not null default now(),
  closed_at timestamptz
);
create index support_conversations_member on public.support_conversations (member_id, last_message_at desc);
create index support_conversations_inbox on public.support_conversations (status, last_message_at desc);

create table public.support_messages (
  id bigint generated always as identity primary key,
  conversation_id uuid not null references public.support_conversations (id) on delete cascade,
  author_kind text not null check (author_kind in ('member', 'helper', 'staff')),
  author_id uuid references public.profiles (id) on delete set null,
  body text not null check (char_length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index support_messages_conversation on public.support_messages (conversation_id, id);

create table public.bug_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid references public.profiles (id) on delete set null,
  conversation_id uuid references public.support_conversations (id) on delete set null,
  what_happened text not null check (char_length(what_happened) between 1 and 2000),
  where_seen text not null default '' check (char_length(where_seen) <= 300),
  device text not null default '' check (char_length(device) <= 300),
  steps text not null default '' check (char_length(steps) <= 2000),
  screenshot text check (screenshot ~ '^bug/[0-9a-f-]{36}/[0-9a-f-]{36}\.(webp|png|jpg)$'),
  filed_by_helper boolean not null default false,
  status text not null default 'new' check (status in ('new', 'looking', 'fixed', 'closed')),
  staff_note text not null default '' check (char_length(staff_note) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index bug_reports_open on public.bug_reports (status, created_at desc);

create table public.ai_usage (
  day date not null default current_date,
  feature text not null check (feature in ('support')),
  calls int not null default 0,
  input_tokens bigint not null default 0,
  output_tokens bigint not null default 0,
  primary key (day, feature)
);

alter table public.support_conversations enable row level security;
alter table public.support_messages enable row level security;
alter table public.bug_reports enable row level security;
alter table public.ai_usage enable row level security;
-- The member sees their own conversations; the support team (community moderators and the Super Admin) sees all.
-- Space moderators don't. Writing goes through the functions below.
create policy "your own support chats, or all for the support team" on public.support_conversations for select
  using (member_id = auth.uid() or private.can_moderate());
create policy "messages in support chats you can see" on public.support_messages for select
  using (exists (select 1 from public.support_conversations c where c.id = conversation_id and (c.member_id = auth.uid() or private.can_moderate())));
create policy "your own bug reports, or all for the support team" on public.bug_reports for select
  using (reporter_id = auth.uid() or private.can_moderate());
create policy "the Super Admin sees AI use" on public.ai_usage for select using (private.is_super_admin());

-- Who gets the support team's emails: community moderators and the Super Admin.
create function private.queue_support_team_email(template text, data jsonb) returns void
language sql security definer set search_path = '' as $$
  select private.queue_email(template, p.id, null, data) from public.profiles p
  where p.platform_role in ('moderator', 'super_admin') and p.deleted_at is null and p.trashed_at is null and not p.is_ai
$$;

create function private.support_text(body text) returns text
language sql immutable set search_path = '' as $$
  select left(btrim(regexp_replace(coalesce(body, ''), '[\u0000-\u0008\u000B\u000C\u000E-\u001F]', '', 'g')), 4000)
$$;

create function public.start_support_conversation(first_message text, subject text default '') returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  body text := private.support_text(first_message);
  convo uuid;
begin
  if me is null then raise exception 'Sign in to chat with support.'; end if;
  if private.is_trashed_profile(me) or exists (select 1 from public.profiles p where p.id = me and p.deleted_at is not null) then
    raise exception 'This account was deleted.';
  end if;
  if body = '' then raise exception 'Write a message first.'; end if;
  if (select count(*) from public.support_conversations c where c.member_id = me and c.created_at > now() - interval '1 day') >= 10 then
    raise exception 'You''ve started a lot of chats today. Carry on in one of them.';
  end if;
  insert into public.support_conversations (member_id, subject) values (me, left(btrim(coalesce(nullif(subject, ''), body)), 120)) returning id into convo;
  insert into public.support_messages (conversation_id, author_kind, author_id, body) values (convo, 'member', me, body);
  return convo;
end $$;

-- A member writes in their chat, or staff reply in any. Returns whether the helper may answer now.
create function public.send_support_message(conversation uuid, body text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  c public.support_conversations;
  text_in text := private.support_text(body);
  staff boolean := private.can_moderate();
begin
  if me is null then raise exception 'Sign in to chat with support.'; end if;
  select * into c from public.support_conversations x where x.id = conversation for update;
  if c.id is null or not (c.member_id = me or staff) then raise exception 'Chat not found.'; end if;
  if text_in = '' then raise exception 'Write a message first.'; end if;
  if c.member_id = me then
    if private.is_trashed_profile(me) then raise exception 'This account was deleted.'; end if;
    if (select count(*) from public.support_messages m join public.support_conversations x on x.id = m.conversation_id
        where x.member_id = me and m.author_kind = 'member' and m.created_at > now() - interval '1 hour') >= 60 then
      raise exception 'That''s a lot of messages in an hour. Please wait a little.';
    end if;
    insert into public.support_messages (conversation_id, author_kind, author_id, body) values (conversation, 'member', me, text_in);
    update public.support_conversations set status = 'open', closed_at = null, last_message_at = now() where id = conversation;
    return jsonb_build_object('helperMayReply', not c.helper_paused);
  end if;
  insert into public.support_messages (conversation_id, author_kind, author_id, body) values (conversation, 'staff', me, text_in);
  update public.support_conversations set helper_paused = true, status = 'open', closed_at = null, last_message_at = now() where id = conversation;
  return jsonb_build_object('helperMayReply', false);
end $$;

create function public.ask_for_person(conversation uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  c public.support_conversations;
begin
  select * into c from public.support_conversations x where x.id = conversation for update;
  if c.id is null or c.member_id is distinct from auth.uid() then raise exception 'Chat not found.'; end if;
  if c.wants_person then return; end if;
  update public.support_conversations set wants_person = true, helper_paused = true, status = 'open', closed_at = null, last_message_at = now()
    where id = conversation;
  insert into public.support_messages (conversation_id, author_kind, body)
    values (conversation, 'helper', 'I''ve asked a person from the team to reply here. You''ll see their answer in this chat.');
  perform private.queue_support_team_email('support_person', jsonb_build_object('memberName', (select p.display_name from public.profiles p where p.id = c.member_id),
    'subject', c.subject));
end $$;

create function public.hand_back_to_helper(conversation uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.can_moderate() then raise exception 'Only the support team can do that.'; end if;
  update public.support_conversations set helper_paused = false, wants_person = false where id = conversation;
  if not found then raise exception 'Chat not found.'; end if;
end $$;

create function public.close_support_conversation(conversation uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.support_conversations set status = 'closed', closed_at = now()
    where id = conversation and (member_id = auth.uid() or private.can_moderate());
  if not found then raise exception 'Chat not found.'; end if;
end $$;

-- What the helper needs to answer, and whether it may (service role only: the support-helper function). Never the
-- member's email, payments, Lab application or anything beyond this chat.
create function public.support_helper_context(conversation uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  c public.support_conversations;
  s public.support_settings;
  reason text;
begin
  select * into c from public.support_conversations x where x.id = conversation;
  select * into s from public.support_settings;
  if c.id is null then return jsonb_build_object('allowed', false, 'reason', 'missing'); end if;
  reason := case
    when not s.helper_on then 'off'
    when c.helper_paused then 'paused'
    when c.status <> 'open' then 'closed'
    when coalesce((select u.calls from public.ai_usage u where u.day = current_date and u.feature = 'support'), 0) >= s.daily_reply_cap then 'daily_cap'
    when coalesce((select sum(u.calls) from public.ai_usage u where u.feature = 'support' and u.day >= date_trunc('month', current_date)), 0) >= s.monthly_reply_cap then 'monthly_cap'
    when (select count(*) from public.support_messages m join public.support_conversations x on x.id = m.conversation_id
      where x.member_id = c.member_id and m.author_kind = 'helper' and m.created_at > now() - interval '1 day') >= s.member_daily_cap then 'member_cap'
    when (select m.author_kind from public.support_messages m where m.conversation_id = c.id order by m.id desc limit 1) <> 'member' then 'nothing_new'
  end;
  return jsonb_build_object(
    'allowed', reason is null, 'reason', reason,
    'memberId', c.member_id,
    'firstName', (select coalesce(nullif(split_part(btrim(p.display_name), ' ', 1), ''), 'there') from public.profiles p where p.id = c.member_id),
    'helperName', s.helper_name, 'helpText', s.help_text, 'model', s.model,
    'messages', coalesce((select jsonb_agg(jsonb_build_object('kind', m.author_kind, 'body', m.body) order by m.id) from (
      select * from public.support_messages m where m.conversation_id = c.id order by m.id desc limit 30) m), '[]'::jsonb));
end $$;

-- The helper's answer (service role only), with the tokens it used.
create function public.add_helper_message(conversation uuid, body text, input_tokens int default 0, output_tokens int default 0) returns void
language plpgsql security definer set search_path = '' as $$
declare
  text_in text := private.support_text(body);
begin
  if text_in = '' then return; end if;
  if not exists (select 1 from public.support_conversations c where c.id = conversation) then raise exception 'Chat not found.'; end if;
  insert into public.support_messages (conversation_id, author_kind, body) values (conversation, 'helper', text_in);
  update public.support_conversations set last_message_at = now() where id = conversation;
  insert into public.ai_usage (day, feature, calls, input_tokens, output_tokens) values (current_date, 'support', 1, greatest(input_tokens, 0), greatest(output_tokens, 0))
    on conflict (day, feature) do update set calls = public.ai_usage.calls + 1, input_tokens = public.ai_usage.input_tokens + excluded.input_tokens,
      output_tokens = public.ai_usage.output_tokens + excluded.output_tokens;
end $$;

-- When the helper can't answer (it's off, at a cap, or not connected): one note that a person will reply, never a
-- string of them. Service role only.
create function public.helper_unavailable(conversation uuid, note text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  c public.support_conversations;
begin
  select * into c from public.support_conversations x where x.id = conversation for update;
  if c.id is null or c.wants_person then return; end if;
  update public.support_conversations set wants_person = true, helper_paused = true, last_message_at = now() where id = conversation;
  insert into public.support_messages (conversation_id, author_kind, body) values (conversation, 'helper', private.support_text(note));
  perform private.queue_support_team_email('support_person', jsonb_build_object('memberName', (select p.display_name from public.profiles p where p.id = c.member_id),
    'subject', c.subject));
end $$;

-- File a bug report: from the form on the Help page (the member), or by the helper in a chat (service role, for the
-- chat's member). Emails the support team.
create function public.file_bug_report(what_happened text, where_seen text default '', device text default '', steps text default '',
  conversation uuid default null, screenshot text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  reporter uuid;
  by_helper boolean := auth.uid() is null;
  id_out uuid;
begin
  if by_helper then
    select c.member_id into reporter from public.support_conversations c where c.id = conversation;
    if reporter is null then raise exception 'Chat not found.'; end if;
  else
    if me is null then raise exception 'Sign in to report a bug.'; end if;
    if private.is_trashed_profile(me) then raise exception 'This account was deleted.'; end if;
    if conversation is not null and not exists (select 1 from public.support_conversations c where c.id = conversation and c.member_id = me) then
      raise exception 'Chat not found.';
    end if;
    if (select count(*) from public.bug_reports b where b.reporter_id = me and b.created_at > now() - interval '1 day') >= 10 then
      raise exception 'You''ve sent a lot of bug reports today. Thank you! Please add to one of them in a support chat.';
    end if;
    reporter := me;
    if screenshot is not null and split_part(screenshot, '/', 2) <> me::text then raise exception 'That screenshot isn''t yours.'; end if;
  end if;
  if char_length(btrim(coalesce(what_happened, ''))) = 0 then raise exception 'Say what happened.'; end if;
  insert into public.bug_reports (reporter_id, conversation_id, what_happened, where_seen, device, steps, screenshot, filed_by_helper)
    values (reporter, conversation, left(btrim(what_happened), 2000), left(btrim(coalesce(where_seen, '')), 300), left(btrim(coalesce(device, '')), 300),
      left(btrim(coalesce(steps, '')), 2000), screenshot, by_helper)
    returning id into id_out;
  perform private.queue_support_team_email('bug_report', jsonb_build_object('reporterName', (select p.display_name from public.profiles p where p.id = reporter),
    'what', left(btrim(what_happened), 300), 'whereSeen', left(btrim(coalesce(where_seen, '')), 300)));
  return id_out;
end $$;

create function public.set_bug_report_status(report uuid, status text, note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  b public.bug_reports;
begin
  if not private.can_moderate() then raise exception 'Only the support team can do that.'; end if;
  if status not in ('new', 'looking', 'fixed', 'closed') then raise exception 'Choose new, looking, fixed or closed.'; end if;
  select * into b from public.bug_reports x where x.id = report for update;
  if b.id is null then raise exception 'Bug report not found.'; end if;
  update public.bug_reports set status = set_bug_report_status.status, staff_note = coalesce(left(note, 2000), staff_note), updated_at = now() where id = report;
  perform private.write_audit_about('support', 'Bug report marked ' || status, 'bug_report', report::text,
    jsonb_build_object('status', b.status), jsonb_build_object('status', status));
end $$;

create function public.save_support_settings(settings jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  before_row jsonb;
begin
  if not private.is_super_admin() then raise exception 'Only the Super Admin changes support settings.'; end if;
  select to_jsonb(s) - 'help_text' - 'updated_at' - 'updated_by' - 'id' into before_row from public.support_settings s;
  update public.support_settings set
    help_text = coalesce(settings->>'helpText', help_text),
    helper_name = coalesce(nullif(btrim(settings->>'helperName'), ''), helper_name),
    helper_on = coalesce((settings->>'helperOn')::boolean, helper_on),
    model = coalesce(nullif(btrim(settings->>'model'), ''), model),
    daily_reply_cap = coalesce((settings->>'dailyReplyCap')::int, daily_reply_cap),
    monthly_reply_cap = coalesce((settings->>'monthlyReplyCap')::int, monthly_reply_cap),
    member_daily_cap = coalesce((settings->>'memberDailyCap')::int, member_daily_cap),
    updated_at = now(), updated_by = auth.uid();
  perform private.write_audit_about('support', case when settings ? 'helpText' and (select count(*) from jsonb_object_keys(settings)) = 1
      then 'Edited the help text' else 'Changed the support settings' end, 'support', null,
    before_row, (select to_jsonb(s) - 'help_text' - 'updated_at' - 'updated_by' - 'id' from public.support_settings s));
exception when check_violation then raise exception 'One of those settings is outside what''s allowed.';
end $$;

-- 7. The daily upkeep and Admin > Health ------------------------------------------------------------------------

create function private.run_retention(by_hand boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r public.retention_settings;
  out jsonb := '{}'::jsonb;
  n int;
  e record;
begin
  select * into r from public.retention_settings;
  n := 0;
  for e in select t.id from public.trash_items t where t.restored_at is null and t.purged_at is null and t.purge_after <= now() loop
    perform private.purge_trash_entry(e.id);
    n := n + 1;
  end loop;
  out := out || jsonb_build_object('trash', n);
  delete from public.notifications where read_at is not null and created_at < now() - make_interval(days => r.notifications_read_days);
  get diagnostics n = row_count; out := out || jsonb_build_object('notificationsRead', n);
  delete from public.notifications where created_at < now() - make_interval(days => r.notifications_unread_days);
  get diagnostics n = row_count; out := out || jsonb_build_object('notificationsOld', n);
  delete from public.email_outbox where status in ('sent', 'cancelled', 'failed') and created_at < now() - make_interval(days => r.emails_days);
  get diagnostics n = row_count; out := out || jsonb_build_object('emails', n);
  delete from public.support_conversations where status = 'closed' and closed_at < now() - make_interval(days => r.support_days);
  get diagnostics n = row_count; out := out || jsonb_build_object('supportChats', n);
  delete from public.bug_reports where status in ('fixed', 'closed') and updated_at < now() - make_interval(days => r.bug_reports_days);
  get diagnostics n = row_count; out := out || jsonb_build_object('bugReports', n);
  delete from public.client_errors where last_at < now() - make_interval(days => r.client_errors_days);
  get diagnostics n = row_count; out := out || jsonb_build_object('errorReports', n);
  delete from public.stripe_events where received_at < now() - make_interval(days => r.stripe_events_days);
  get diagnostics n = row_count; out := out || jsonb_build_object('stripeEvents', n);
  delete from public.trash_items where purged_at < now() - interval '90 days';
  delete from public.retention_runs where at < now() - interval '365 days';
  if r.audit_days is not null then
    delete from public.audit_log where at < now() - make_interval(days => r.audit_days);
    get diagnostics n = row_count; out := out || jsonb_build_object('auditLines', n);
  end if;
  insert into public.retention_runs (by_hand, removed) values (by_hand, out);
  return out;
end $$;

-- Run by the daily-upkeep function (service role), or by the Super Admin's "Run now" button.
create function public.run_retention() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  out jsonb;
  by_hand boolean := auth.uid() is not null;
begin
  if by_hand and not private.is_super_admin() then raise exception 'Only the Super Admin runs the upkeep.'; end if;
  out := private.run_retention(by_hand);
  if by_hand then perform private.write_audit_about('operations', 'Ran the data upkeep by hand', null, null, null, out); end if;
  return out;
end $$;

create function private.health_json() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'errors24h', coalesce((select sum(e.times) from public.client_errors e where e.last_at > now() - interval '24 hours'), 0),
    'errorKinds24h', (select count(*) from public.client_errors e where e.last_at > now() - interval '24 hours'),
    'emailsWaiting', (select count(*) from public.email_outbox o where o.status = 'queued'),
    'emailsOldestWaitingAt', (select min(o.created_at) from public.email_outbox o where o.status = 'queued'),
    'emailsFailed7d', (select count(*) from public.email_outbox o where o.status = 'failed' and o.created_at > now() - interval '7 days'),
    'lastBackupAt', (select max(b.at) from public.backup_runs b where b.ok),
    'lastBackupFailedAt', (select max(b.at) from public.backup_runs b where not b.ok),
    'lastUpkeepAt', (select max(r.at) from public.retention_runs r),
    'labWaiting', (select count(*) from public.lab_applications a where a.status = 'pending'),
    'reportsOpen', (select count(*) from public.reports r where r.status = 'open'),
    'bugsOpen', (select count(*) from public.bug_reports b where b.status in ('new', 'looking')),
    'supportWaiting', (select count(*) from public.support_conversations c where c.status = 'open' and c.wants_person),
    'trashItems', (select count(*) from public.trash_items t where t.restored_at is null and t.purged_at is null),
    'stripeConnected', coalesce((select s.stripe_secret_vault_id is not null from public.billing_settings s), false),
    'helperOn', coalesce((select s.helper_on from public.support_settings s), false))
$$;

-- What needs a look, in plain words (for Admin > Health and the alert email).
create function private.health_alerts(h jsonb) returns text[]
language sql stable set search_path = '' as $$
  select array_remove(array[
    case when (h->>'errors24h')::int >= 50 then (h->>'errors24h') || ' errors reported in the last day.' end,
    case when (h->>'emailsFailed7d')::int > 0 then (h->>'emailsFailed7d') || ' emails failed to send this week.' end,
    case when (h->>'emailsOldestWaitingAt')::timestamptz < now() - interval '1 day' then 'Emails have been waiting to send for over a day.' end,
    case when h->>'lastBackupAt' is null then 'No nightly backup has been recorded yet.'
      when (h->>'lastBackupAt')::timestamptz < now() - interval '36 hours' then 'The last good backup is more than a day and a half old.' end,
    case when h->>'lastUpkeepAt' is null or (h->>'lastUpkeepAt')::timestamptz < now() - interval '36 hours' then 'The daily upkeep hasn''t run in the last day and a half.' end
  ], null)
$$;

create function public.site_health() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  h jsonb;
begin
  if not private.is_super_admin() then raise exception 'Only the Super Admin sees site health.'; end if;
  h := private.health_json();
  return h || jsonb_build_object('alerts', to_jsonb(private.health_alerts(h)),
    'retention', (select to_jsonb(r) - 'id' - 'updated_by' from public.retention_settings r),
    'recentErrors', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'message', e.message, 'page', e.page, 'times', e.times,
      'lastAt', e.last_at, 'firstAt', e.first_at, 'appVersion', e.app_version) order by e.last_at desc)
      from (select * from public.client_errors e order by e.last_at desc limit 50) e), '[]'::jsonb),
    'upkeepRuns', coalesce((select jsonb_agg(jsonb_build_object('at', r.at, 'byHand', r.by_hand, 'removed', r.removed) order by r.at desc)
      from (select * from public.retention_runs r order by r.at desc limit 10) r), '[]'::jsonb),
    'aiUsage', coalesce((select jsonb_agg(jsonb_build_object('day', u.day, 'calls', u.calls, 'inputTokens', u.input_tokens, 'outputTokens', u.output_tokens) order by u.day desc)
      from (select * from public.ai_usage u where u.feature = 'support' order by u.day desc limit 31) u), '[]'::jsonb));
end $$;

-- The daily upkeep's alert (service role): one email to the Super Admin when something needs a look, at most once a day.
create function public.queue_health_alert() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  h jsonb := private.health_json();
  alerts text[] := private.health_alerts(h);
begin
  if coalesce(array_length(alerts, 1), 0) = 0 then return jsonb_build_object('alerts', '[]'::jsonb, 'queued', false); end if;
  if exists (select 1 from public.email_outbox o where o.template = 'health_alert' and o.created_at > now() - interval '20 hours') then
    return jsonb_build_object('alerts', to_jsonb(alerts), 'queued', false);
  end if;
  perform private.queue_email('health_alert', p.id, null, jsonb_build_object('alerts', to_jsonb(alerts)))
    from public.profiles p where p.platform_role = 'super_admin' and p.deleted_at is null;
  return jsonb_build_object('alerts', to_jsonb(alerts), 'queued', true);
end $$;

-- The nightly backup job records each run here (it connects as the database owner).
create function public.record_backup(ok boolean, note text default null) returns void
language sql security definer set search_path = '' as $$
  insert into public.backup_runs (ok, note) values (ok, left(note, 300))
$$;

-- 8. Member lists, mentions and profile pages leave trashed members out ---------------------------------------

create or replace function public.find_members(role text default null, category text default null, department text default null,
  query text default null, primary_only boolean default false, space uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  q text := lower(btrim(coalesce(query, '')));
  signed_in boolean := auth.uid() is not null;
begin
  if space is not null then
    if not private.can_see_space(space) or not private.can_see_space_members(space) then return null; end if;
  elsif not coalesce((select m.enabled from public.community_modules m where m.id = 'members'), true) then
    return '[]'::jsonb;
  end if;
  return coalesce((select jsonb_agg(private.member_card(x.prof) order by x.display_name, x.handle) from (
    select p as prof, p.display_name, p.handle from public.profiles p
    where p.deleted_at is null and p.trashed_at is null
      and (space is null or exists (select 1 from public.space_members sm where sm.space_id = space and sm.profile_id = p.id))
      and (role is null and category is null and department is null or exists (
        select 1 from public.profile_roles pr join public.roles r on r.id = pr.role_id
        where pr.profile_id = p.id and (not primary_only or pr.rank = 1)
          and (role is null or r.id = role) and (category is null or r.category_id = category)
          and (department is null or r.department_id = department)))
      and (q = '' or lower(p.display_name) like '%' || q || '%' or lower(p.handle::text) like '%' || q || '%'
        -- Visitors can't search by what their card leaves out, such as a location.
        or (signed_in or private.profile_is_public(p.id)) and lower(p.location) like '%' || q || '%'
        or exists (
          select 1 from public.profile_roles pr join public.roles r on r.id = pr.role_id join public.role_categories c on c.id = r.category_id
          where pr.profile_id = p.id and (not primary_only or pr.rank = 1)
            and (lower(r.label) like '%' || q || '%' or lower(c.label) like '%' || q || '%' or lower(coalesce(pr.display_label, '')) like '%' || q || '%'
              or exists (select 1 from unnest(r.aliases || r.display_labels) a where lower(a) like '%' || q || '%'))))
    order by p.display_name, p.handle
    limit 500) x), '[]'::jsonb);
end $$;

create or replace function public.mention_suggestions(q text, max_results int default 6) returns jsonb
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
      where p.deleted_at is null and p.trashed_at is null and private.can_tag(p.id)
        and coalesce((select m.enabled from public.community_modules m where m.id = 'members'), true)
    ) s
    where s.score >= 0
    order by s.score desc, s.display_name
    limit greatest(1, least(coalesce(max_results, 6), 20))
  ) x
$$;

create or replace function public.resolve_handle(h text) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select p.handle::text from public.profiles p where p.handle operator(extensions.=) h::extensions.citext and p.deleted_at is null and p.trashed_at is null),
    (select p.handle::text from private.handle_holds x join public.profiles p on p.id = x.profile_id
      where x.handle = lower(h) and x.held_until > now() and p.deleted_at is null and p.trashed_at is null))
$$;

create or replace function public.profile_page(h text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  current_handle text := public.resolve_handle(h);
  p public.profiles;
  roles jsonb;
  card jsonb;
  full_view boolean;
begin
  if current_handle is null then return null; end if;
  select * into p from public.profiles x where x.handle operator(extensions.=) current_handle::extensions.citext and x.deleted_at is null and x.trashed_at is null;
  if p.id is null then return null; end if;
  full_view := private.sees_full_profile(p.id);
  roles := coalesce((select jsonb_agg(jsonb_build_object('role_id', pr.role_id, 'rank', pr.rank, 'display_label', pr.display_label) order by pr.rank)
    from public.profile_roles pr where pr.profile_id = p.id), '[]');
  card := jsonb_build_object('id', p.id, 'handle', p.handle, 'display_name', p.display_name, 'avatar', p.avatar,
    'platform_role', p.platform_role, 'profile_roles', roles);
  return jsonb_build_object(
    'full', full_view,
    'membersOnly', not private.profile_is_public(p.id),
    'profile', case when full_view then card || jsonb_build_object(
        'pronouns', p.pronouns, 'location', p.location, 'bio', p.bio, 'banner', p.banner, 'show_avatar', p.show_avatar,
        'open_to_collaborate', p.open_to_collaborate, 'handle_changed_at', p.handle_changed_at, 'created_at', p.created_at)
      else card end);
end $$;

-- 9. Grants: read through the policies above; every write goes through the functions -----------------------

revoke all on public.trash_items, public.member_invites, public.retention_settings, public.retention_runs, public.client_errors,
  public.backup_runs, public.support_settings, public.support_conversations, public.support_messages, public.bug_reports, public.ai_usage
  from anon, authenticated;
grant select on public.trash_items, public.member_invites, public.retention_settings, public.retention_runs, public.client_errors,
  public.backup_runs, public.support_settings, public.support_conversations, public.support_messages, public.bug_reports, public.ai_usage
  to authenticated;
grant all on public.trash_items, public.member_invites, public.retention_settings, public.retention_runs, public.client_errors,
  public.backup_runs, public.support_settings, public.support_conversations, public.support_messages, public.bug_reports, public.ai_usage
  to service_role;

-- Used inside reading rules, so every role may call them.
grant execute on function private.is_trashed_space(uuid), private.is_trashed_profile(uuid), private.post_is_live(uuid),
  private.audit_diff(jsonb, jsonb), private.support_text(text) to anon, authenticated, service_role;
revoke execute on function private.write_audit_about(public.audit_area, text, text, text, jsonb, jsonb, text), private.erase_account(uuid),
  private.trash_label(text, uuid), private.trash_snapshot(text, uuid), private.purge_trash_entry(uuid),
  private.new_member_problems(text, text, text[], public.tier_id, uuid[]), private.queue_support_team_email(text, jsonb),
  private.run_retention(boolean), private.health_json(), private.health_alerts(jsonb)
  from public, anon, authenticated;

revoke execute on function public.trash_item(text, uuid, text), public.restore_item(uuid), public.purge_item(uuid),
  public.check_new_member(text, text, text[], public.tier_id, uuid[]),
  public.prepare_invited_member(uuid, uuid, text, text, text, text[], public.tier_id, uuid[]),
  public.issue_member_invite_token(uuid), public.redeem_member_invite(text), public.resend_member_invite(uuid), public.cancel_member_invite(uuid),
  public.save_retention_settings(jsonb), public.report_client_error(text, text, text, text, text), public.help_page(),
  public.start_support_conversation(text, text), public.send_support_message(uuid, text), public.ask_for_person(uuid),
  public.hand_back_to_helper(uuid), public.close_support_conversation(uuid), public.support_helper_context(uuid),
  public.add_helper_message(uuid, text, int, int), public.helper_unavailable(uuid, text),
  public.file_bug_report(text, text, text, text, uuid, text), public.set_bug_report_status(uuid, text, text), public.save_support_settings(jsonb),
  public.run_retention(), public.site_health(), public.queue_health_alert(), public.record_backup(boolean, text)
  from public, anon, authenticated;
-- Anyone: the Help page and error reports from the browser.
grant execute on function public.help_page(), public.report_client_error(text, text, text, text, text) to anon, authenticated;
-- Signed in (each function checks who may do what).
grant execute on function public.trash_item(text, uuid, text), public.restore_item(uuid), public.purge_item(uuid),
  public.check_new_member(text, text, text[], public.tier_id, uuid[]), public.resend_member_invite(uuid), public.cancel_member_invite(uuid),
  public.save_retention_settings(jsonb), public.start_support_conversation(text, text), public.send_support_message(uuid, text),
  public.ask_for_person(uuid), public.hand_back_to_helper(uuid), public.close_support_conversation(uuid),
  public.file_bug_report(text, text, text, text, uuid, text), public.set_bug_report_status(uuid, text, text), public.save_support_settings(jsonb),
  public.run_retention(), public.site_health() to authenticated;
-- Server only: invites, the support helper, the upkeep, alerts and backups.
grant execute on function public.prepare_invited_member(uuid, uuid, text, text, text, text[], public.tier_id, uuid[]),
  public.issue_member_invite_token(uuid), public.redeem_member_invite(text), public.support_helper_context(uuid),
  public.add_helper_message(uuid, text, int, int), public.helper_unavailable(uuid, text), public.file_bug_report(text, text, text, text, uuid, text),
  public.run_retention(), public.queue_health_alert(), public.record_backup(boolean, text) to service_role;
