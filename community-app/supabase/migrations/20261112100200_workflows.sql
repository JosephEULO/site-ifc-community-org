-- Phase 2, milestone 1: the workflows the database enforces itself, so no client can skip them.
--   * New accounts get a profile and join the Lounge in the same step.
--   * Guard triggers stop people changing what they may not (their own role or tier, other
--     people's words unless they moderate, Space details unless they're the super-admin).
--   * Every admin and moderator action writes an audit row in the same transaction.
--   * Lab applications: applying, and the super-admin's decisions. Approval is the only way into
--     the Lab, and it never happens automatically.
-- Undo: supabase/rollbacks/20261112100200_workflows.down.sql

-- Audit ---------------------------------------------------------------------------------------------

create function private.write_audit(area public.audit_area, summary text, detail text default null) returns void
language sql security definer set search_path = '' as $$
  insert into public.audit_log (actor_id, area, summary, detail) values (auth.uid(), area, summary, detail)
$$;

create function private.display_name_of(profile uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select p.display_name from public.profiles p where p.id = profile), 'a member')
$$;

-- Plain text for the log: Markdown marks removed, spaces collapsed, cut to 140 characters.
create function private.clip(body text) returns text
language sql immutable set search_path = '' as $$
  select case when char_length(t) > 140 then left(t, 139) || '…' when t = '' then '(no text)' else t end
  from (select btrim(regexp_replace(regexp_replace(coalesce(body, ''), '[*_#>`\[\]]|\(https?://[^)]*\)', '', 'g'), '\s+', ' ', 'g')) as t) x
$$;

-- True when the change comes from the app's users rather than a server job or a migration.
create function private.from_app_user() returns boolean
language sql stable set search_path = '' as $$
  select current_user in ('anon', 'authenticated')
$$;

grant execute on all functions in schema private to anon, authenticated, service_role;

-- New accounts -------------------------------------------------------------------------------------

create function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  name text := left(coalesce(nullif(btrim(meta->>'display_name'), ''), split_part(coalesce(new.email, 'member'), '@', 1)), 80);
  base text := left(coalesce(nullif(regexp_replace(lower(coalesce(meta->>'handle', name)), '[^a-z0-9]', '', 'g'), ''), 'member'), 30);
  candidate text;
  n int := 1;
begin
  if char_length(base) < 3 then base := rpad(base, 3, '0'); end if;
  candidate := base;
  while exists (select 1 from public.profiles p where p.handle = candidate) loop
    n := n + 1;
    candidate := left(base, 30 - char_length(n::text)) || n::text;
  end loop;
  insert into public.profiles (id, handle, display_name) values (new.id, candidate, name);
  -- Everyone is in the Lounge (Joey, 2026-11-11), in the same step as the account itself.
  insert into public.space_members (space_id, profile_id)
    select s.id, new.id from public.spaces s where s.kind = 'lounge';
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.handle_new_user();

-- Profiles -----------------------------------------------------------------------------------------

create function private.guard_profile() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not private.from_app_user() then return new; end if;
  if new.id <> old.id or new.created_at <> old.created_at then raise exception 'That can''t be changed.'; end if;
  if new.platform_role <> old.platform_role or new.tier <> old.tier then
    if not private.is_super_admin() then raise exception 'Only the super-admin can change roles and tiers.'; end if;
    if 'super_admin' in (new.platform_role, old.platform_role) then raise exception 'The super-admin role can''t be given or taken here.'; end if;
  end if;
  if old.id <> auth.uid() and not private.is_super_admin() then
    -- Moderators may change other members' pictures, and nothing else.
    if (to_jsonb(new) - 'avatar' - 'banner') <> (to_jsonb(old) - 'avatar' - 'banner') then
      raise exception 'Moderators can change a member''s pictures only.';
    end if;
  end if;
  if new.handle <> old.handle then
    if old.id = auth.uid() and not private.is_super_admin()
       and old.handle_changed_at is not null and old.handle_changed_at > now() - interval '30 days' then
      raise exception 'You can change your handle once every 30 days.';
    end if;
    new.handle_changed_at := now();
  end if;
  return new;
end $$;

