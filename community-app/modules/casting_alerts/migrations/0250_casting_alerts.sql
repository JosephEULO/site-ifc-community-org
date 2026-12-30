-- casting_alerts (CAST-001; docs/collective-plus/modules/09-casting-alerts): a member's casting alert and the alerts sent.
-- Its own two tables. The switch starts off (a kit switch with no row reads off), so nothing here is read until the Super
-- Admin turns it on. Safe to run more than once.
--
-- One alert per member: what they're looking for. An empty list means any. A call matches only when it was posted after the
-- alert was saved, so saving one never brings a flood of old calls.
create table if not exists casting_alert_rules (
  profile_id text primary key references profiles (id) on delete cascade,
  role_kinds text not null default '[]' check (json_valid(role_kinds)),
  production_types text not null default '[]' check (json_valid(production_types)),
  place text not null default '' check (length(place) <= 80),
  include_remote integer not null default 1 check (include_remote in (0, 1)),
  union_status text not null default 'any' check (union_status in ('any', 'non_union', 'union')),
  paid_only integer not null default 0 check (paid_only in (0, 1)),
  push integer not null default 1 check (push in (0, 1)),
  paused integer not null default 0 check (paused in (0, 1)),
  created_at text not null,
  updated_at text not null
);

-- One row per member and call: a call alerts a member once, however often it is edited.
create table if not exists casting_alerts_sent (
  profile_id text not null references profiles (id) on delete cascade,
  call_id text not null,
  notified_at text not null,
  primary key (profile_id, call_id)
);
create index if not exists casting_alerts_sent_day on casting_alerts_sent (profile_id, notified_at);
