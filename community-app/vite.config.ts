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
    // App tests only; the database tests have their own config (vitest.db.config.ts).
    include: ['src/**/*.test.{ts,tsx}'],
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    css: false,
  },
}));
