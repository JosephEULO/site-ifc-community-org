-- beta_to_test (Pilot HQ › To test; PILOT-HQ-001; docs/beta/BETA-PROGRAM.md build step 4). Its own two tables. The switch
-- beta_to_test starts off (a kit switch with no row reads off), so nothing here is read until the Super Admin turns it on.
--
-- An item is one thing to try in one testing phase. A result is one member's answer for one item on one kind of device:
-- It works, Found a problem (with an optional note) or Skip. A member answers once per item and device and can change
-- the answer. Safe to run more than once.
create table if not exists beta_to_test_items (
  id text primary key,
  phase_id text not null check (phase_id in ('desktop', 'mobile', 'tablet', 'release_candidate')),
  position integer not null default 0,
  title text not null check (length(trim(title)) between 1 and 120),
  steps text not null default '' check (length(steps) <= 1200),
  -- Where on the site to start: a path inside the community (starts with /), or null.
  link text check (link is null or (substr(link, 1, 1) = '/' and substr(link, 2, 1) <> '/' and length(link) <= 200)),
  created_by text,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_by text,
  updated_at text,
  retired_by text,
  retired_at text
);
create index if not exists beta_to_test_items_phase on beta_to_test_items (phase_id, position);

create table if not exists beta_to_test_results (
  item_id text not null references beta_to_test_items (id) on delete cascade,
  profile_id text not null references profiles (id) on delete cascade,
  device text not null check (device in ('desktop', 'tablet', 'mobile')),
  answer text not null check (answer in ('works', 'problem', 'skip')),
  note text not null default '' check (length(note) <= 1000),
  first_done_at text,
  answered_at text not null,
  primary key (item_id, profile_id, device)
);
create index if not exists beta_to_test_results_member on beta_to_test_results (profile_id, device);

-- Phase 1 (Desktop, Jan 1 to Jan 31): every main part of the community on a computer. A starting list the Super Admin can
-- change, add to or retire from Pilot HQ before and during the phase.
insert or ignore into beta_to_test_items (id, phase_id, position, title, steps, link) values
  ('desktop-sign-in', 'desktop', 10, 'Sign out and sign in again', 'Sign out from the menu, then sign in again the way you usually do: an emailed code, Google, Facebook, Apple or a passkey.', '/sign-in'),
  ('desktop-profile', 'desktop', 20, 'Edit your profile and add a link', 'Open Edit profile, change something small, add a link under Links (your website or a social page), save, and check your profile shows it.', '/me/edit'),
  ('desktop-post', 'desktop', 30, 'Post on Home', 'Write a short post on Home, add a photo if you like, then edit it once.', '/'),
  ('desktop-comment', 'desktop', 40, 'Comment and react', 'Comment on another member''s post and add a reaction.', '/'),
  ('desktop-rooms', 'desktop', 50, 'Join a Room and say hello', 'Open Rooms, join one that fits you and post a hello in it.', '/spaces'),
  ('desktop-events', 'desktop', 60, 'RSVP to an event', 'Open Events, pick one and answer Going. Then change your answer.', '/events'),
  ('desktop-projects', 'desktop', 70, 'Open a project, or add yours', 'Open Projects and look at one. If you have a project, add it with a poster and a logline.', '/projects'),
  ('desktop-members', 'desktop', 80, 'Find a member', 'Find someone by name or role in Members or Search, and open their profile.', '/members'),
  ('desktop-messages', 'desktop', 90, 'Send a message', 'Send a message to a member you know and check that it arrives.', '/messages'),
  ('desktop-notifications', 'desktop', 100, 'Open a notification', 'Open Notifications and tap one. Check it takes you to the right place.', '/notifications'),
  ('desktop-settings', 'desktop', 110, 'Change a setting', 'In Settings, change your language or look, then change it back.', '/settings'),
  ('desktop-feedback', 'desktop', 120, 'Send a bug report or an idea', 'Use Report a bug or Suggest a feature once, even for something small.', '/report-bug'),
  ('desktop-install', 'desktop', 130, 'Install the app on your computer', 'In Chrome or Edge, use Install in the address bar, open the installed app and sign in.', null);
