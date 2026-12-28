-- Super Admin "View as" a member level (Joey, Nov 28, 2026: view the site as each member level, "Yes, all five").
-- No new tables: the site sends X-View-As and the Worker answers as that tier, refusing changes. The switch starts off
-- (the Worker also reads a missing row as off). Numbered after 0016-0019 (on the staging data line) and 0020 (job images), which are
-- waiting to be pushed; it doesn't depend on them.
insert or ignore into community_modules (id, enabled) values ('view_as', 0);
