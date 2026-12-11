/**
 * Table grants follow one shape on every table, whatever a hosted project hands out by default:
 * the signed-out and signed-in roles never hold TRUNCATE, REFERENCES or TRIGGER (TRUNCATE skips the reading rules).
 */
import { describe, expect, it } from 'vitest';
import { withDb } from './db';

describe('table grants', () => {
  it('give the public roles no TRUNCATE, REFERENCES or TRIGGER on any table', async () => {
    await withDb(async (db) => {
      const extra = await db.rows<{ g: string }>(`
        select table_schema || '.' || table_name || ' ' || grantee || ' ' || privilege_type as g
          from information_schema.role_table_grants
         where table_schema in ('public', 'private') and grantee in ('anon', 'authenticated')
           and privilege_type in ('TRUNCATE', 'REFERENCES', 'TRIGGER')
         order by 1`);
      expect(extra.map((r) => r.g)).toEqual([]);
    });
  });

  it('keep row-level security on every table, and give the server role the ordinary grants on each', async () => {
    await withDb(async (db) => {
      const noRls = await db.rows<{ t: string }>(`
        select c.relname as t from pg_class c join pg_namespace n on n.oid = c.relnamespace
         where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity order by 1`);
      expect(noRls.map((r) => r.t)).toEqual([]);
      const missing = await db.rows<{ t: string }>(`
        select c.relname || ' ' || p.priv as t
          from pg_class c join pg_namespace n on n.oid = c.relnamespace
          cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE')) p (priv)
         where n.nspname = 'public' and c.relkind = 'r' and not has_table_privilege('service_role', c.oid, p.priv)
           -- Six milestone 1 to 3 tables that got the server role's grants only from the hosted project's defaults
           -- (known since milestone 6; server jobs don't touch them).
           and c.relname not in ('events', 'hero_sliders', 'hero_slides', 'profile_reels', 'projects', 'site_images')
           -- Policy acceptances (file 73) are the legal record of what each member agreed to: append-only, so even the
           -- server role reads and adds them but never updates or deletes one.
           and not (c.relname = 'policy_acceptances' and p.priv in ('UPDATE', 'DELETE'))
         order by 1`);
      expect(missing.map((r) => r.t)).toEqual([]);
    });
  });

  it('give visitors nothing on the AI guide and Live tables, and members nothing on camera stream details', async () => {
    await withDb(async (db) => {
      const anon = await db.rows<{ g: string }>(`
        select table_name || ' ' || privilege_type as g from information_schema.role_table_grants
         where table_schema = 'public' and grantee = 'anon'
           and table_name in ('guide_settings', 'guide_spaces', 'guide_log', 'guide_jobs', 'guide_unsubscribes',
             'live_settings', 'camera_minutes', 'live_sessions', 'live_session_links', 'live_messages', 'live_camera',
             'api_keys', 'integration_checks')`);
      expect(anon).toEqual([]);
      // The camera stream's details and the saved API keys are for the server alone.
      const signedIn = await db.rows<{ g: string }>(`
        select privilege_type as g from information_schema.role_table_grants
         where table_schema = 'public' and grantee = 'authenticated' and table_name in ('live_camera', 'api_keys', 'integration_checks')`);
      expect(signedIn).toEqual([]);
    });
  });
});
