-- Guided tour and link descriptions (owner, Dec 2026; src/modules/tour.js). Two switches, both off to start:
-- guided_tour walks a new member through the community stop by stop (after the welcome steps), and link_hints shows a
-- short description of where each main menu link goes. member_tour keeps each member's place in the tour, when they
-- finished or skipped it, and whether they want the tour and the link descriptions shown (Settings). The Super Admin's
-- welcome funnel counts members with finished_at set.
insert or ignore into community_modules (id, enabled) values ('guided_tour', 0);
insert or ignore into community_modules (id, enabled) values ('link_hints', 0);

create table if not exists member_tour (
  profile_id text primary key references profiles (id) on delete cascade,
  step integer not null default 0 check (step between 0 and 20),
  finished_at text,
  skipped_at text,
  show_tour integer not null default 1 check (show_tour in (0, 1)),
  show_hints integer not null default 1 check (show_hints in (0, 1)),
  updated_at text not null
);
