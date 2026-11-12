import { defineConfig } from 'vitest/config';

/** Database access-rule tests: plain Node, one PostgreSQL server, run one file at a time. */
export default defineConfig({
  test: {
    include: ['supabase/tests/**/*.test.ts'],
    environment: 'node',
    globalSetup: ['supabase/tests/global-setup.ts'],
    fileParallelism: false,
    testTimeout: 30_000,
  },
});
