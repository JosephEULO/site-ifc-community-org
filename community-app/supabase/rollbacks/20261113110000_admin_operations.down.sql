-- Undo 20261113110000_admin_operations.sql. Removes the trash (anything still in it comes back into view), the
-- before-and-after columns of the audit log, email invites, data retention settings, site health, support chats and
-- bug reports. The 'trash', 'support' and 'operations' audit areas stay (Postgres can't drop an enum value).

drop function if exists public.record_backup(boolean, text);
drop function if exists public.queue_health_alert();
drop function if exists public.site_health();
drop function if exists private.health_alerts(jsonb);
drop function if exists private.health_json();
drop function if exists public.run_retention();
drop function if exists private.run_retention(boolean);
drop function if exists public.save_support_settings(jsonb);
drop function if exists public.set_bug_report_status(uuid, text, text);
drop function if exists public.file_bug_report(text, text, text, text, uuid, text);
drop function if exists public.helper_unavailable(uuid, text);
drop function if exists public.add_helper_message(uuid, text, int, int);
drop function if exists public.support_helper_context(uuid);
drop function if exists public.close_support_conversation(uuid);
drop function if exists public.hand_back_to_helper(uuid);
drop function if exists public.ask_for_person(uuid);
drop function if exists public.send_support_message(uuid, text);
drop function if exists public.start_support_conversation(text, text);
drop function if exists private.support_text(text);
drop function if exists private.queue_support_team_email(text, jsonb);
drop function if exists public.help_page();
drop function if exists public.report_client_error(text, text, text, text, text);
drop function if exists public.save_retention_settings(jsonb);
drop function if exists public.cancel_member_invite(uuid);
drop function if exists public.resend_member_invite(uuid);
drop function if exists public.redeem_member_invite(text);
drop function if exists public.issue_member_invite_token(uuid);
drop function if exists public.prepare_invited_member(uuid, uuid, text, text, text, text[], public.tier_id, uuid[]);
drop function if exists public.check_new_member(text, text, text[], public.tier_id, uuid[]);
drop function if exists private.new_member_problems(text, text, text[], public.tier_id, uuid[]);
drop function if exists public.purge_item(uuid);
drop function if exists private.purge_trash_entry(uuid);
drop function if exists public.restore_item(uuid);
drop function if exists public.trash_item(text, uuid, text);
drop function if exists private.trash_snapshot(text, uuid);
drop function if exists private.trash_label(text, uuid);

drop table if exists public.ai_usage, public.bug_reports, public.support_messages, public.support_conversations, public.support_settings,
  public.backup_runs, public.client_errors, public.retention_runs, public.retention_settings, public.member_invites, public.trash_items;

-- The previous versions of the functions this migration changed.
create or replace function private.write_audit(area public.audit_area, summary text, detail text default null) returns void
language sql security definer set search_path = '' as $$
  insert into public.audit_log (actor_id, area, summary, detail) values (auth.uid(), area, summary, detail)
$$;

create or replace function private.space_visibility_of(space uuid) returns public.space_visibility
language sql stable security definer set search_path = '' as $$
  select s.visibility from public.spaces s where s.id = space
$$;

create or replace function private.can_see_post(post uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.posts p
    where p.id = post and private.can_read_post(p.visibility, p.space_id)
      and (p.space_id is null or private.space_module_on(p.space_id, 'activity') or private.can_moderate_space(p.space_id))
      and (p.hidden_at is null or private.can_moderate_space(p.space_id))
  )
$$;

create or replace function private.refuse_deleted_account() returns trigger
language plpgsql set search_path = '' as $$
begin
  if private.from_app_user() and exists (select 1 from public.profiles p where p.deleted_at is not null
      and p.id in (auth.uid(), (to_jsonb(new)->>'profile_id')::uuid)) then
    raise exception 'This account was deleted.';
  end if;
  return new;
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

  delete from public.posts where author_id = me;
  delete from public.comments where author_id = me;
  delete from public.reactions where profile_id = me;
  delete from public.profile_reels where profile_id = me;
  delete from public.profile_roles where profile_id = me;
  delete from public.space_moderators where profile_id = me;
  delete from public.space_members where profile_id = me;
  delete from public.account_settings where profile_id = me;
  update public.lab_applications set answers = '{"removed": "Deleted with the account"}'::jsonb, reviewer_message = null where profile_id = me;
  update public.lab_application_events set note = null where application_id in (select a.id from public.lab_applications a where a.profile_id = me);

  delete from private.handle_holds where profile_id = me;
  insert into private.handle_holds (handle, profile_id, held_until) values (lower(p.handle::text), me, now() + interval '90 days')
    on conflict (handle) do update set profile_id = excluded.profile_id, held_until = excluded.held_until;
  update public.profiles set
    handle = 'deleted-' || left(replace(me::text, '-', ''), 12), display_name = 'Deleted member', pronouns = null, location = '', bio = '',
    avatar = null, banner = null, open_to_collaborate = false, platform_role = 'member', tier = 'community', deleted_at = now()
    where id = me;
  insert into public.account_deletions (profile_id) values (me);
  perform private.write_audit('member', 'A member deleted their account');

  -- End their sign-in sessions where Supabase Auth's tables are reachable (not in the test stand-in).
  begin
    if to_regclass('auth.sessions') is not null then execute 'delete from auth.sessions where user_id = $1' using me; end if;
    if to_regclass('auth.refresh_tokens') is not null then execute 'delete from auth.refresh_tokens where user_id = $1' using me::text; end if;
  exception when insufficient_privilege or undefined_column or undefined_table then null;
  end;
end $$;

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
    where p.deleted_at is null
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
      where p.deleted_at is null and private.can_tag(p.id)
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
    (select p.handle::text from public.profiles p where p.handle operator(extensions.=) h::extensions.citext and p.deleted_at is null),
    (select p.handle::text from private.handle_holds x join public.profiles p on p.id = x.profile_id
      where x.handle = lower(h) and x.held_until > now() and p.deleted_at is null))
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
  select * into p from public.profiles x where x.handle operator(extensions.=) current_handle::extensions.citext and x.deleted_at is null;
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

