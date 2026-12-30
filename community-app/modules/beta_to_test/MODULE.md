# Pilot HQ › To test (`beta_to_test`)

Made with `pnpm new:module` for PILOT-HQ-001 (docs/beta/BETA-PROGRAM.md build step 4, "Beta HQ › To test").

## What it is

The things to try in each testing phase (Desktop, Mobile, Tablet, Release candidate), at `/beta-hq/to-test`. A member
picks the kind of device they're on (computer, tablet or phone; remembered in the browser) and answers each item: **It
works**, **Found a problem** (with an optional note and a link to Report a bug) or **Skip**. Answers are kept per item and
device, and can be changed. The Super Admin adds, changes and retires items on the same page.

## Points

Only while Pilot points (`beta_points`) are on, through the ledger's own rules (builder.js `recordToTestPoints`):

- 2 for an item finished (works or a problem found) on one kind of device, and 2 more when nobody had finished it on that
  kind of device before;
- 10 once for finishing every live item of a phase on one kind of device;
- raised by the best multiplier in effect (this phase's device ×2, bug bash ×2, release candidate ×2, streak ×1.5);
- To test points stop at 20 a day (the cap applies to the 2 and the +2; the +10 is not capped);
- Skip after a finished answer takes that item's points back; finishing it again earns them again once.

The member's own answer is the action, so these are recorded when they answer, not after a team review. The team can
reverse any entry from Admin › Pilot Builders like every other one. Before Pilot points are on, answers are kept and earn
nothing (no back-fill).

## Phases that haven't started

Answers open on a phase's first day (PILOT-HQ-002, after review of PR #191). Before that, the page shows the phase's
list and "Answers open on …" in place of the buttons, and the data service refuses an answer with 409
`phase_not_started`, so nobody earns points early. A phase that has ended still takes answers.

## Switch and level

- Switch: `beta_to_test`, a feature of `beta_hq`. Starts **off**; a missing row reads off. Its routes also need Pilot
  Builder points (`beta_builder_scorecard`) on, checked in the handler, since the gate reads a switch and its parent only.
- Member level: `{ "min": "community" }`.

## How it is built

| Part | Where |
|---|---|
| Page | `ui/Screen.tsx` (`beta-hq/to-test`) |
| Calls | `client/api.ts` → `worker/routes.js`: `GET /m/beta-to-test/items?phase=`, `PUT …/items/:id/answer`, `GET …/progress`; Super Admin `POST …/items`, `PUT …/items/:id`, `POST …/items/:id/retire` (each audited) |
| Tables | `beta_to_test_items`, `beta_to_test_results`: `migrations/0380_beta_to_test.sql` (block 0380–0389) |
| Starting list | 13 items for phase 1 (Desktop), seeded by the migration; the Super Admin can change them |
| Words | `i18n/{en,es,fr,pt}.json` (namespace `mod_beta_to_test`) |
| Tests | `tests/unit`, `tests/ui` (Vitest), `tests/worker`, `tests/e2e` (the real Worker) |

Item text is written by the team in English and shown as written. Links on items are paths inside the community only.

## With everything off

No route answers (404 module_off) and the page is hidden. Before the migration runs the switch has no row, so it reads off
and nothing queries the new tables.

## Not in this step

Comments on items (`beta_to_test_comments` in the plan) and the Super Admin's review tools (build step 8).
