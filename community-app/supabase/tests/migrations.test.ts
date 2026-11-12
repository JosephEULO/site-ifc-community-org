/** Every migration has an undo step that leaves nothing behind, and applying again works. */
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { describe, expect, it } from 'vitest';
import { DATABASE_URL, TEST_DB } from './db';

const root = join(import.meta.dirname, '..');
// Named after TEST_DB, so parallel runs on one server don't clash.
const ROUNDTRIP_DB = `${TEST_DB}_roundtrip`;
const migrations = readdirSync(join(root, 'migrations')).filter((f) => f.endsWith('.sql')).sort();

describe('migrations', () => {
  it('are numbered, and each one has an undo file', () => {
    expect(migrations.length).toBeGreaterThan(0);
    for (const m of migrations) {
      expect(m).toMatch(/^\d{14}_[a-z0-9_]+\.sql$/);
      expect(readdirSync(join(root, 'rollbacks'))).toContain(m.replace(/\.sql$/, '.down.sql'));
    }
  });

  it('undo cleanly in reverse order and apply again', async () => {
    execFileSync(join(root, 'tests/apply.sh'), [ROUNDTRIP_DB], { env: process.env, stdio: 'pipe' });
    const client = new pg.Client({ connectionString: `${DATABASE_URL}/${ROUNDTRIP_DB}` });
    await client.connect();
    try {
      for (const m of [...migrations].reverse()) await client.query(readFileSync(join(root, 'rollbacks', m.replace(/\.sql$/, '.down.sql')), 'utf8'));
      const left = await client.query("select tablename from pg_tables where schemaname = 'public'");
      expect(left.rows).toEqual([]);
      for (const m of migrations) await client.query(readFileSync(join(root, 'migrations', m), 'utf8'));
      const roles = await client.query('select count(*)::int as n from public.roles');
      expect(roles.rows[0].n).toBeGreaterThan(40);
    } finally {
      await client.end();
    }
  });
});
