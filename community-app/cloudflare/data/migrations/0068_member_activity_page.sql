-- Member activity page (ACT-001, owner: "everything gets logged on a member's record. I want a special page built for
-- this: a member's activity page with filters as buttons."). Switch member_activity_page, off to start; a missing row
-- reads as off (moduleGate.js SEEDED_OFF answers 404 module_off before this migration runs). Number 0068 is in the site
-- range 0001-0099 (renumbered from 0370; kit modules use 0100 and up). The page only reads records that already
-- exist: no new tables, no new columns, nothing new is tracked about members.
insert or ignore into community_modules (id, enabled) values ('member_activity_page', 0);

-- Read indexes so the page reads one member's records without scanning the whole table.
create index if not exists audit_log_subject on audit_log (target_id, created_at);
create index if not exists posts_author_newest on posts (author_id, created_at);
create index if not exists comments_author_newest on comments (author_id, created_at);
