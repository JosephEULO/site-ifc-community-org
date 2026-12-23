-- Film Resources (FRES-001; owner, Dec 23, 2026: "Lets build this out New, and very useful to filmmakers"): locations to
-- shoot, gear, studios, festivals, film offices, grants, classes, meetup spots and deals, listed by members and the team.
-- Off until the Super Admin turns it on. A listing holds a city or a state, never a street address.
create table if not exists film_resources (
  id text primary key,
  kind text not null check (kind in ('location', 'gear', 'studio', 'festival', 'film_office', 'grant', 'class', 'meetup', 'deal')),
  title text not null check (length(trim(title)) between 2 and 120),
  details text not null default '' check (length(details) <= 1500),
  price text not null default '' check (length(price) <= 80),
  link text not null default '' check (link = '' or (length(link) <= 500 and link like 'https://%')),
  -- How far it reaches: one city, a whole state, or everyone (a festival or a grant open to all, something online).
  reach text not null check (reach in ('city', 'state', 'everyone')),
  place text not null default '' check (length(place) <= 120),
  city text not null default '',
  region text not null default '',
  -- YYYY-MM-DD, or empty. A listing past its deadline leaves the page by itself.
  deadline text not null default '' check (deadline = '' or deadline glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'archived')),
  -- Empty for a listing the team added for everyone.
  owner_id text references profiles (id) on delete cascade,
  decided_by text references profiles (id) on delete set null,
  created_at text not null,
  updated_at text not null
);
create index if not exists film_resources_shown on film_resources (status, kind, region);
create index if not exists film_resources_owner on film_resources (owner_id, status);
