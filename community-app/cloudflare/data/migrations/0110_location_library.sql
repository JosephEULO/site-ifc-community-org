-- location_library (ECO-001): places members can film at, shared with other members, and who saved which. Safe before the
-- switch is on and safe to run twice. Only an area (city or neighbourhood) is kept, never a street address.
create table if not exists location_library_places (
  id text primary key,
  owner_id text not null references profiles (id) on delete cascade,
  name text not null check (length(name) between 3 and 100),
  kind text not null check (kind in ('house', 'apartment', 'office', 'restaurant_bar', 'shop', 'warehouse', 'outdoor', 'street', 'studio', 'school', 'church', 'vehicle', 'other')),
  area text not null check (length(area) between 2 and 80),
  description text not null default '' check (length(description) <= 1500),
  features text not null default '[]' check (json_valid(features)),
  access_notes text not null default '' check (length(access_notes) <= 500),
  permit_notes text not null default '' check (length(permit_notes) <= 500),
  status text not null default 'live' check (status in ('live', 'archived', 'hidden')),
  hidden_reason text,
  -- The status it had before a moderator hid it, put back when it is shown again.
  hidden_from text,
  hidden_by text,
  hidden_at text,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
create index if not exists location_library_places_live on location_library_places (status, created_at);
create index if not exists location_library_places_owner on location_library_places (owner_id, created_at);
create table if not exists location_library_saves (
  profile_id text not null references profiles (id) on delete cascade,
  place_id text not null references location_library_places (id) on delete cascade,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key (profile_id, place_id)
);
create index if not exists location_library_saves_place on location_library_saves (place_id);
