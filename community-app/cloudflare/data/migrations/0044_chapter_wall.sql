-- The chapter wall (switch chapter_wall; owner, Dec 14, 2026): a chapter's page shows its Room's wall, with posting,
-- replying and reacting for the chapter's members and coordinators and the Super Admin, pinning for its leads, a
-- read-only preview for guest-preview chapters, and every action on it in the audit log (src/modules/chapterWall.js).
-- No new tables: the wall is the Room's own posts, comments and reactions. The switch starts off; a missing row also
-- reads as off. Safe to run more than once.
insert or ignore into community_modules (id, enabled) values ('chapter_wall', 0);
