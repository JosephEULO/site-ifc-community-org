# Pilot HQ: Leaderboard (`beta_leaderboard`)

Made with `pnpm new:module` for PILOT-LB-001 (docs/beta/BETA-PROGRAM.md build step 5, "Beta HQ › Leaderboard"). The site
says "Pilot" wherever people read it (PILOT-001); ids keep "beta".

## What it is

Who is testing most, at `/beta-hq/leaderboard`, in the plan's six tabs. What each tab counts (the plan names the tabs
only; BUILD-PLAN.md PILOT-LB-001 records these choices):

| Tab | Counts |
|---|---|
| This phase | Pilot points earned in the testing phase running today |
| Most helpful | community points for helping others and best answers |
| Top collaborators | Pilot points for ✓ Works for me on fixes, and ideas accepted or shipped |
| Community builders | every community point (recognition only) |
| Bug hunters | Pilot points from bug reports |
| All time | every Pilot point |

Each tab lists 25 people: rank, display name (linking to their profile), points and, with cheers on, their cheers. A
member sees their own place and can leave the leaderboard: that is the scorecard's Top Builders setting
(`builder_prefs.hide_from_top`), so leaving one leaves both, and nobody can cheer them. AI, demo, deleted and trashed
accounts never show; hibernating members are hidden as everywhere else. Reads only: nothing here changes points.

## Switch and level

- Switch: `beta_leaderboard`, in Admin › Modules and the Super Admin site. Starts **off**; a missing row reads off.
- A feature of `beta_hq` (Pilot HQ), which needs `beta_builder_scorecard` (read by the route). With Pilot HQ off the page shows the switched-off page.
- The Pilot tabs show points only while `beta_points` (Pilot points, 2027 rules) is on; the community tabs count anyway.
- Member level: `{ "min": "community" }`.
- Cheers are their own switch, `beta_leaderboard_cheers`, also under Pilot HQ; its routes check this switch too.

## How it is built

| Part | Where |
|---|---|
| Page | `ui/Screen.tsx` (`beta-hq/leaderboard`); the Pilot HQ tab row in beta_hq and beta_to_test shows a Leaderboard tab while this is on |
| Calls | `client/api.ts` → `GET /m/beta-leaderboard/board?tab=` (`worker/routes.js`), cheers' routes, and `PUT /builder/me/prefs` to leave or come back |
| Words | `i18n/{en,es,fr,pt}.json` (namespace `mod_beta_leaderboard`) |
| Tests | `tests/unit`, `tests/ui` (Vitest), `tests/worker`, `tests/e2e` (the real Worker) |

## With everything off

No route answers (404 module_off), the page and its tab are hidden, and no table is read. No tables of its own.

## Protocol

DEV protocol 3.2.0, PILOT-LB-001: BUILD-PLAN.md impact assessment, CHANGELOG.md, HANDOFF.md and MODULE-REGISTRY.md
entries; independent review before merge.
