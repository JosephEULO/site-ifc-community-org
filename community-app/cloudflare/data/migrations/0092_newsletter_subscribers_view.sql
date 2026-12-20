-- NEWS-002: the website's newsletter subscribers in Super Admin, under Admin › Outreach › Newsletter (owner, Dec 20, 2026:
-- "Under Newsletter"). Switch newsletter_subscribers_view, off to start; the Worker also reads a MISSING row as off, so
-- deploying the Worker before this migration keeps today's panel and the two routes answer 404.
-- No table or column: the list is read live from the website's own database (FRONT_DB) and the community's
-- newsletter_subscribers; nothing is copied here.
insert or ignore into community_modules (id, enabled) values ('newsletter_subscribers_view', 0);
