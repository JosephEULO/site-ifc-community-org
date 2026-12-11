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

-- One check-in per member per event: when, and how (the card app or the community site). No location is kept (Joey, Nov
-- 30: "Remove location tracking All together").
create table if not exists event_checkins (
  id text primary key,
  event_id text not null references events (id) on delete cascade,
  profile_id text not null references profiles (id) on delete cascade,
  checked_in_at text not null,
  source text not null check (source in ('card_app', 'site')),
  unique (event_id, profile_id)
);
create index if not exists event_checkins_profile on event_checkins (profile_id, checked_in_at);
create index if not exists event_checkins_time on event_checkins (checked_in_at);

-- A member shared their contact card through the card app: with another member (recipient_id), or with someone who isn't
-- one. For them, the name the member typed, or, when they filled out the card's form, their name, email and role (Joey, Nov
-- 30: "If they share a card and the person filled out the form, we get thier name, email and role"); never a phone number.
-- Someone who later joins with that email shows with a green check; a share to a member, with a gold star (worked out when
-- read, from recipient_id and the profile with that email). At an event when the member was checked in to it. client_ref is
-- the card app's own id for the share, so a share sent twice (a retry) is saved once.
create table if not exists card_shares (
  id text primary key,
  sharer_id text not null references profiles (id) on delete cascade,
  recipient_id text references profiles (id) on delete set null,
  recipient_name text,
  recipient_email text,
  recipient_role text,
  -- The member whose account has the form's email (Code check H1 / Governor M1). Kept apart from recipient_id so the
  -- sharer never learns which member owns an email they typed; only the Super Admin and the totals use it.
  matched_member_id text references profiles (id) on delete set null,
  event_id text references events (id) on delete set null,
  shared_at text not null,
  created_at text not null,
  client_ref text
);
create index if not exists card_shares_sharer on card_shares (sharer_id, shared_at);
create index if not exists card_shares_recipient on card_shares (recipient_id, shared_at);
create index if not exists card_shares_time on card_shares (shared_at);
create unique index if not exists card_shares_client_ref on card_shares (sharer_id, client_ref) where client_ref is not null;
create index if not exists card_shares_email on card_shares (recipient_email) where recipient_email is not null;
create index if not exists card_shares_matched on card_shares (matched_member_id) where matched_member_id is not null;

-- A member's own choice: show their Engagement Card's numbers to other members on their profile (off unless they turn it
-- on; no row means off).
create table if not exists engagement_settings (
  profile_id text primary key references profiles (id) on delete cascade,
  show_card integer not null default 0 check (show_card in (0, 1)),
  updated_at text not null
);

-- Switch engagement_tracker starts off; a missing row also reads as off.
insert or ignore into community_modules (id, enabled) values ('engagement_tracker', 0);
