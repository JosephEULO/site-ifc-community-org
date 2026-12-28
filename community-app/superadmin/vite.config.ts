/// <reference types="vitest/config" />
// The separate Super Admin site (superadmin.theindiefilmcollective.org). Built on its own: `pnpm build:superadmin`.
// It shares the community app's packages but none of its code.
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  envDir: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [react()],
  build: { outDir: 'dist', emptyOutDir: true },
});
