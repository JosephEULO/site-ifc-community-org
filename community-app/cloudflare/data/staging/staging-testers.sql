-- Staging demo testers (since 2026-12-14), for ifc-community-staging-demo ONLY: the staging test site's database, which
-- holds demo rows and never member data. Load after the migrations and tools/seed-reference (RELEASE.md, "Staging data"):
--   npx wrangler d1 execute ifc-community-staging-demo --remote --env staging --file staging/staging-testers.sql
-- Addresses are @staging.test: staging sends nothing (OUTBOUND "off") and writes their sign-in codes to its log
-- (REHEARSAL_SIGNIN_CODE_DOMAIN). Read a code with:
--   npx wrangler tail ifc-data-staging --format pretty --search rehearsal-sign-in-code
-- Ids are fixed, so loading it again changes nothing.
insert or ignore into profiles (id, email, display_name, handle, platform_role, tier, location) values
  ('5a000000-0000-4000-8000-00000000a001', 'admin@staging.test',  'Staging Admin',  'stagingadmin',  'super_admin', 'studio',    ''),
  ('5a000000-0000-4000-8000-00000000a002', 'member@staging.test', 'Staging Member', 'stagingmember', 'member',      'community', ''),
  ('5a000000-0000-4000-8000-00000000a003', 'talent@staging.test', 'Staging Talent', 'stagingtalent', 'member',      'talent',    '');
insert or ignore into account_settings (profile_id) values
  ('5a000000-0000-4000-8000-00000000a001'),
  ('5a000000-0000-4000-8000-00000000a002'),
  ('5a000000-0000-4000-8000-00000000a003');
