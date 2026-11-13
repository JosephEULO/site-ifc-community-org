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

});