create function private.audit_profile() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not private.from_app_user() then return null; end if;
  if new.platform_role <> old.platform_role then
    perform private.write_audit('member', case when new.platform_role = 'moderator'
      then 'Made ' || new.display_name || ' a moderator' else 'Removed ' || new.display_name || ' as a moderator' end);
  end if;
  if new.tier <> old.tier then
    perform private.write_audit('member', 'Changed ' || new.display_name || '''s tier', old.tier || ' to ' || new.tier);
  end if;
  if new.id <> auth.uid() then
    if new.avatar is distinct from old.avatar then
      perform private.write_audit('member', case when new.avatar is null then 'Removed ' else 'Changed ' end || new.display_name || '''s profile picture');
    end if;
    if new.banner is distinct from old.banner then
      perform private.write_audit('member', case when new.banner is null then 'Removed ' else 'Changed ' end || new.display_name || '''s banner');
    end if;
  end if;
  return null;
end $$;

create trigger guard_profile before update on public.profiles for each row execute function private.guard_profile();
create trigger audit_profile after update on public.profiles for each row execute function private.audit_profile();

-- Make or stop someone being a community moderator (super-admin only, enforced by guard_profile).
create function public.set_moderator(profile uuid, make boolean) returns public.profiles
language plpgsql set search_path = '' as $$
declare result public.profiles;
begin
  update public.profiles set platform_role = case when make then 'moderator' else 'member' end::public.platform_role
    where id = profile returning * into result;
  if result.id is null then raise exception 'Member not found.'; end if;
  return result;
end $$;
revoke execute on function public.set_moderator(uuid, boolean) from public, anon;
grant execute on function public.set_moderator(uuid, boolean) to authenticated;

-- Spaces -------------------------------------------------------------------------------------------

create function private.guard_space() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not private.from_app_user() then return new; end if;
  if new.id <> old.id or new.kind <> old.kind or new.created_at <> old.created_at then raise exception 'That can''t be changed.'; end if;
  if not private.is_super_admin() and (to_jsonb(new) - 'cover' - 'icon') <> (to_jsonb(old) - 'cover' - 'icon') then
    raise exception 'Only the super-admin can change a Space''s details.';
  end if;
  return new;
end $$;

create function private.audit_space() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not private.from_app_user() then return null; end if;
  if tg_op = 'INSERT' then
    perform private.write_audit('space', 'Created the Space ' || new.name);
    return null;
  end if;
  if new.cover is distinct from old.cover then perform private.write_audit('space', 'Changed the banner of ' || new.name); end if;
  if new.icon is distinct from old.icon then perform private.write_audit('space', 'Changed the picture of ' || new.name); end if;
  if (to_jsonb(new) - 'cover' - 'icon') <> (to_jsonb(old) - 'cover' - 'icon') then
    perform private.write_audit('space', 'Edited the Space ' || new.name,
      case when new.visibility <> old.visibility then 'Who can join: ' || old.visibility || ' to ' || new.visibility end);
  end if;
  return null;
end $$;

create trigger guard_space before update on public.spaces for each row execute function private.guard_space();
create trigger audit_space after insert or update on public.spaces for each row execute function private.audit_space();

-- Posts and comments -------------------------------------------------------------------------------

create function private.guard_post() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not private.from_app_user() then return new; end if;
  if new.author_id <> old.author_id or new.space_id is distinct from old.space_id or new.visibility <> old.visibility
     or new.created_at <> old.created_at or new.media is distinct from old.media then
    raise exception 'An edit changes the words only.';
  end if;
  if (new.pinned <> old.pinned or new.hidden_at is distinct from old.hidden_at) and not private.can_moderate() then
    raise exception 'Only moderators and the super-admin can hide or pin posts.';
  end if;
  if new.pinned and new.hidden_at is not null then raise exception 'Restore the post before pinning it.'; end if;
  if new.body <> old.body then new.edited_at := now(); end if;
  return new;
end $$;

create function private.audit_post() returns trigger
language plpgsql set search_path = '' as $$
declare who text := private.display_name_of(new.author_id);
begin
  if not private.from_app_user() then return null; end if;
  -- No marker on the post for an admin or moderator edit (Joey, 2026-11-12); the log keeps it.
  if new.body <> old.body and new.author_id <> auth.uid() then
    perform private.write_audit('content', 'Edited ' || who || '''s post', 'Before: "' || private.clip(old.body) || '" After: "' || private.clip(new.body) || '"');
  end if;
  if new.hidden_at is distinct from old.hidden_at then
    perform private.write_audit('content', case when new.hidden_at is null then 'Restored ' else 'Hid ' end || who || '''s post', '"' || private.clip(new.body) || '"');
  end if;
  if new.pinned <> old.pinned then
    perform private.write_audit('content', case when new.pinned then 'Pinned ' else 'Unpinned ' end || who || '''s post', '"' || private.clip(new.body) || '"');
  end if;
  return null;
end $$;

create trigger guard_post before update on public.posts for each row execute function private.guard_post();
create trigger audit_post after update on public.posts for each row execute function private.audit_post();

create function private.guard_comment() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not private.from_app_user() then return new; end if;
  if new.author_id <> old.author_id or new.post_id <> old.post_id or new.created_at <> old.created_at then
    raise exception 'An edit changes the words only.';
  end if;
  if new.hidden_at is distinct from old.hidden_at and not private.can_moderate() then
    raise exception 'Only moderators and the super-admin can hide comments.';
  end if;
  if new.body <> old.body then new.edited_at := now(); end if;
  return new;
end $$;

create function private.audit_comment() returns trigger
language plpgsql set search_path = '' as $$
declare who text := private.display_name_of(new.author_id);
begin
  if not private.from_app_user() then return null; end if;
  if new.body <> old.body and new.author_id <> auth.uid() then
    perform private.write_audit('content', 'Edited ' || who || '''s comment', 'Before: "' || private.clip(old.body) || '" After: "' || private.clip(new.body) || '"');
  end if;
  if new.hidden_at is distinct from old.hidden_at then
    perform private.write_audit('content', case when new.hidden_at is null then 'Restored ' else 'Hid ' end || who || '''s comment', '"' || private.clip(new.body) || '"');
  end if;
  return null;
end $$;

create trigger guard_comment before update on public.comments for each row execute function private.guard_comment();
create trigger audit_comment after update on public.comments for each row execute function private.audit_comment();

-- Settings changes ---------------------------------------------------------------------------------

create function private.audit_settings() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not private.from_app_user() then return null; end if;
  case tg_table_name
    when 'community_modules' then
      if new.enabled <> old.enabled then
        perform private.write_audit('module', case when new.enabled then 'Turned on ' else 'Turned off ' end || new.id);
      end if;
    when 'module_access' then
      perform private.write_audit('module', 'Changed who can use ' || new.module_id, old.rule::text || ' to ' || new.rule::text);
    when 'roles' then
      if tg_op = 'INSERT' then perform private.write_audit('role', 'Added the role ' || new.label);
      elsif new.active <> old.active then perform private.write_audit('role', case when new.active then 'Restored the role ' else 'Retired the role ' end || new.label);
      else perform private.write_audit('role', 'Edited the role ' || new.label); end if;
    else null;
  end case;
  return null;
end $$;

create trigger audit_community_modules after update on public.community_modules for each row execute function private.audit_settings();
create trigger audit_module_access after update on public.module_access for each row execute function private.audit_settings();
create trigger audit_roles after insert or update on public.roles for each row execute function private.audit_settings();

-- Indie Film Lab applications ----------------------------------------------------------------------

-- Same rules as the app's form (src/core/lab/applicationSchema.ts), checked again here.
create function private.lab_answer_problems(a jsonb) returns text[]
language plpgsql immutable set search_path = '' as $$
declare problems text[] := '{}'; k text;
begin
  foreach k in array array['background', 'goals', 'feedback'] loop
    if jsonb_typeof(a->k) is distinct from 'string' or char_length(btrim(a->>k)) < 40 then problems := problems || (k || ': write at least 40 characters'); end if;
    if char_length(coalesce(a->>k, '')) > 4500 then problems := problems || (k || ': too long'); end if;
  end loop;
  if coalesce(a->>'workLink', '') <> '' and (a->>'workLink') !~ '^https://[^\s/]+\.[^\s]+$' then problems := problems || 'workLink: must start with https://'::text; end if;
  if jsonb_typeof(a->'interests') is distinct from 'array' or jsonb_array_length(a->'interests') = 0 then problems := problems || 'interests: pick at least one'::text; end if;
  if (a->'agreement') is distinct from 'true'::jsonb then problems := problems || 'agreement: required'::text; end if;
  return problems;
end $$;

-- Apply, or send again with more information when the super-admin asked for it. Never grants access.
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

-- The super-admin's decisions. A decision can change later (Joey, 2026-11-12): a declined
-- application can be approved or moved back to pending; an approved one can be declined or moved
-- back, which removes Lab access straight away. Only 'approve' ever adds someone to the Lab.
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
