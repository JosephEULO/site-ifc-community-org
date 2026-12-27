import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));
export default defineConfig({
  resolve: { alias: [{ find: /^@\/assets\//, replacement: at('./assets/') }, { find: /^@\//, replacement: at('./src/') }] },
  test: { include: ['test/*.test.ts'], environment: 'node' },
});
