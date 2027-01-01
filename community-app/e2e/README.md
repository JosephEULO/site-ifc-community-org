# Browser tests (Playwright)

Real-browser checks of screens at a computer width (1280) and a phone width (390), against the app's preview data in the
browser (no backend: nothing is sent, no real emails, no real people).

- **Part of `pnpm test`** (owner, Dec 18, 2026: browser tests in the default run). `pnpm test` runs vitest, then
  `scripts/run-e2e.mjs`, which runs these wherever Playwright and its Chromium are installed. Where they are not (a
  Cloudflare build, a fresh clone), it prints that they were skipped and why, and does not fail, unless
  `E2E_REQUIRED=1` is set. `E2E=0 pnpm test` skips them on purpose; `pnpm test:unit` is vitest alone.
- First time on a machine: `pnpm exec playwright install chromium`.
- Only the browser tests: `pnpm test:e2e` (a missing browser is a failure here). One width: `pnpm test:e2e --project=computer`
  or `--project=phone`.
- They start the app themselves (`vite` on port 5197, or on `E2E_PORT` when set) and reuse one already running there.
- In CI the `community-app` workflow installs Chromium and runs `pnpm test` with `E2E_REQUIRED=1` in the full run
  (about a minute more). The quick run (only the test files a PR changed) runs vitest files only.
- vitest never picks these up (it only reads `src/**/*.test.*`).

Files: `playwright.config.ts`, and one `*.spec.ts` per screen (today `invitation-card.spec.ts`, the Invitation
Management Card behind `admin_card_v2`, and `kindness-card.spec.ts`, the Kindness Code pop-up behind `code_of_conduct`).
`persian-rtl.spec.ts` (LANG-016) walks ten screens in Persian, right to left, at phone, foldable and computer widths.
