# Pilot HQ (`beta_hq`)

Made with `pnpm new:module` for PILOT-HQ-001 (docs/beta/BETA-PROGRAM.md build step 3, "Beta HQ › My scorecard"). The
site says "Pilot" wherever people read it (PILOT-001); ids keep "beta".

## What it is

The members' hub for the pilot program. **My scorecard** (`/beta-hq/scorecard`) shows a member's stage (Founding Member,
up to 18 free months, or Pilot Member, up to 12), their Pilot points, the step they're on and the points to the next, the
months those steps are worth (the team approves each one), the multiplier in effect now, the phase and their To test
progress. `/beta-hq` opens To test when that is on, else My scorecard. Reads only: nothing here changes points or months.

## Switch and level

- Switch: `beta_hq`, in Admin › Modules and the Super Admin site. Starts **off**; a missing row reads off.
- Parent: `beta_builder_scorecard` (Pilot Builder points). While it is off, this is off too.
- Points show only while `beta_points` (Pilot points, 2027 rules) is on; before that the page says when they start.
- Member level: `{ "min": "community" }`: every member (membership is always free).

## How it is built

| Part | Where |
|---|---|
| Pages | `ui/Hub.tsx` (`beta-hq`), `ui/Screen.tsx` (`beta-hq/scorecard`) |
| Calls | `client/api.ts` → `GET /m/beta-hq/me` (`worker/routes.js`) and To test's `GET /m/beta-to-test/progress` |
| Rules | The step table and `standing()` are in the data service (`cloudflare/data/src/modules/betaRules.js`), through its public door, so the /beta page and the rewards engine read the same numbers |
| Words | `i18n/{en,es,fr,pt}.json` (namespace `mod_beta_hq`) |
| Tests | `tests/unit`, `tests/ui` (Vitest), `tests/worker`, `tests/e2e` (the real Worker) |

## The months

The scorecard shows what the member's steps are worth under the approved table (12 steps for Founding Members, 6 for
Pilot Members, then up to 4 bonus steps every 100 points; caps 18 and 12). It never grants a month: the rewards engine
(`beta_rewards`, REWARDS-001, PR #105, not merged) does that, with the team's approval. The "every phase" and "Tester of
the Phase" months are decided later and aren't counted here.

## With everything off

No route answers (404 module_off), the page is hidden, and no table is read. No tables of its own.

## Protocol

DEV protocol 3.2.0, PILOT-HQ-001: BUILD-PLAN.md impact assessment, BUILD-LOG.md, CHANGELOG.md, HANDOFF.md and
MODULE-REGISTRY.md entries; independent review before merge.
