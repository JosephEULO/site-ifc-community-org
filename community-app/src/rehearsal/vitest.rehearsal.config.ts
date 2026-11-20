/**
 * The switch rehearsal's plain-Node part (presenceRehearsal.node.test.ts): no jsdom, no app setup file.
 *   REHEARSAL_SEED=... VITE_DATA_URL=... npx vitest run --config src/rehearsal/vitest.rehearsal.config.ts
 */
import { defineConfig } from 'vitest/config';
import { fileURLToPath, URL } from 'node:url';

export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('..', import.meta.url)) } },
  test: { include: ['src/rehearsal/**/*.node.test.ts'], environment: 'node', root: fileURLToPath(new URL('../..', import.meta.url)) },
});
