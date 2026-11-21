import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { fileURLToPath } from 'node:url';

// Where the Worker and the sample seed live. In the shared folder they sit beside app/;
// in the repo set CHALLENGES_WORKER_DIR / CHALLENGES_SEED_DIR (see README).
const dir = (env: string | undefined, rel: string) => env || fileURLToPath(new URL(rel, import.meta.url));
const WORKER = dir(process.env.CHALLENGES_WORKER_DIR, '../worker');
const SEED = dir(process.env.CHALLENGES_SEED_DIR, '../seed');

// `vite build` makes the real site for Cloudflare Pages (talks to /api on the same host).
// `vite build --mode preview` makes one self-contained page with the real API rules running
// in the browser on sample data, for the claude.ai preview.
export default defineConfig(({ mode }) => ({
  plugins: [react(), ...(mode === 'preview' ? [viteSingleFile()] : [])],
  resolve: { alias: { '@worker': WORKER, '@seed': SEED } },
  server: { fs: { allow: ['..', WORKER, SEED] } },
  build: {
    outDir: mode === 'preview' ? 'dist-preview' : 'dist',
    assetsInlineLimit: mode === 'preview' ? 100_000_000 : 4096,
    chunkSizeWarningLimit: 4000,
  },
  test: { environment: 'jsdom', globals: false },
}));
