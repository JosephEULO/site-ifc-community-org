-- beta_admin (the Pilot desk; REWARDS-001; docs/beta/BETA-PROGRAM.md build step 8). Its own table: who the team named
-- Tester of the Phase. The switch beta_admin starts off (a kit switch with no row reads off), so nothing here is read
-- until the Super Admin turns it on. Safe to run more than once.
--
-- One name per phase. Naming someone gives them one pending month of Collective+ through the rewards engine
-- (builder_rewards level 'tester_of_phase', once per member however many phases name them), which the Super Admin
-- approves like every other month. Taking a name back removes the row.
create table if not exists beta_testers_of_phase (
  phase_id text primary key check (phase_id in ('desktop', 'mobile', 'tablet', 'release_candidate')),
  profile_id text not null references profiles (id) on delete cascade,
  note text not null default '' check (length(note) <= 300),
  named_by text,
  named_at text not null
);
create index if not exists beta_testers_of_phase_profile on beta_testers_of_phase (profile_id);
