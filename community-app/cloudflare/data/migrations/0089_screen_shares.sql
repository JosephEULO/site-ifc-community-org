-- messenger_screen_share (MSG-005; owner, Dec 22, 2026: "can we add screen sharing?"). Off until the Super Admin turns it on;
-- a missing row reads off (moduleGate.js SEEDED_OFF), so nothing below is read before this migration has run.
insert or ignore into community_modules (id, enabled) values ('messenger_screen_share', 0);

-- Who is sharing their screen in which call or meeting ('call:<id>' or 'meeting:<id>'). One row per room, so there can only be
-- one at a time, also when two people press together. The row goes when they stop. Nothing about what was shown is stored.
create table if not exists screen_shares (
  room text primary key,
  profile_id text not null references profiles (id) on delete cascade,
  share_id text not null,
  publish_session text,
  created_at text not null
);
create index if not exists screen_shares_profile on screen_shares (profile_id);
