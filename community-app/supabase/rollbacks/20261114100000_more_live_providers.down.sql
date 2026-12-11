-- Undo more Live providers (20261114100000_more_live_providers). Back to Cloudflare Stream Live and Agora. Sessions that
-- used Zoom, a pasted "other" link, a stream (.m3u8) or a video file are removed (with their chat); camera Live goes back
-- to Cloudflare Stream Live if Zoom or "other" was picked. Zoom keys saved in Admin, API keys are removed with their
-- encrypted values. Audit log lines stay.

drop trigger if exists forget_meetings on public.profiles;
drop function if exists private.forget_meetings();
drop function if exists public.meeting_counts(uuid);
drop function if exists public.meeting_access(uuid);
drop function if exists public.meeting_leave(uuid);
drop function if exists public.meeting_join(uuid);
drop function if exists public.end_meeting(uuid);
drop function if exists public.start_meeting(uuid);
drop function if exists public.schedule_meeting(uuid, text, text, timestamptz);
drop function if exists private.can_join_meeting(uuid);
drop function if exists private.can_host_meeting(uuid);
drop table if exists public.meeting_participants;
drop table if exists public.meetings;
alter table public.live_settings drop column meetings_on, drop column meeting_participant_cap;

delete from public.live_sessions where provider in ('zoom', 'other', 'hls', 'video');
update public.live_settings set camera_provider = 'cloudflare_stream' where camera_provider in ('zoom', 'other');
delete from vault.secrets s where s.id in (select k.vault_id from public.api_keys k where k.service = 'zoom');
delete from public.api_keys where service = 'zoom';
delete from public.integration_checks where service = 'zoom';

alter table public.live_settings drop constraint live_settings_camera_provider_check;
alter table public.live_settings add constraint live_settings_camera_provider_check check (camera_provider in ('cloudflare_stream', 'agora'));
alter table public.live_sessions drop constraint provider_by_kind;
alter table public.live_sessions add constraint provider_by_kind check (
    (kind = 'embed' and provider in ('youtube', 'vimeo', 'facebook', 'twitch', 'streamyard'))
    or (kind = 'join' and provider in ('zoom', 'riverside', 'meet'))
    or (kind = 'camera' and provider in ('cloudflare_stream', 'agora')));
alter table public.api_keys drop constraint api_keys_service_check;
alter table public.api_keys add constraint api_keys_service_check check (service in ('anthropic', 'openai', 'gemini', 'cloudflare_stream', 'agora', 'resend', 'custom'));
alter table public.integration_checks drop constraint integration_checks_service_check;
alter table public.integration_checks add constraint integration_checks_service_check check (service in ('anthropic', 'openai', 'gemini', 'cloudflare_stream', 'agora', 'resend'));

drop function if exists private.other_live_link(text);

