-- Guide Skills and guide Memory (Joey, Dec 3, 2026: "What about giving the Ai instructions on how to act, its name,
-- personality, and skills. we would have to define that locally somehow, and keep memory locally too. so when we swtich
-- were not starting from scratch."). Name, instructions and personality are already on the guides table. These two add
-- the rest, kept on our site, so whichever AI answers starts from the same guide.
--
-- Two switches, each off to start; a missing row also reads as off (src/modules/guides.js):
--   guide_skills  the things a guide is especially good at, set in Admin, sent with every guide answer
--   guide_memory  short notes a guide keeps about a member from that member's own chats with it, sent with the next chat
-- Memory notes never hold health, money or private matters, are shown to the member on their guide chat, can be
-- cleared by them at any time, go when their account is deleted, and expire with the guide chats themselves.

insert or ignore into community_modules (id, enabled) values ('guide_skills', 0), ('guide_memory', 0);

-- Up to 12 short skill names, as a JSON list of strings.
alter table guides add column skills text not null default '[]';

create table if not exists guide_memories (
  id integer primary key autoincrement,
  guide_id text not null references guides (id) on delete cascade,
  profile_id text not null references profiles (id) on delete cascade,
  note text not null check (length(note) between 3 and 160),
  created_at text not null
);
create index if not exists guide_memories_member on guide_memories (profile_id, guide_id, created_at);
