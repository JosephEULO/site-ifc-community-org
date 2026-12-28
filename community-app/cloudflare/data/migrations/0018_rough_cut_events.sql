-- Rough Cuts Events (Joey, Nov 28, 2026: "allow the super admin to create Rough Cut Events, and add films to in the event
-- that will appear in Rough Cuts Section"; "Members can signup and add thier films to that event. that the super admin will
-- aprove"; "Use the rough cut signup flow from before...with the feedback").
-- A Super Admin makes an event (a screening night). Members send one of their Rough Cuts shared with Insight (the
-- "Share a rough cut" form, with its feedback categories and questions). The Super Admin approves or declines each
-- entry; approved films make the event's lineup, in the order the Super Admin sets. Members can withdraw their own entry.
-- Nothing is deleted when an event ends: the Super Admin archives it. The switch starts off (a missing row reads as off).
create table if not exists rough_cut_events (
  id text primary key,
  title text not null check (length(trim(title)) between 3 and 120),
  description text not null default '' check (length(description) <= 2000),
  starts_at text not null,
  place text not null default '' check (length(place) <= 200),
  submissions_close_at text,
  slots integer not null default 6 check (slots between 1 and 50),
  max_minutes integer check (max_minutes is null or max_minutes between 1 and 300),
  cover_url text check (cover_url is null or length(cover_url) <= 500),
  status text not null default 'draft' check (status in ('draft', 'open', 'closed', 'archived')),
  created_by text references profiles (id) on delete set null,
  created_at text not null,
  updated_at text not null
);
create index if not exists rough_cut_events_by_start on rough_cut_events (status, starts_at);

create table if not exists rough_cut_event_entries (
  id text primary key,
  event_id text not null references rough_cut_events (id) on delete cascade,
  film_id text not null references films (id) on delete cascade,
  member_id text not null references profiles (id) on delete cascade,
  status text not null default 'waiting' check (status in ('waiting', 'approved', 'declined', 'withdrawn')),
  host_note text not null default '' check (length(host_note) <= 500),
  position integer,
  created_at text not null,
  decided_at text,
  decided_by text references profiles (id) on delete set null,
  constraint one_entry_per_film unique (event_id, film_id)
);
-- One film in play per member per event (waiting or in the lineup). A declined or withdrawn entry frees the place.
create unique index if not exists rough_cut_event_entries_one_per_member on rough_cut_event_entries (event_id, member_id)
  where status in ('waiting', 'approved');
create index if not exists rough_cut_event_entries_by_event on rough_cut_event_entries (event_id, status, position);

insert or ignore into community_modules (id, enabled) values ('rough_cut_events', 0);
