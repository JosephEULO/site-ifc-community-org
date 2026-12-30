-- resource_booking (ECO-001): spaces and kits members share for others to book (a studio, an edit suite, a rehearsal room),
-- and the booking requests. No payments: nothing here stores a price, a fee or a deposit. Times are UTC ISO strings.
-- Safe before the switch is on and safe to run twice.
create table if not exists resource_booking_resources (
  id text primary key,
  owner_id text not null references profiles (id) on delete cascade,
  name text not null check (length(name) between 3 and 100),
  kind text not null check (kind in ('studio', 'edit_suite', 'rehearsal_room', 'sound_booth', 'screening_room', 'gear_kit', 'other')),
  area text not null check (length(area) between 2 and 80),
  capacity integer check (capacity is null or capacity between 1 and 500),
  description text not null default '' check (length(description) <= 1500),
  house_rules text not null default '' check (length(house_rules) <= 1000),
  usually_available text not null default '' check (length(usually_available) <= 300),
  min_notice_hours integer not null default 24 check (min_notice_hours between 0 and 336),
  max_hours integer not null default 8 check (max_hours between 1 and 72),
  status text not null default 'active' check (status in ('active', 'paused', 'archived', 'hidden')),
  hidden_reason text,
  -- The status it had before a moderator hid it, put back when it is shown again.
  hidden_from text,
  hidden_by text,
  hidden_at text,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
create index if not exists resource_booking_resources_status on resource_booking_resources (status, created_at);
create index if not exists resource_booking_resources_owner on resource_booking_resources (owner_id, created_at);
create table if not exists resource_booking_requests (
  id text primary key,
  resource_id text not null references resource_booking_resources (id) on delete cascade,
  requester_id text not null references profiles (id) on delete cascade,
  starts_at text not null,
  ends_at text not null, -- after starts_at (checked by the service)
  purpose text not null check (length(purpose) between 1 and 500),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'cancelled')),
  decided_note text not null default '' check (length(decided_note) <= 300),
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  decided_at text
);
create index if not exists resource_booking_requests_slots on resource_booking_requests (resource_id, status, starts_at);
create index if not exists resource_booking_requests_requester on resource_booking_requests (requester_id, starts_at);