-- The functions as milestone 9b and the API keys change left them.
create or replace function public.start_live_session(space uuid, kind text, link text, title text, description text default '', event uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  parsed text[];
  l public.live_settings;
  id_out uuid;
  t text := btrim(coalesce(title, ''));
begin
  if me is null then raise exception 'Sign in to go live.'; end if;
  if kind not in ('link', 'camera') then raise exception 'Choose a link or the camera.'; end if;
  if not private.can_go_live(space, case when kind = 'camera' then 'camera' else 'embed' end) then
    raise exception 'Only the Super Admin, community moderators and this Space''s moderators can go live here.';
  end if;
  if char_length(t) not between 3 and 120 then raise exception 'Give the session a title of 3 to 120 characters.'; end if;
  if exists (select 1 from public.live_sessions s where s.host_id = me and s.status = 'live') then
    raise exception 'You''re already live. End that session first.';
  end if;
  if event is not null and not exists (select 1 from public.events e where e.id = event and (e.space_id = space or e.space_id is null)) then
    raise exception 'That event isn''t in this Space.';
  end if;
  if kind = 'camera' then
    select * into l from public.live_settings;
    if not l.camera_on then raise exception 'Live from the camera isn''t connected yet.'; end if;
    if private.camera_minutes_this_month() >= l.monthly_minute_ceiling then
      raise exception 'This month''s camera Live minutes are used up. Embedded Live still works.';
    end if;
    insert into public.live_sessions (space_id, host_id, event_id, kind, provider, title, description)
      values (space, me, event, 'camera', l.camera_provider, t, left(btrim(coalesce(description, '')), 1000)) returning live_sessions.id into id_out;
    insert into public.live_session_links (session_id, url) values (id_out, null);
  else
    parsed := private.live_link(link);
    if parsed is null then
      raise exception 'Paste a YouTube, Facebook, Twitch, Vimeo or StreamYard link, or a Zoom, Riverside or Google Meet link.';
    end if;
    insert into public.live_sessions (space_id, host_id, event_id, kind, provider, title, description)
      values (space, me, event, parsed[1], parsed[2], t, left(btrim(coalesce(description, '')), 1000)) returning live_sessions.id into id_out;
    insert into public.live_session_links (session_id, url) values (id_out, parsed[3]);
  end if;
  -- "Live now" to the Space's members, under their notification settings.
  insert into public.notifications (profile_id, kind, actor_id, space_id, link)
    select m.profile_id, 'live_now', me, space, '/live/' || id_out::text from public.space_members m
    join public.profiles p on p.id = m.profile_id
    where m.space_id = space and m.profile_id <> me and p.deleted_at is null and p.trashed_at is null and not p.is_ai
      and private.wants_notice(m.profile_id, 'live_now');
  perform private.write_audit_about('live', 'Went live: ' || t, 'space', space::text, null, jsonb_build_object('session', id_out, 'kind', kind));
  return id_out;
end $$;

create or replace function public.live_pass_role(session uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when not exists (select 1 from public.live_sessions s where s.id = session and s.kind = 'camera' and s.status = 'live') then null
    when exists (select 1 from public.live_sessions s where s.id = session and s.host_id = auth.uid()) then 'host'
    when private.can_watch_live(session) then 'viewer'
    else null end
$$;

create or replace function private.api_key_rule(key_name text) returns table (service text, pattern text, problem text)
language sql immutable set search_path = '' as $$
  select r.service, r.pattern, r.problem from (values
    ('ANTHROPIC_API_KEY', 'anthropic', '^sk-ant-[A-Za-z0-9_-]{20,250}$', 'A Claude API key starts with sk-ant-.'),
    ('CLOUDFLARE_ACCOUNT_ID', 'cloudflare_stream', '^[a-f0-9]{32}$', 'The Cloudflare account ID is 32 letters and digits (a to f, 0 to 9).'),
    ('CLOUDFLARE_STREAM_API_TOKEN', 'cloudflare_stream', '^[A-Za-z0-9_-]{30,200}$', 'Paste the Stream API token as Cloudflare shows it.'),
    ('CLOUDFLARE_STREAM_KEY_ID', 'cloudflare_stream', '^[a-f0-9]{32}$', 'The signing key ID is 32 letters and digits (a to f, 0 to 9).'),
    ('CLOUDFLARE_STREAM_KEY_JWK', 'cloudflare_stream', '^[A-Za-z0-9+/=]{100,}$', 'Paste the signing key''s "jwk" value (a long base64 text).'),
    ('CLOUDFLARE_STREAM_CUSTOMER_CODE', 'cloudflare_stream', '^[a-z0-9]{6,64}$', 'The customer code is the part after customer- in Stream''s playback addresses.'),
    ('AGORA_APP_ID', 'agora', '^[0-9a-fA-F]{32}$', 'The Agora App ID is 32 letters and digits.'),
    ('AGORA_APP_CERTIFICATE', 'agora', '^[0-9a-fA-F]{32}$', 'The Agora App Certificate is 32 letters and digits.'),
    ('OPENAI_API_KEY', 'openai', '^sk-[A-Za-z0-9_-]{20,250}$', 'An OpenAI API key starts with sk-.'),
    ('GEMINI_API_KEY', 'gemini', '^AIza[0-9A-Za-z_-]{35}$', 'A Gemini API key starts with AIza and is 39 characters long.'),
    ('RESEND_API_KEY', 'resend', '^re_[A-Za-z0-9_]{10,200}$', 'A Resend API key starts with re_.'),
    ('EMAIL_FROM', 'resend', '^([^<>@]{1,80} <)?[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}>?$', 'Write the sender like Indie Film Lab <lab@theindiefilmcollective.org>.'),
    ('EMAIL_REPLY_TO', 'resend', '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$', 'The reply-to is one email address.')
  ) as r (name, service, pattern, problem)
  where r.name = key_name
$$;
create or replace function public.save_live_settings(settings jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare before_row jsonb;
begin
  if not private.is_super_admin() or private.is_ai_account(auth.uid()) then raise exception 'Only the Super Admin changes Live settings.'; end if;
  select to_jsonb(l) - 'updated_at' - 'updated_by' - 'id' into before_row from public.live_settings l;
  update public.live_settings set
    camera_hosts = coalesce(settings->>'cameraHosts', camera_hosts),
    camera_provider = coalesce(settings->>'cameraProvider', camera_provider),
    camera_on = coalesce((settings->>'cameraOn')::boolean, camera_on),
    monthly_minute_ceiling = coalesce((settings->>'monthlyMinuteCeiling')::int, monthly_minute_ceiling),
    warn_at_percent = coalesce((settings->>'warnAtPercent')::int, warn_at_percent),
    replay_retention_days = case when settings ? 'replayRetentionDays' then (settings->>'replayRetentionDays')::int else replay_retention_days end,
    updated_at = now(), updated_by = auth.uid();
  perform private.write_audit_about('live', 'Changed Live settings', null, null, before_row,
    (select to_jsonb(l) - 'updated_at' - 'updated_by' - 'id' from public.live_settings l));
end $$;
