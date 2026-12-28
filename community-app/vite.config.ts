/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { fileURLToPath, URL } from 'node:url';
import { execSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

/**
 * What the build indicator at the bottom of the menu shows (Joey, 2026-11-15): which site, the version, the commit and
 * when it was built. Cloudflare Pages and GitHub pass the commit and branch; a local build asks git. VITE_SITE_ENV can
 * name the site outright (preview, staging, live).
 */
function buildInfo(mode: string) {
  const sh = (cmd: string) => { try { return execSync(cmd, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return ''; } };
  const commit = process.env.CF_PAGES_COMMIT_SHA || process.env.GITHUB_SHA || sh('git rev-parse HEAD');
  const branch = process.env.CF_PAGES_BRANCH || process.env.GITHUB_REF_NAME || sh('git rev-parse --abbrev-ref HEAD');
  const env = process.env.VITE_SITE_ENV
    || (mode === 'preview' ? 'preview' : process.env.CF_PAGES ? (branch === 'main' ? 'live' : 'staging') : mode === 'test' ? 'test' : 'development');
  const version = (JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version?: string }).version ?? '';
  return { env, version, commit: commit.slice(0, 7), builtAt: new Date().toISOString() };
}

/**
 * Each kit module's own Vitest project (KIT-001): modules/<folder>/vitest.config.ts, found here so nobody has to add a
 * module by hand. modules/_template is only a starting point and is skipped.
 */
function moduleProjects(): string[] {
  const dir = fileURLToPath(new URL('./modules', import.meta.url));
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f !== '_template' && existsSync(`${dir}/${f}/vitest.config.ts`)).sort().map((f) => `modules/${f}/vitest.config.ts`);
}

// `--mode preview` produces one self-contained HTML file (in-memory routing) for a
// private review page. It is not a production deployment.
export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss(), ...(mode === 'preview' ? [viteSingleFile()] : [])],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  define: { __PREVIEW_BUILD__: JSON.stringify(mode === 'preview'), __BUILD_INFO__: JSON.stringify(buildInfo(mode)) },
  build: { outDir: mode === 'preview' ? 'dist-preview' : 'dist' },
  test: {
    // The database tests have their own config (vitest.db.config.ts).
    projects: [
      {
        extends: true,
        test: { name: 'app', include: ['src/**/*.test.{ts,tsx}'], environment: 'jsdom', globals: true, setupFiles: ['./src/test/setup.ts'], css: false },
      },
      {
        // The Edge Functions' plain TypeScript parts (supabase/functions/_shared), in Node like Deno's Web APIs.
        extends: true,
        test: { name: 'edge-functions', include: ['supabase/functions/**/*.test.ts'], environment: 'node' },
      },
      {
        // The separate Super Admin site (superadmin/), in a browser-like page.
        extends: true,
        test: { name: 'superadmin', include: ['superadmin/**/*.test.{ts,tsx}'], environment: 'jsdom', globals: true, setupFiles: ['./superadmin/src/test-setup.ts'], css: false },
      },
      {
        // The Cloudflare Workers (cloudflare/), with their bindings faked, in Node.
        extends: true,
        test: { name: 'cloudflare', include: ['cloudflare/**/*.test.ts'], environment: 'node' },
      },
      ...moduleProjects(),
    ],
  },
}));
