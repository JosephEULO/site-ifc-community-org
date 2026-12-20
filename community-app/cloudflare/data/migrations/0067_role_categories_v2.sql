-- ROLES-002: five more role categories (owner, Dec 20, 2026: "fans of film, sponsors and such"; chosen: Film Lover,
-- Sponsor, Supporter, Industry, Learning) behind the switch role_categories_v2. The switch starts off (R-001): its row is
-- seeded off here, and a missing row also reads off (src/roleCategoriesV2.js).
-- No role rows here: role_categories and roles are reference rows that a fresh database gets from tools/seed-reference or
-- the data move (both need those tables empty). The five categories and their 20 roles are added (insert or ignore)
-- when the Super Admin turns the switch on (admin.js setCommunityModule, roleCategoriesV2.js roleRowsStatements). No new
-- table or column. Safe to run more than once.
insert or ignore into community_modules (id, enabled) values ('role_categories_v2', 0);
