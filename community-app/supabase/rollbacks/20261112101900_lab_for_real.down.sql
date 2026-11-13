-- Undo 20261112101900_lab_for_real.sql. Lab membership, applications, their history and the audit log stay.
-- Removed: the internal notes, the email outbox (unsent emails go with it), the before/after statuses on the
-- history, "invited by" on applications, Lab invite links, and the AI-account mark. The Lab functions, invite
-- functions and guards go back to their 20261112100200, 20261112101400 and 20261112101600 versions.

drop trigger if exists guard_lab_membership on public.space_members;
drop trigger if exists guard_lab_application on public.lab_applications;
drop function if exists private.guard_lab_membership();
drop function if exists private.guard_lab_application();

drop policy if exists "leave or remove from a Space (never the Lounge or the Lab)" on public.space_members;
create policy "leave a Space, or remove people from one you run (never the Lounge)" on public.space_members for delete
  using (private.space_kind_of(space_id) <> 'lounge'
    and (profile_id = auth.uid() or private.is_super_admin() or private.is_space_moderator(space_id)));

drop function if exists public.submit_lab_application(jsonb, text);
drop function if exists public.review_lab_application(uuid, text, text, text);

create function public.submit_lab_application(answers jsonb) returns public.lab_applications
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  existing public.lab_applications;
  result public.lab_applications;
  problems text[];
begin
  if me is null then raise exception 'Join the Collective to apply.'; end if;
  if not coalesce((select m.enabled from public.community_modules m where m.id = 'lab_applications'), true) then
    raise exception 'Lab applications are paused right now.';
  end if;
  if exists (select 1 from public.space_members sm join public.spaces s on s.id = sm.space_id where s.kind = 'lab' and sm.profile_id = me) then
    raise exception 'You''re already in Indie Film Lab.';
  end if;
  problems := private.lab_answer_problems(answers);
  if cardinality(problems) > 0 then raise exception 'Please fix: %', array_to_string(problems, '; '); end if;
  select * into existing from public.lab_applications where profile_id = me for update;
  if existing.id is null then
    insert into public.lab_applications (profile_id, answers) values (me, answers) returning * into result;
    insert into public.lab_application_events (application_id, actor_id, action) values (result.id, me, 'submitted');
  elsif existing.status = 'more_information_requested' then
    update public.lab_applications set answers = submit_lab_application.answers, status = 'pending', reviewer_message = null, updated_at = now()
      where id = existing.id returning * into result;
    insert into public.lab_application_events (application_id, actor_id, action) values (result.id, me, 'resubmitted');
  else
    raise exception 'You''ve already applied.';
  end if;
  perform private.write_audit('lab', case when existing.id is null then 'Lab application sent' else 'Lab application sent again' end);
  return result;
end $$;

create function public.review_lab_application(application uuid, decision text, note text default '') returns public.lab_applications
language plpgsql security definer set search_path = '' as $$
declare
  app public.lab_applications;
  result public.lab_applications;
  lab uuid := (select s.id from public.spaces s where s.kind = 'lab');
  clean text := btrim(coalesce(note, ''));
  next_status public.application_status;
  act public.application_action;
begin
  if not private.is_super_admin() then raise exception 'Only the community super-admin can review Lab applications.'; end if;
  select * into app from public.lab_applications a where a.id = application for update;
  if app.id is null then raise exception 'Application not found.'; end if;
  if char_length(clean) > 3000 then raise exception 'Keep the note under 1000 characters.'; end if;
  if not (decision = any (case app.status
      when 'pending' then array['approve', 'decline', 'request_info']
      when 'more_information_requested' then array['approve', 'decline']
      when 'declined' then array['approve', 'reopen']
      when 'approved' then array['decline', 'reopen'] end)) then
    raise exception 'That decision isn''t possible for an application that is %.', app.status;
  end if;
  if decision = 'request_info' and clean = '' then raise exception 'Say what information you need, so the applicant knows what to add.'; end if;
  next_status := case decision when 'approve' then 'approved' when 'decline' then 'declined' when 'reopen' then 'pending' else 'more_information_requested' end;
  act := case decision when 'approve' then 'approved' when 'decline' then 'declined' when 'reopen' then 'reopened' else 'info_requested' end;
  update public.lab_applications set status = next_status, updated_at = now(),
    reviewer_message = case when decision in ('approve', 'reopen') then null else nullif(clean, '') end
    where id = app.id returning * into result;
  insert into public.lab_application_events (application_id, actor_id, action, note) values (app.id, auth.uid(), act, nullif(clean, ''));
  if decision = 'approve' then
    insert into public.space_members (space_id, profile_id) values (lab, app.profile_id) on conflict do nothing;
  elsif app.status = 'approved' then
    delete from public.space_members where space_id = lab and profile_id = app.profile_id;
  end if;
  perform private.write_audit('lab', case act
      when 'approved' then 'Approved a Lab application' when 'declined' then 'Declined a Lab application'
      when 'reopened' then 'Moved a Lab application back to pending' else 'Asked for more information on a Lab application' end,
    'Applicant: ' || private.display_name_of(app.profile_id) || coalesce('. Note: "' || nullif(clean, '') || '"', ''));
  return result;
