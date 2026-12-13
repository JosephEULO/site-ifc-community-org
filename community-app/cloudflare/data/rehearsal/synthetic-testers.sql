-- DEV-PROD-001 Phase 2 (rehearsal): synthetic testers for the walk-through, on ifc-community-rehearsal only.
-- Run by .github/workflows/prepare-d1-rehearsal.yml (scripts/backup/d1-prepare-rehearsal.sh): neutralize-outboxes.sql,
-- then synthetic-testers.sql. By hand: wrangler d1 execute ifc-community-rehearsal --remote --file <this file>
-- Addresses are @rehearsal.test: the rehearsal Worker writes their sign-in codes to its log (REHEARSAL_SIGNIN_CODE_DOMAIN)
-- and emails nobody. Read a code with:
--   npx wrangler tail ifc-data-rehearsal --format pretty --search rehearsal-sign-in-code
-- They are ordinary rows; delete them with the rehearsal database when it goes. Ids are fixed so re-running is safe.
insert or ignore into profiles (id, email, display_name, handle, platform_role, tier, location) values
  ('a0000000-0000-4000-8000-00000000a001', 'admin@rehearsal.test',  'Rehearsal Admin',  'rehearsaladmin',  'super_admin', 'studio',    ''),
  ('a0000000-0000-4000-8000-00000000a002', 'member@rehearsal.test', 'Rehearsal Member', 'rehearsalmember', 'member',      'community', ''),
  ('a0000000-0000-4000-8000-00000000a003', 'talent@rehearsal.test', 'Rehearsal Talent', 'rehearsaltalent', 'member',      'talent',    '');
insert or ignore into account_settings (profile_id) values
  ('a0000000-0000-4000-8000-00000000a001'),
  ('a0000000-0000-4000-8000-00000000a002'),
  ('a0000000-0000-4000-8000-00000000a003');
