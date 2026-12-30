-- creative_coffee (ECO-001): members who opted in to be paired at random for a short coffee chat, the rounds the Super
-- Admin starts, and the pairs (or a trio when the count is odd) each round made. Safe before the switch is on and safe to
-- run twice.
create table if not exists creative_coffee_members (
  profile_id text primary key references profiles (id) on delete cascade,
  how text not null default 'either' check (how in ('video', 'in_person', 'either')),
  area text not null default '' check (length(area) <= 80),
  about text not null default '' check (length(about) <= 300),
  paused integer not null default 0 check (paused in (0, 1)),
  joined_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
create table if not exists creative_coffee_rounds (
  id text primary key,
  starts_on text not null,
  ends_on text not null check (ends_on >= starts_on),
  status text not null default 'open' check (status in ('open', 'closed')),
  unpaired integer not null default 0,
  created_by text,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  closed_at text
);
-- At most one open round at a time.
create unique index if not exists creative_coffee_rounds_one_open on creative_coffee_rounds (status) where status = 'open';
create table if not exists creative_coffee_pairs (
  id text primary key,
  round_id text not null references creative_coffee_rounds (id) on delete cascade,
  a_id text not null references profiles (id) on delete cascade,
  b_id text not null references profiles (id) on delete cascade,
  c_id text references profiles (id) on delete cascade,
  a_mark text check (a_mark in ('met', 'missed')),
  b_mark text check (b_mark in ('met', 'missed')),
  c_mark text check (c_mark in ('met', 'missed'))
);
create index if not exists creative_coffee_pairs_round on creative_coffee_pairs (round_id);
create index if not exists creative_coffee_pairs_a on creative_coffee_pairs (a_id);
create index if not exists creative_coffee_pairs_b on creative_coffee_pairs (b_id);
create index if not exists creative_coffee_pairs_c on creative_coffee_pairs (c_id);
