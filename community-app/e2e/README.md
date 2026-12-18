# Browser tests (Playwright)

Real-browser checks of screens at a computer width (1280) and a phone width (390), against the app's preview data in the
browser (no backend: nothing is sent, no real emails, no real people).

- Run them: `pnpm test:e2e` (from `community-app/`). The first time, install the browser: `pnpm exec playwright install chromium`.
- One width: `pnpm test:e2e --project=computer` or `--project=phone`.
- They start the app themselves (`vite` on port 5197) and reuse one already running there.
- In CI they run in the `community-app` workflow's "Browser tests" job when app files change (about a minute).
- `pnpm test` (vitest) does not run them; vitest ignores `e2e/`.

Files: `playwright.config.ts`, and one `*.spec.ts` per screen (today `invitation-card.spec.ts`, the Invitation
Management Card behind `admin_card_v2`).
