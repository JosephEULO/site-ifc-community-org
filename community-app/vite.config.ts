/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { fileURLToPath, URL } from 'node:url';

// `--mode preview` produces one self-contained HTML file (in-memory routing) for a
// private review page. It is not a production deployment.
export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss(), ...(mode === 'preview' ? [viteSingleFile()] : [])],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  define: { __PREVIEW_BUILD__: JSON.stringify(mode === 'preview') },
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
        // The Cloudflare Workers (cloudflare/), with their bindings faked, in Node.
        extends: true,
        test: { name: 'cloudflare', include: ['cloudflare/**/*.test.ts'], environment: 'node' },
      },
    ],
  },
}));
