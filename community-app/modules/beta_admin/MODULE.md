# beta_admin: the Pilot desk

Build step 8 of the pilot program (docs/beta/BETA-PROGRAM.md): one Super Admin page at `/admin/pilot-desk` to run the
pilot. Switch `beta_admin` (a feature of `beta_builder_scorecard`), **off** to start; it also needs `beta_points` on.

| Part | What it does | Route |
|---|---|---|
| Bug reports to confirm | Confirm, not a bug or spam; the team's level (minor 5, major 10, critical 20) and the "helpful" tick (+3) | existing `POST /feedback/bugs/:id/triage` |
| Tester of the Phase | One name per phase; one free month of Collective+ per member, pending until approved | this module |
| Bug bash weekends | Announce (up to four days, ×2 points) and call off | existing `/admin/beta/bug-bashes` |
| Months waiting | Approve (the month starts at once) or decline | existing `POST /admin/builder/rewards/:id` |

Own routes (Super Admin only): `GET /m/beta-admin/desk`, `POST /m/beta-admin/testers`,
`POST /m/beta-admin/testers/:phase/clear`, `POST /m/beta-admin/testers/:phase/month`.

Own table: `beta_testers_of_phase` (migration 0390, block 0390–0399). The month itself is a `builder_rewards` row with
level `tester_of_phase`, written by the rewards engine (`giveTesterOfPhase`, `cloudflare/data/src/modules/betaRewards.js`):
once per member, inside the 18 / 12 month cap, never a charge. While `beta_rewards` is off a name is saved without a month;
the desk offers "Give the month" once rewards are on. Taking a name back declines a month that is still pending (unless
another phase names the same member); an approved month stays and is reversed in Admin, Pilot Builders.

Tests: `tests/worker` (the routes in the real Worker), `tests/e2e` (name, approve, a free month starts, nothing charged),
`tests/ui` (the page), `tests/unit` (the manifest).
