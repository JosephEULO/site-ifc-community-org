-- Member actions (MEM-001, owner decisions 2026-12-19): the Super Admin can hibernate, suspend or delete a member from
-- Admin › Members, and the always-on AI Moderator can apply the lighter sanctions itself. Switch member_actions, off to
-- start; a missing row reads as off (moduleGate.js SEEDED_OFF), so nothing changes before or after this migration until
-- the Super Admin turns it on. Number 0069, in the site range 0001–0099: member_actions extends the existing site (module kit rule 2; 0080 auditions did the same).
insert or ignore into community_modules (id, enabled) values ('member_actions', 0);

-- One row per member whose visibility member_actions changed. hid_profile = 1 when member_actions set
-- profiles.trashed_at (the shared "removed from the community" rule), so Wake and Lift clear only what it set.
create table if not exists member_status (
  profile_id text primary key references profiles (id) on delete cascade,
  state text not null check (state in ('hibernated', 'suspended')),
  sanction_id text,
  hid_profile integer not null default 0 check (hid_profile in (0, 1)),
  acted_by text references profiles (id) on delete set null,
  acted_by_ai integer not null default 0 check (acted_by_ai in (0, 1)),
  acted_at text not null
);

-- Sanctions, by level: 1 reminder (not a sanction, kept only so the AI's reminders can be counted), 2 formal warning,
-- 3 timed suspension (7 days, 30 on a repeat; lifts by itself at ends_at), 4 immediate hold pending review,
-- 5 removal (Delete). status: active, lifted, expired, proposed (the AI asked a person to confirm), rejected,
-- pending_confirm (a Super Admin target waits for a second Super Admin), overturned (an appeal won).
create table if not exists member_sanctions (
  id text primary key,
  profile_id text not null references profiles (id) on delete cascade,
  level integer not null check (level between 1 and 5),
  reason_key text not null,
  note text,
  status text not null check (status in ('active', 'lifted', 'expired', 'proposed', 'rejected', 'pending_confirm', 'overturned')),
  applied_by text references profiles (id) on delete set null,
  applied_by_ai integer not null default 0 check (applied_by_ai in (0, 1)),
  days integer,
  created_at text not null,
  starts_at text,
  ends_at text,
  appeal_until text,
  -- The emailed appeal link (a suspended member can't sign in): only the SHA-256 of its random token is kept, it works
  -- until appeal_until (14 days) and it is cleared once the appeal is filed (one appeal per sanction).
  appeal_token_hash text,
  closed_at text,
  closed_by text references profiles (id) on delete set null
);
create index if not exists member_sanctions_member on member_sanctions (profile_id, created_at);
create index if not exists member_sanctions_open on member_sanctions (status, ends_at);

create table if not exists sanction_appeals (
  id text primary key,
  sanction_id text not null references member_sanctions (id) on delete cascade,
  profile_id text not null references profiles (id) on delete cascade,
  message text not null,
  filed_by text references profiles (id) on delete set null,
  created_at text not null,
  decided_by text references profiles (id) on delete set null,
  decided_at text,
  outcome text check (outcome is null or outcome in ('upheld', 'overturned'))
);
create unique index if not exists sanction_appeals_one on sanction_appeals (sanction_id);

-- A deleted member's credit on someone else's project: the name only, as plain text, with nothing pointing to the
-- deleted account (owner, 2026-12-19: credits keep the member's name).
create table if not exists project_former_credits (
  id integer primary key autoincrement,
  project_id text not null references projects (id) on delete cascade,
  name text not null,
  role text not null default '',
  joined_at text
);
create index if not exists project_former_credits_project on project_former_credits (project_id);

-- The three member emails wait for the owner's approval of their text: nothing is sent while approved = 0.
create table if not exists member_action_emails (
  template text primary key check (template in ('member_hibernated', 'member_suspended', 'member_deleted')),
  approved integer not null default 0 check (approved in (0, 1)),
  approved_by text references profiles (id) on delete set null,
  approved_at text
);
insert or ignore into member_action_emails (template, approved) values ('member_hibernated', 0), ('member_suspended', 0), ('member_deleted', 0);
