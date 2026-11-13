-- Phase 2, milestone 5: Indie Film Lab, for real (plan items 5, 2a, 2b, 2d and 2j).
-- Hard rule (Joey): "Indie Film Lab applications must NEVER automatically grant membership. Only authorized
-- administrator approval can activate access." Only the Super Admin approves. Moderators, Space moderators,
-- AI accounts, invite links, tiers and payments never grant Lab access.
--
--   * Lab membership has one way in: review_lab_application(..., 'approve') by a Super Admin. A trigger on
--     space_members refuses every other path, server jobs and direct inserts included: a Lab row needs the
--     decision function's flag AND an approved application for that person. Nobody removes Lab members
--     through the API either (members don't leave it themselves, as in the prototype); access ends only
--     through a decision ("Decline" or "Move back to pending"), so the history always says why.
--   * An application's status changes only inside the two Lab functions (a trigger checks it), and a new
--     row can only start as 'pending'.
--   * AI accounts: profiles.is_ai marks the community guide and support helpers (plan 2l). They hold no
--     platform role (a check refuses it), only the server marks them, they can't apply or join the Lab,
--     and the decision function refuses them before anything else.
--   * Every submit, update, decision and reversal is in lab_application_events with who, when, the status
--     before and after, and the message to the applicant; the Super Admin's internal notes sit in
--     lab_application_notes, which only Super Admins can read. The audit log mirrors each step.
--   * Lab invite links (plan 2b): Super Admins and the Lab's Space moderators can make them. A link only
--     opens the application, marked "invited by" whoever made it. Accepting one never adds anyone to
--     the Lab; it is used up when the application is sent with it.
--   * Re-apply rule as written: a declined applicant can't send a new application from the app; a request
--     for more information always lets the applicant update and send it again.
--   * Emails (always on, no setting can switch them off, plan 2d): each step writes a row to email_outbox
--     (application received, approved, declined, more information needed). A server job sends them later;
--     Resend is not connected yet, so nothing is sent. Moving an application back to pending sends nothing.
-- Undo: supabase/rollbacks/20261112101900_lab_for_real.down.sql

-- AI accounts ------------------------------------------------------------------------------------------------

alter table public.profiles add column is_ai boolean not null default false;
alter table public.profiles add constraint ai_accounts_hold_no_platform_role check (not is_ai or platform_role = 'member');
comment on column public.profiles.is_ai is 'The community guide and support helpers (plan 2l). Set by the server only. They hold no platform role and can never decide, apply to or join Indie Film Lab.';

create function private.is_ai_account(who uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select p.is_ai from public.profiles p where p.id = who), false)
$$;

-- guard_profile (20261112101600) plus: only the server marks an account as AI.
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
  if new.is_ai <> old.is_ai then raise exception 'Only the server marks an account as AI.'; end if;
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

-- The decision log ----------------------------------------------------------------------------------------------

alter table public.lab_application_events
  add column from_status public.application_status,
  add column to_status public.application_status;
comment on column public.lab_application_events.note is 'The message to the applicant (they see it, and it goes in the email). Internal notes are in lab_application_notes.';
update public.lab_application_events set to_status = case action
  when 'approved' then 'approved' when 'declined' then 'declined' when 'info_requested' then 'more_information_requested'
  else 'pending' end::public.application_status;
alter table public.lab_application_events alter column to_status set not null;

-- The Super Admin's internal notes on a step. Never shown to the applicant.
create table public.lab_application_notes (
  event_id bigint primary key references public.lab_application_events (id) on delete cascade,
  note text not null check (char_length(note) between 1 and 3000)
);

alter table public.lab_applications
  add column invited_by uuid references public.profiles (id) on delete set null,
  add column invite_id uuid references public.space_invites (id) on delete set null;
comment on column public.lab_applications.invited_by is 'Who made the Lab invite link the application was sent with. A courtesy mark only: it grants nothing.';

-- Emails ----------------------------------------------------------------------------------------------------------