end $$;

revoke execute on function public.submit_lab_application(jsonb) from public, anon;
revoke execute on function public.review_lab_application(uuid, text, text) from public, anon;
grant execute on function public.submit_lab_application(jsonb) to authenticated;
grant execute on function public.review_lab_application(uuid, text, text) to authenticated;

-- Lab invite links go (they only ever opened the application).
delete from public.space_invites where space_id in (select s.id from public.spaces s where s.kind = 'lab');

create or replace function private.can_manage_invites(space uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.space_kind_of(space) = 'group' and (private.is_super_admin() or private.is_space_moderator(space))
$$;

create or replace function public.create_space_invite(space uuid, days int default 14, max_uses int default 25) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  s public.spaces;
  token text;
  result public.space_invites;
begin
  if auth.uid() is null then raise exception 'Sign in to make an invite link.'; end if;
  select * into s from public.spaces x where x.id = create_space_invite.space;
  if s.id is null or not (private.can_see_space(s.id) or private.is_space_moderator(s.id)) then raise exception 'Space not found.'; end if;
  if s.kind = 'lab' then raise exception 'Indie Film Lab has no invite links: people apply, and every application is reviewed by hand.'; end if;
  if s.kind = 'lounge' then raise exception 'Everyone joins the Lounge automatically, so it needs no invite link.'; end if;
  if not private.can_manage_invites(s.id) then raise exception 'Only this Space''s moderators and Super Admins can make invite links.'; end if;
  if days is null or days not between 1 and 90 then raise exception 'Links can last from 1 to 90 days.'; end if;
  if max_uses is null or max_uses not between 1 and 1000 then raise exception 'Links can be used from 1 to 1000 times.'; end if;
  -- 256 random bits from two version-4 UUIDs (244 of them random), written URL-safe.
  token := translate(rtrim(encode(decode(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'hex'), 'base64'), '='), '+/', '-_');
  insert into public.space_invites (space_id, created_by, token_hash, token_hint, expires_at, max_uses)
    values (s.id, auth.uid(), private.invite_hash(token), right(token, 4), now() + make_interval(days => days), max_uses)
    returning * into result;
  perform private.write_audit('invite', 'Made an invite link for ' || s.name,
    'Ends in …' || result.token_hint || '. Lasts ' || days || ' day' || case when days = 1 then '' else 's' end || ', up to ' || max_uses || ' use' || case when max_uses = 1 then '' else 's' end || '.');
  return jsonb_build_object('id', result.id, 'token', token, 'tokenHint', result.token_hint, 'spaceId', s.id,
    'expiresAt', result.expires_at, 'maxUses', result.max_uses, 'useCount', 0, 'createdAt', result.created_at, 'createdBy', result.created_by);
end $$;

create or replace function public.space_invite_preview(token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  i public.space_invites;
  s public.spaces;
  status text;
begin
  select * into i from public.space_invites x where x.token_hash = private.invite_hash(token);
  status := private.invite_status(i);
  if status <> 'active' then return jsonb_build_object('status', status); end if;
  select * into s from public.spaces x where x.id = i.space_id;
  return jsonb_build_object('status', status, 'spaceId', s.id, 'slug', s.slug, 'name', s.name, 'tagline', s.tagline,
    'visibility', s.visibility, 'alreadyMember', private.is_space_member(s.id));
end $$;

create or replace function public.accept_space_invite(token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  i public.space_invites;
  s public.spaces;
begin
  if me is null then raise exception 'Join the Collective or sign in first, then open the link again.'; end if;
  if exists (select 1 from public.profiles x where x.id = me and x.deleted_at is not null) then raise exception 'This account was deleted.'; end if;
  select * into i from public.space_invites x where x.token_hash = private.invite_hash(token) for update;
  case private.invite_status(i)
    when 'invalid' then raise exception 'This invite link isn''t valid. Check that you copied all of it.';
    when 'revoked' then raise exception 'This invite link was turned off. Ask whoever sent it for a new one.';
    when 'expired' then raise exception 'This invite link has expired. Ask whoever sent it for a new one.';
    when 'used_up' then raise exception 'This invite link has been used as many times as it allows. Ask whoever sent it for a new one.';
    else null;
  end case;
  select * into s from public.spaces x where x.id = i.space_id;
  -- Belt and braces: links are never made for these, but an invite can't open them in any case.
  if s.kind <> 'group' then raise exception 'This invite link can''t be used.'; end if;
  if private.is_space_member(s.id) then
    return jsonb_build_object('spaceId', s.id, 'slug', s.slug, 'name', s.name, 'alreadyMember', true);
  end if;
  insert into public.space_members (space_id, profile_id) values (s.id, me);
  update public.space_invites set use_count = use_count + 1 where id = i.id;
  insert into public.space_invite_uses (invite_id, profile_id) values (i.id, me) on conflict do nothing;
  perform private.write_audit('invite', private.display_name_of(me) || ' joined ' || s.name || ' through an invite link',
    'Link ending in …' || i.token_hint || ', made by ' || private.display_name_of(i.created_by) || '.');
  perform private.notify(i.created_by, 'invite_accepted', me, null, null, s.id);
  return jsonb_build_object('spaceId', s.id, 'slug', s.slug, 'name', s.name, 'alreadyMember', false);
end $$;

create or replace function private.forget_deleted_account() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.mentions where profile_id = new.id;
  delete from public.notifications where profile_id = new.id;
  update public.space_invites set revoked_at = now() where created_by = new.id and revoked_at is null;
  return null;
end $$;

create or replace function private.guard_profile() returns trigger
language plpgsql set search_path = '' as $$
declare problems text[] := '{}';
begin
  if not private.from_app_user() then return new; end if;
  if old.deleted_at is not null then raise exception 'This account was deleted.'; end if;
  if new.id <> old.id or new.created_at <> old.created_at or new.deleted_at is distinct from old.deleted_at
     or new.handle_changed_at is distinct from old.handle_changed_at then
    raise exception 'That can''t be changed.';
  end if;
  if new.platform_role <> old.platform_role or new.tier <> old.tier then
    if not private.is_super_admin() then raise exception 'Only the super-admin can change roles and tiers.'; end if;
    if 'super_admin' in (new.platform_role, old.platform_role) then raise exception 'The super-admin role can''t be given or taken here.'; end if;
  end if;
  if old.id <> auth.uid() and not private.is_super_admin() then
    -- Moderators may change other members' pictures (and whether the picture shows over the banner), and nothing else.
    if (to_jsonb(new) - 'avatar' - 'banner' - 'show_avatar') <> (to_jsonb(old) - 'avatar' - 'banner' - 'show_avatar') then
      raise exception 'Moderators can change a member''s pictures only.';
    end if;
  end if;
  if new.handle <> old.handle then raise exception 'Change a handle from Settings, where the handle rules apply.'; end if;
  if new.onboarding_done <> old.onboarding_done or new.onboarding_skipped <> old.onboarding_skipped
     or new.onboarding_finished_at is distinct from old.onboarding_finished_at then
    raise exception 'Setup progress is saved by the setup steps.';
  end if;
  if new.display_name <> old.display_name and char_length(btrim(new.display_name)) not between 2 and 60 then
    problems := problems || 'Add your name (at least 2 characters, at most 60).'::text;
  end if;
  if new.location <> old.location and char_length(btrim(new.location)) not between 2 and 60 then
    problems := problems || 'Add a city or region (at most 60 characters).'::text;
  end if;
  if new.pronouns is distinct from old.pronouns and char_length(coalesce(new.pronouns, '')) > 30 then
    problems := problems || 'Keep your pronouns under 30 characters.'::text;
  end if;
  if new.bio <> old.bio then problems := problems || private.bio_problems(new.bio); end if;
  perform private.raise_problems(problems);
  if new.avatar is distinct from old.avatar then perform private.raise_problems(array_remove(array[private.picture_problem(new.avatar)], null)); end if;
  if new.banner is distinct from old.banner then perform private.raise_problems(array_remove(array[private.picture_problem(new.banner)], null)); end if;
  return new;
end $$;

drop table if exists public.email_outbox;
drop function if exists private.queue_email(text, uuid, uuid, jsonb);
drop table if exists public.lab_application_notes;
alter table public.lab_applications drop column if exists invite_id, drop column if exists invited_by;
alter table public.lab_application_events drop column if exists from_status, drop column if exists to_status;
comment on column public.lab_application_events.note is null;

alter table public.profiles drop constraint if exists ai_accounts_hold_no_platform_role;
alter table public.profiles drop column if exists is_ai;
drop function if exists private.is_ai_account(uuid);