drop function if exists private.erase_account(uuid);

drop policy if exists "trashed Spaces are hidden" on public.spaces;
drop policy if exists "trashed events are hidden" on public.events;
drop policy if exists "trashed projects are hidden" on public.projects;
drop policy if exists "trashed posts are hidden" on public.posts;
drop policy if exists "trashed comments are hidden" on public.comments;
drop policy if exists "trashed members are hidden" on public.profiles;
drop policy if exists "trashed Spaces can't be edited" on public.spaces;
drop policy if exists "trashed events can't be edited" on public.events;
drop policy if exists "trashed projects can't be edited" on public.projects;
drop policy if exists "trashed posts can't be edited" on public.posts;
drop policy if exists "trashed comments can't be edited" on public.comments;
drop policy if exists "trashed members can't be edited" on public.profiles;
drop function if exists private.post_is_live(uuid);
drop function if exists private.is_trashed_profile(uuid);
drop function if exists private.is_trashed_space(uuid);
alter table public.spaces drop column if exists trashed_at, drop column if exists trashed_by;
alter table public.events drop column if exists trashed_at, drop column if exists trashed_by;
alter table public.projects drop column if exists trashed_at, drop column if exists trashed_by;
alter table public.posts drop column if exists trashed_at, drop column if exists trashed_by;
alter table public.comments drop column if exists trashed_at, drop column if exists trashed_by;
alter table public.profiles drop column if exists trashed_at, drop column if exists trashed_by;

drop trigger if exists aa_note_change on public.spaces;
drop trigger if exists aa_note_change on public.events;
drop trigger if exists aa_note_change on public.projects;
drop trigger if exists aa_note_change on public.posts;
drop trigger if exists aa_note_change on public.comments;
drop trigger if exists aa_note_change on public.profiles;
drop function if exists private.note_audit_change();
drop function if exists private.write_audit_about(public.audit_area, text, text, text, jsonb, jsonb, text);
drop function if exists private.audit_diff(jsonb, jsonb);
drop index if exists public.audit_log_target;
alter table public.audit_log drop column if exists target_kind, drop column if exists target_id, drop column if exists before, drop column if exists after;

delete from public.email_outbox where template in ('member_invite', 'bug_report', 'support_person', 'health_alert');
alter table public.email_outbox drop constraint email_outbox_template_check;
alter table public.email_outbox add constraint email_outbox_template_check
  check (template in ('lab_received', 'lab_approved', 'lab_declined', 'lab_info_requested', 'trial_ending', 'payment_failed'));