-- Written by the Lab functions in the same transaction as the step itself; sent later by a server job
-- (supabase/functions/send-emails). Not connected yet: Resend. The recipient's address is looked up when the
-- email is sent, so no address is copied here. Lab emails are always on: no setting is checked.
create table public.email_outbox (
  id bigint generated always as identity primary key,
  template text not null check (template in ('lab_received', 'lab_approved', 'lab_declined', 'lab_info_requested')),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  application_id uuid references public.lab_applications (id) on delete set null,
  -- What the template fills in: firstName, message (to the applicant), again (sent again), wasApproved.
  data jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object'),
  status text not null default 'queued' check (status in ('queued', 'sent', 'failed', 'cancelled')),
  attempts int not null default 0 check (attempts >= 0),
  last_error text check (char_length(last_error) <= 500),
  provider_message_id text check (char_length(provider_message_id) <= 200),
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index email_outbox_queued on public.email_outbox (created_at) where status = 'queued';
create index email_outbox_by_application on public.email_outbox (application_id, created_at);

create function private.queue_email(template text, recipient uuid, application uuid, data jsonb) returns void
language sql security definer set search_path = '' as $$
  insert into public.email_outbox (template, profile_id, application_id, data)
  select template, recipient, application,
    jsonb_build_object('firstName', coalesce(nullif(split_part(btrim(p.display_name), ' ', 1), ''), 'there')) || coalesce(data, '{}'::jsonb)
  from public.profiles p where p.id = recipient and p.deleted_at is null and not p.is_ai
$$;

-- Guards: the only ways in and out ------------------------------------------------------------------------------

-- Lab membership needs the decision function's flag and an approved application. Nothing else adds a Lab row:
-- not the API (row-level security refuses it first), not a server job, not an invite link, not a tier change.
create function private.guard_lab_membership() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if private.space_kind_of(new.space_id) is distinct from 'lab' then return new; end if;
  if tg_op = 'UPDATE' and old.space_id = new.space_id and old.profile_id = new.profile_id then return new; end if;
  if coalesce(current_setting('ifc.lab_decision', true), '') <> 'approve'
     or not exists (select 1 from public.lab_applications a where a.profile_id = new.profile_id and a.status = 'approved') then
    raise exception 'Only the Super Admin''s approval of a Lab application adds someone to Indie Film Lab.';
  end if;
  if private.is_ai_account(new.profile_id) then raise exception 'AI accounts can''t join Indie Film Lab.'; end if;
  return new;
end $$;
create trigger guard_lab_membership before insert or update on public.space_members
  for each row execute function private.guard_lab_membership();

-- An application's status changes only inside submit_lab_application() and review_lab_application().
create function private.guard_lab_application() returns trigger
language plpgsql set search_path = '' as $$
begin
  if coalesce(current_setting('ifc.lab_write', true), '') = 'on' then return new; end if;
  if tg_op = 'INSERT' and new.status <> 'pending' then
    raise exception 'A Lab application starts as pending. Only the Super Admin''s decision changes it.';
  end if;
  if tg_op = 'UPDATE' and (new.status <> old.status or new.profile_id <> old.profile_id) then
    raise exception 'Only the Super Admin''s decision changes a Lab application.';
  end if;
  return new;
end $$;
create trigger guard_lab_application before insert or update on public.lab_applications
  for each row execute function private.guard_lab_application();

-- Nobody removes Lab members through the API: access ends only through a decision, so the history says why.
drop policy "leave a Space, or remove people from one you run (never the Lounge)" on public.space_members;
create policy "leave or remove from a Space (never the Lounge or the Lab)" on public.space_members for delete
  using (private.space_kind_of(space_id) not in ('lounge', 'lab')
    and (profile_id = auth.uid() or private.is_super_admin() or private.is_space_moderator(space_id)));

-- Applying --------------------------------------------------------------------------------------------------------

drop function public.submit_lab_application(jsonb);

-- Apply (optionally through a Lab invite link), or send it again when the Super Admin asked for more
-- information. Never grants access: the result is always 'pending'.
create function public.submit_lab_application(answers jsonb, invite text default null) returns public.lab_applications
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  existing public.lab_applications;
  result public.lab_applications;
  problems text[];
  i public.space_invites;
begin
  if me is null then raise exception 'Join the Collective to apply.'; end if;
  if private.is_ai_account(me) then raise exception 'AI accounts can''t apply to Indie Film Lab.'; end if;
  if not coalesce((select m.enabled from public.community_modules m where m.id = 'lab_applications'), true) then
    raise exception 'Lab applications are paused right now.';
  end if;
  if exists (select 1 from public.space_members sm join public.spaces s on s.id = sm.space_id where s.kind = 'lab' and sm.profile_id = me) then
    raise exception 'You''re already in Indie Film Lab.';
  end if;
  problems := private.lab_answer_problems(answers);
  if cardinality(problems) > 0 then raise exception 'Please fix: %', array_to_string(problems, '; '); end if;
  select * into existing from public.lab_applications where profile_id = me for update;
  -- The re-apply rule, as written: "A declined applicant cannot re-apply from the app in the prototype.
  -- A request for more information always lets the applicant update and resubmit."
  if existing.id is not null and existing.status = 'declined' then
    raise exception 'You''ve already applied, and a declined application can''t be sent again from the app.';
  elsif existing.id is not null and existing.status <> 'more_information_requested' then
    raise exception 'You''ve already applied. Joseph reviews every application personally.';
  end if;

  if existing.id is null and nullif(btrim(coalesce(invite, '')), '') is not null then
    select * into i from public.space_invites x where x.token_hash = private.invite_hash(invite) for update;
    if i.id is null or private.space_kind_of(i.space_id) is distinct from 'lab' then
      raise exception 'This invite link isn''t for Indie Film Lab. You can still apply without it.';
    end if;
    case private.invite_status(i)
      when 'revoked' then raise exception 'This invite link was turned off. You can still apply without it.';
      when 'expired' then raise exception 'This invite link has expired. You can still apply without it.';
      when 'used_up' then raise exception 'This invite link has been used as many times as it allows. You can still apply without it.';
      else null;
    end case;
  end if;

  perform set_config('ifc.lab_write', 'on', true);
  if existing.id is null then
    insert into public.lab_applications (profile_id, answers, invited_by, invite_id)
      values (me, answers, i.created_by, i.id) returning * into result;
    insert into public.lab_application_events (application_id, actor_id, action, from_status, to_status)
      values (result.id, me, 'submitted', null, 'pending');
  else
    update public.lab_applications set answers = submit_lab_application.answers, status = 'pending', reviewer_message = null, updated_at = now()
      where id = existing.id returning * into result;
    insert into public.lab_application_events (application_id, actor_id, action, from_status, to_status)
      values (result.id, me, 'resubmitted', existing.status, 'pending');
  end if;
  perform set_config('ifc.lab_write', '', true);

  if i.id is not null then
    update public.space_invites set use_count = use_count + 1 where id = i.id;
    insert into public.space_invite_uses (invite_id, profile_id) values (i.id, me) on conflict do nothing;
    perform private.write_audit('invite', private.display_name_of(me) || ' applied to Indie Film Lab through an invite link',
      'Link ending in …' || i.token_hint || ', made by ' || private.display_name_of(i.created_by) || '. Applying grants nothing: Joseph decides.');
  end if;
  perform private.write_audit('lab', case when existing.id is null then 'Lab application sent' else 'Lab application sent again' end,
    'Applicant: ' || private.display_name_of(me) || '. ' || coalesce(existing.status::text, 'new') || ' → pending.'
      || coalesce(' Invited by ' || private.display_name_of(i.created_by) || '.', ''));
  perform private.queue_email('lab_received', me, result.id, jsonb_build_object('again', existing.id is not null));
  return result;
end $$;

-- Deciding --------------------------------------------------------------------------------------------------------

drop function public.review_lab_application(uuid, text, text);

-- The Super Admin's decisions. A decision can change later (Joey, 2026-11-12, plan 2j): a declined
-- application can be approved or moved back to pending; an approved one can be declined or moved back,
-- which removes Lab access straight away. Only 'approve' ever adds someone to the Lab.
--   note           the message to the applicant: they see it, and it goes in the email. Needed for request_info.
--   internal_note  for the Super Admin only. Never shown to the applicant, never emailed.
create function public.review_lab_application(application uuid, decision text, note text default '', internal_note text default '')
returns public.lab_applications
language plpgsql security definer set search_path = '' as $$
declare
  app public.lab_applications;
  result public.lab_applications;
  lab uuid := (select s.id from public.spaces s where s.kind = 'lab');
  clean text := btrim(coalesce(note, ''));
  private_note text := btrim(coalesce(internal_note, ''));
  next_status public.application_status;
  act public.application_action;
  event_id bigint;
begin
  -- The AI first, whatever else it holds (it can't hold a platform role in any case).
  if private.is_ai_account(auth.uid()) then raise exception 'AI accounts can''t decide Lab applications. Only the Super Admin can.'; end if;
  if not private.is_super_admin() then raise exception 'Only the community super-admin can review Lab applications.'; end if;
  select * into app from public.lab_applications a where a.id = application for update;
  if app.id is null then raise exception 'Application not found.'; end if;
  if app.profile_id = auth.uid() then raise exception 'You can''t decide your own application.'; end if;
  if char_length(clean) > 3000 then raise exception 'Keep the message under 1000 characters.'; end if;
  if char_length(private_note) > 3000 then raise exception 'Keep the internal note under 1000 characters.'; end if;
  if not (decision = any (case app.status
      when 'pending' then array['approve', 'decline', 'request_info']
      when 'more_information_requested' then array['approve', 'decline']
      when 'declined' then array['approve', 'reopen']
      when 'approved' then array['decline', 'reopen'] end)) then
    raise exception 'That decision isn''t possible for an application that is %.', app.status;
  end if;
  if decision = 'request_info' and clean = '' then raise exception 'Say what information you need, so the applicant knows what to add.'; end if;
  if decision = 'reopen' and clean <> '' then raise exception 'Moving an application back to pending sends no message. Use the internal note instead.'; end if;
  next_status := case decision when 'approve' then 'approved' when 'decline' then 'declined' when 'reopen' then 'pending' else 'more_information_requested' end;
  act := case decision when 'approve' then 'approved' when 'decline' then 'declined' when 'reopen' then 'reopened' else 'info_requested' end;

  perform set_config('ifc.lab_write', 'on', true);
  update public.lab_applications set status = next_status, updated_at = now(),
    reviewer_message = case when decision = 'reopen' then null else nullif(clean, '') end
    where id = app.id returning * into result;
  perform set_config('ifc.lab_write', '', true);
  insert into public.lab_application_events (application_id, actor_id, action, note, from_status, to_status)
    values (app.id, auth.uid(), act, nullif(clean, ''), app.status, next_status) returning id into event_id;
  if private_note <> '' then insert into public.lab_application_notes (event_id, note) values (event_id, private_note); end if;

  if decision = 'approve' then
    perform set_config('ifc.lab_decision', 'approve', true);
    insert into public.space_members (space_id, profile_id) values (lab, app.profile_id) on conflict do nothing;
    perform set_config('ifc.lab_decision', '', true);
  elsif app.status = 'approved' then
    delete from public.space_members where space_id = lab and profile_id = app.profile_id;
  end if;

  perform private.write_audit('lab', case act
      when 'approved' then 'Approved a Lab application' when 'declined' then 'Declined a Lab application'
      when 'reopened' then 'Moved a Lab application back to pending' else 'Asked for more information on a Lab application' end,
    'Applicant: ' || private.display_name_of(app.profile_id) || '. ' || app.status || ' → ' || next_status || '.'
      || case when app.status = 'approved' then ' Lab access removed.' when decision = 'approve' then ' Lab access granted.' else '' end
      || coalesce(' Message to the applicant: "' || nullif(clean, '') || '".', '')
      || coalesce(' Internal note: "' || nullif(private_note, '') || '".', ''));

  if decision = 'approve' then
    perform private.queue_email('lab_approved', app.profile_id, app.id, jsonb_build_object('message', nullif(clean, '')));
  elsif decision = 'decline' then
    perform private.queue_email('lab_declined', app.profile_id, app.id, jsonb_build_object('message', nullif(clean, ''), 'wasApproved', app.status = 'approved'));
  elsif decision = 'request_info' then
    perform private.queue_email('lab_info_requested', app.profile_id, app.id, jsonb_build_object('message', clean));
  end if;
  return result;
end $$;

-- Lab invite links (plan 2b) ---------------------------------------------------------------------------------------

-- Space moderators and Super Admins manage a group's links; for the Lab, the Lab's Space moderators and
-- Super Admins. A Lab link only opens the application.
create or replace function private.can_manage_invites(space uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.space_kind_of(space) in ('group', 'lab') and (private.is_super_admin() or private.is_space_moderator(space))
$$;

create or replace function public.create_space_invite(space uuid, days int default 14, max_uses int default 25) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  s public.spaces;
  token text;
  result public.space_invites;
begin
  if auth.uid() is null then raise exception 'Sign in to make an invite link.'; end if;
  if private.is_ai_account(auth.uid()) then raise exception 'AI accounts can''t make invite links.'; end if;
  select * into s from public.spaces x where x.id = create_space_invite.space;
  if s.id is null or not (private.can_see_space(s.id) or private.is_space_moderator(s.id)) then raise exception 'Space not found.'; end if;
  if s.kind = 'lounge' then raise exception 'Everyone joins the Lounge automatically, so it needs no invite link.'; end if;
  if not private.can_manage_invites(s.id) then raise exception 'Only this Space''s moderators and Super Admins can make invite links.'; end if;
  if days is null or days not between 1 and 90 then raise exception 'Links can last from 1 to 90 days.'; end if;
  if max_uses is null or max_uses not between 1 and 1000 then raise exception 'Links can be used from 1 to 1000 times.'; end if;
  -- 256 random bits from two version-4 UUIDs (244 of them random), written URL-safe.
  token := translate(rtrim(encode(decode(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'hex'), 'base64'), '='), '+/', '-_');
  insert into public.space_invites (space_id, created_by, token_hash, token_hint, expires_at, max_uses)
    values (s.id, auth.uid(), private.invite_hash(token), right(token, 4), now() + make_interval(days => days), max_uses)
    returning * into result;
  perform private.write_audit('invite', case when s.kind = 'lab' then 'Made an invite link to apply to ' else 'Made an invite link for ' end || s.name,
    'Ends in …' || result.token_hint || '. Lasts ' || days || ' day' || case when days = 1 then '' else 's' end || ', up to ' || max_uses || ' use' || case when max_uses = 1 then '' else 's' end || '.'
      || case when s.kind = 'lab' then ' It opens the application only; Joseph decides.' else '' end);
  return jsonb_build_object('id', result.id, 'token', token, 'tokenHint', result.token_hint, 'spaceId', s.id,
    'expiresAt', result.expires_at, 'maxUses', result.max_uses, 'useCount', 0, 'createdAt', result.created_at, 'createdBy', result.created_by);
end $$;

-- What an invite link leads to. A Lab link says it opens the application, and who sent it.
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
    'visibility', s.visibility, 'alreadyMember', private.is_space_member(s.id), 'kind', s.kind,
    'invitedBy', case when s.kind = 'lab' then private.display_name_of(i.created_by) end);
end $$;

-- Join a Space through its invite link: that one group Space, and nothing else. A Lab link never joins.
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
  if s.kind = 'lab' then
    raise exception 'This link can''t be used to join Indie Film Lab. It opens the application, and Joseph reviews every application.';
  end if;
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

-- A deleted account: links stop working (20261112101400) and its unsent emails are cancelled.
create or replace function private.forget_deleted_account() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.mentions where profile_id = new.id;
  delete from public.notifications where profile_id = new.id;
  update public.space_invites set revoked_at = now() where created_by = new.id and revoked_at is null;
  update public.email_outbox set status = 'cancelled' where profile_id = new.id and status = 'queued';
  return null;
end $$;

-- Access ------------------------------------------------------------------------------------------------------------

alter table public.lab_application_notes enable row level security;
alter table public.email_outbox enable row level security;
create policy "Super Admins read internal notes" on public.lab_application_notes for select using (private.is_super_admin());
create policy "Super Admins read the email outbox" on public.email_outbox for select using (private.is_super_admin());

-- Written only by the Lab functions (and the server job that sends emails, with the service role).
revoke all on public.lab_application_notes, public.email_outbox from anon, authenticated;
grant select on public.lab_application_notes, public.email_outbox to authenticated;
grant all on public.lab_application_notes, public.email_outbox to service_role;

grant execute on function private.is_ai_account(uuid) to anon, authenticated, service_role;
-- Emails are queued only from inside the Lab functions.
revoke execute on function private.queue_email(text, uuid, uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.submit_lab_application(jsonb, text), public.review_lab_application(uuid, text, text, text) from public, anon;
grant execute on function public.submit_lab_application(jsonb, text), public.review_lab_application(uuid, text, text, text) to authenticated;
