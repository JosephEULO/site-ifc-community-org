-- availability_calendar (TALENT-001; docs/collective-plus/modules/14-availability-calendar). Its one table. The switch
-- availability_calendar starts off (a kit switch with no row reads off), so nothing here is read until the Super Admin
-- turns it on. It extends the Actors & Crew availability (talent_listings.availability: open, from, booked) with date
-- ranges a member marks as available or booked; it does not replace it.
--
-- One row is one range of whole days, both ends included, as the member's own calendar dates (YYYY-MM-DD). The data
-- service merges overlapping ranges of the same kind, lets Booked win where the two kinds overlap, and drops ranges that
-- have ended. Safe to run more than once.
create table if not exists availability_ranges (
  id text primary key,
  profile_id text not null references profiles (id) on delete cascade,
  starts_on text not null check (starts_on glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  ends_on text not null check (ends_on glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'), -- on or after starts_on: the data service checks it
  state text not null check (state in ('available', 'booked')),
  note text not null default '' check (length(note) <= 80),
  updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
create index if not exists availability_ranges_member on availability_ranges (profile_id, starts_on);
create index if not exists availability_ranges_dates on availability_ranges (state, starts_on, ends_on);
