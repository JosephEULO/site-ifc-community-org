-- Green Rooms (switch green_rooms; src/modules/greenRooms.js). When someone becomes a member through a member's invite
-- link (a new referrals row), the inviter gets one Room of their own, "<inviter>'s Green Room", and everyone who joins
-- through their link is added to it automatically.
--   * The switch starts off; a missing row also reads as off. While it's off no Green Room is made and nobody is added.
--   * Turning it on (Admin > Modules) runs the backfill at once for the members invited before; the scheduled job
--     ('green-rooms', every 10 minutes) finishes any that are left. Both use the same rules as a new member.
--   * A Green Room is an ordinary group Room with the "Application only" visibility: everyone sees it, joining it takes a
--     request the inviter (its host and moderator) or a Super Admin approves.
insert or ignore into community_modules (id, enabled) values ('green_rooms', 0);

-- The member whose Green Room this is. One per member: the unique index keeps it so even when the room is in the trash,
-- so a trashed Green Room is never replaced by a second one.
alter table spaces add column green_room_of text references profiles (id) on delete set null;
create unique index if not exists spaces_green_room_of on spaces (green_room_of) where green_room_of is not null;

-- Each member added automatically, once. A member who leaves keeps their row, so the backfill and the job never add them
-- back.
create table if not exists green_room_auto_adds (
  space_id text not null references spaces (id) on delete cascade,
  profile_id text not null references profiles (id) on delete cascade,
  added_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key (space_id, profile_id)
);

-- Requests to join a Green Room, answered by its host or a Super Admin. One waiting request per member and room.
create table if not exists green_room_requests (
  id text primary key,
  space_id text not null references spaces (id) on delete cascade,
  profile_id text not null references profiles (id) on delete cascade,
  status text not null default 'waiting' check (status in ('waiting', 'accepted', 'declined', 'withdrawn')),
  message text,
  decided_by text references profiles (id) on delete set null,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  decided_at text
);
create unique index if not exists green_room_requests_waiting on green_room_requests (space_id, profile_id) where status = 'waiting';
create index if not exists green_room_requests_space on green_room_requests (space_id, status);
