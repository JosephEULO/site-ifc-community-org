-- member_activity_timeline (ECO-001): who may see each member's activity timeline. One row per member who has chosen;
-- no row means only the member themselves sees it. The timeline itself is built from what is already on the site (posts,
-- projects, events), so this is the only table. Safe before the switch is on and safe to run twice.
create table if not exists member_activity_timeline_prefs (
  profile_id text primary key references profiles (id) on delete cascade,
  shown text not null default 'only_me' check (shown in ('only_me', 'members')),
  updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
