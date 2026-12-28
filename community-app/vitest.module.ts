/**
 * The Vitest project every kit module uses (KIT-001): modules/<id>/vitest.config.ts is one line,
 * `export default moduleProject(import.meta.url)`. The root config (vite.config.ts) finds each module's file by itself,
 * so `pnpm test` runs every module's unit and screen tests, each as its own project named after the module;
 * `pnpm test --project <id>` runs one module alone.
 *
 * Same set-up as the app's own tests: jsdom, the '@' alias, React, src/test/setup.ts.
 */
import { defineProject } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { basename, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const app = dirname(fileURLToPath(import.meta.url));

export function moduleProject(configUrl: string) {
  const dir = dirname(fileURLToPath(configUrl));
  const name = basename(dir).replace(/^_/, '');
  return defineProject({
    root: dir,
    plugins: [react()],
    resolve: { alias: { '@': `${app}/src` } },
    define: { __PREVIEW_BUILD__: 'false', __BUILD_INFO__: JSON.stringify({ env: 'test', version: '', commit: '', builtAt: '' }) },
    test: {
      name,
      include: ['tests/unit/**/*.test.{ts,tsx}', 'tests/ui/**/*.test.{ts,tsx}'],
      environment: 'jsdom',
      globals: true,
      setupFiles: [`${app}/src/test/setup.ts`],
      css: false,
    },
  });
}
