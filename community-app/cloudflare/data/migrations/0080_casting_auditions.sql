-- ifc auditions (Joey, Dec 13, 2026: "lets clone this into our own app for the Indie Film Collective", then "Community
-- module"): self-tapes, open-call dates, call rules and sides, the fair-play card (from the Actor's Bill of Rights) and a
-- review room, all added to Casting calls. Five features under the casting module, each with its own switch; all start
-- OFF (a missing row reads as off on the data service too). Turning one off hides it; nothing here is deleted.
-- Renumbered from 0052 (taken by 0052_founding_member_badge.sql) to 0080 on Dec 18, 2026 (AUD-001). Self-tapes are private
-- links on a short list of video hosts (owner: "Links first, uploads later"); real uploads are a later migration.
-- audition_tracker (the actor's own "My auditions" list) adds no table: it reads applications and audition_reviews.callback_at.

-- What a poster adds to their call. One row per call; deleting the call takes it with it.
create table if not exists casting_call_extras (
  call_id text primary key references casting_calls (id) on delete cascade,
  -- casting_open_window: the day the open call opens (YYYY-MM-DD). Before it, the call shows but takes no tapes.
  opens_on text,
  -- casting_rules_sides: the call's rules; an actor agrees to them before sending a tape.
  call_rules text not null default '',
  -- casting_fair_play: {"comp":[...],"rate":"","workCopy":"","credit":"","abor":true} (JSON).
  fair_play text,
  -- casting_self_tapes and casting_rules_sides, per role id: {"r1":{"tapeSeconds":30,"sides":"..."}} (JSON).
  role_extras text,
  updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- casting_self_tapes: what the actor confirmed when they sent a self-tape (the tape itself is the application's link).
create table if not exists application_tapes (
  application_id text primary key references applications (id) on delete cascade,
  slated integer not null default 0,
  adult integer not null default 0,
  agreed_rules integer not null default 0,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- casting_review_room: the poster's private rating and note, and a callback time the actor sees.
create table if not exists audition_reviews (
  application_id text primary key references applications (id) on delete cascade,
  stars integer not null default 0 check (stars between 0 and 5),
  note text not null default '',
  callback_at text,
  updated_by text,
  updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- One statement per switch, so test/pre-migration-switches.test.mjs can read each seed.
insert or ignore into community_modules (id, enabled) values ('casting_self_tapes', 0);
insert or ignore into community_modules (id, enabled) values ('casting_open_window', 0);
insert or ignore into community_modules (id, enabled) values ('casting_rules_sides', 0);
insert or ignore into community_modules (id, enabled) values ('casting_fair_play', 0);
insert or ignore into community_modules (id, enabled) values ('casting_review_room', 0);
insert or ignore into community_modules (id, enabled) values ('audition_tracker', 0);
