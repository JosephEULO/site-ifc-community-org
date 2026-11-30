-- Engagement Tracker (Joey, Nov 30, 2026, from the member card app channel: "Allow the app to scan an Event Qr Code that will
-- feed into the Engagement Tracker Module in the Community ... The purpose is keep track of member engagment at inperson
-- events." and "The tracker Module captures the date, time, and location of where the scan was taken, and also how many people
-- the member share thier contact care through the member app. and who they met.").
-- Numbered after 0027 (Luminary badge), which is waiting to be pushed; it doesn't depend on it.

-- Each in-person event's check-in code: the random token printed in its QR code. Its host can swap it for a new one (the old
-- one stops working at once). The token only lets a signed-in member say they were there, so it is kept as it is (the host
-- needs to see and print it again).
create table if not exists event_checkin_codes (
  event_id text primary key references events (id) on delete cascade,
  token text not null,
  created_by text references profiles (id) on delete set null,
  created_at text not null,
  rotated_at text
);
create unique index if not exists event_checkin_codes_token on event_checkin_codes (token);

-- One check-in per member per event: when, how (the card app or the community site), and where the phone was, rounded to
-- about 100 metres, only when the member allowed it (both columns stay empty otherwise).
create table if not exists event_checkins (
  id text primary key,
  event_id text not null references events (id) on delete cascade,
  profile_id text not null references profiles (id) on delete cascade,
  checked_in_at text not null,
  source text not null check (source in ('card_app', 'site')),
  lat real,
  lng real,
  unique (event_id, profile_id)
);
create index if not exists event_checkins_profile on event_checkins (profile_id, checked_in_at);
create index if not exists event_checkins_time on event_checkins (checked_in_at);

-- A member shared their contact card through the card app: with another member (recipient_id) or with someone who isn't one
-- (only the name the member typed is kept, never their phone or email). At an event when the member was checked in to it.
-- client_ref is the card app's own id for the share, so a share sent twice (a retry) is saved once.
create table if not exists card_shares (
  id text primary key,
  sharer_id text not null references profiles (id) on delete cascade,
  recipient_id text references profiles (id) on delete set null,
  recipient_name text,
  event_id text references events (id) on delete set null,
  shared_at text not null,
  created_at text not null,
  client_ref text
);
create index if not exists card_shares_sharer on card_shares (sharer_id, shared_at);
create index if not exists card_shares_recipient on card_shares (recipient_id, shared_at);
create index if not exists card_shares_time on card_shares (shared_at);
create unique index if not exists card_shares_client_ref on card_shares (sharer_id, client_ref) where client_ref is not null;

-- A member's own choices: keep where they were when they check in (on unless they turn it off; no row means on), and
-- show their Engagement Card's numbers to other members on their profile (off unless they turn it on; no row means off).
create table if not exists engagement_settings (
  profile_id text primary key references profiles (id) on delete cascade,
  share_location integer not null default 1 check (share_location in (0, 1)),
  show_card integer not null default 0 check (show_card in (0, 1)),
  updated_at text not null
);

-- Switch engagement_tracker starts off; a missing row also reads as off.
insert or ignore into community_modules (id, enabled) values ('engagement_tracker', 0);
