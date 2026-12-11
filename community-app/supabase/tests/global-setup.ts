import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

/** Rebuilds the test database from the migrations before the access-rule tests run. */
export default function setup() {
  if (!process.env.DATABASE_URL) {
    throw new Error('Set DATABASE_URL to a PostgreSQL server (without a database name), e.g. postgresql://postgres:postgres@127.0.0.1:5432. See supabase/README.md.');
  }
  // Against `supabase start`, the CLI has already applied the migrations to its own database.
  if (process.env.SKIP_APPLY === '1') return;
  execFileSync(join(import.meta.dirname, 'apply.sh'), [process.env.TEST_DB ?? 'ifc_test'], { env: process.env, stdio: 'inherit' });
}
