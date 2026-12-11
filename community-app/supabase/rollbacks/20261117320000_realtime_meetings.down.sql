-- Undo 20261117320000_realtime_meetings.sql: Meetings go back to Zoom only, and Realtime's usage record is deleted.
drop trigger if exists forget_meeting_rtc on public.meeting_participants;
drop trigger if exists forget_meeting_rtc on public.meetings;
drop function if exists private.forget_meeting_rtc();
drop function if exists private.realtime_accrue(uuid);
drop function if exists public.realtime_peers(uuid, uuid);
drop function if exists public.realtime_allowance();
drop function if exists public.realtime_receiving(uuid, uuid, text[], text[], text[]);
drop function if exists public.realtime_settle(uuid, uuid);
drop table if exists public.meeting_rtc;
delete from public.notifications where kind = 'usage_alert';

create or replace function public.meeting_access(space uuid default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'meetingsOn', (select l.meetings_on from public.live_settings l),
    'canHost', space is not null and private.can_host_meeting(space),
    'participantCap', (select l.meeting_participant_cap from public.live_settings l),
    'canJoinTier', auth.uid() is not null and private.module_access_for(auth.uid(), 'live') = 'full')
$$;

create or replace function public.live_usage() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare l public.live_settings; used int := private.camera_minutes_this_month();
begin
  if not private.is_super_admin() then raise exception 'Only the Super Admin sees Live settings.'; end if;
  select * into l from public.live_settings;
  return jsonb_build_object('settings', to_jsonb(l) - 'id' - 'updated_by', 'minutesThisMonth', used,
    'nearLimit', used >= l.monthly_minute_ceiling * l.warn_at_percent / 100.0, 'atLimit', used >= l.monthly_minute_ceiling);
end $$;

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
    meetings_on = coalesce((settings->>'meetingsOn')::boolean, meetings_on),
    meeting_participant_cap = coalesce((settings->>'meetingParticipantCap')::int, meeting_participant_cap),
    updated_at = now(), updated_by = auth.uid();
  perform private.write_audit_about('live', 'Changed Live settings', null, null, before_row,
    (select to_jsonb(l) - 'updated_at' - 'updated_by' - 'id' from public.live_settings l));
end $$;

drop function if exists private.realtime_meetings_on();
drop function if exists private.realtime_gb_this_month();
drop table if exists public.realtime_usage;
alter table public.live_settings drop column if exists meeting_provider, drop column if exists realtime_monthly_gb_cap,
  drop column if exists realtime_warn_percent, drop column if exists realtime_gb_per_stream_hour;
-- The notice kind 'usage_alert' stays allowed: harmless, and other files may rebuild the same check.
