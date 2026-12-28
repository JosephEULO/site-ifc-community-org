/**
 * Browser tests (Playwright; owner, Dec 18, 2026: "Add them"). They click through screens in a real Chromium at a
 * computer width (1280) and a phone width (390), against the app's preview data (no backend, so nothing is ever sent).
 * Run: pnpm test:e2e (first time: pnpm exec playwright install chromium). See e2e/README.md.
 */
import { defineConfig, devices } from '@playwright/test';

// E2E_PORT picks another port when 5197 is taken (another dev server would otherwise be reused); it sets both the server and baseURL.
const PORT = Number(process.env.E2E_PORT) || 5197;
export default defineConfig({
  testDir: '.',
  testMatch: '**/*.spec.ts',
  timeout: 45_000,
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  use: { baseURL: `http://localhost:${PORT}`, colorScheme: 'dark', timezoneId: 'America/New_York', locale: 'en-US', trace: 'retain-on-failure' },
  projects: [
    { name: 'computer', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 900 } } },
    { name: 'phone', use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } },
  ],
  webServer: {
    // The preview build of the app (VITE_BACKEND unset: the sample data in this browser).
    command: `npx vite --port ${PORT} --strictPort`,
    cwd: '..',
    port: PORT,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
