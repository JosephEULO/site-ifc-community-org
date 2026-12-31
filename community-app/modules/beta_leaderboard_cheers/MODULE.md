# Pilot HQ: Leaderboard cheers (`beta_leaderboard_cheers`)

Made with `pnpm new:module` for PILOT-LB-001 (docs/beta/BETA-PROGRAM.md build step 5: "Members can cheer each other:
one cheer per person per day, cheers earn no points").

## What it is

On the leaderboard, each member can cheer one person a day in all (UTC day), never themselves, and only someone who
could be on the leaderboard (a real person who hasn't left Top Builders and isn't hidden while hibernating). Cheers earn
no points and send no notification; the board shows how many each person has had. A member can take back today's cheer
and cheer someone else. "One a day in all" is this build's reading of the plan's "1 a day" (BUILD-PLAN.md).

## Switch and level

- Switch: `beta_leaderboard_cheers`. Starts **off**; a missing row reads off.
- Parent: `beta_hq` (kit features hang under a kit module); the routes also check the leaderboard (`beta_leaderboard`) and Pilot Builder points.
- Member level: `{ "min": "community" }`.

## How it is built

| Part | Where |
|---|---|
| Page | none of its own: the leaderboard's page shows the counts and buttons while this is on |
| Calls | `POST /m/beta-leaderboard-cheers/cheers { to }`, `DELETE /m/beta-leaderboard-cheers/cheers/today` (`worker/routes.js`) |
| Tables | `beta_cheers` (`migrations/0400_beta_cheers.sql`, block 0400–0409): unique per member and day, never to themselves |
| Words | `i18n/*.json` holds the switch's name and description; the page's words are the leaderboard's |
| Tests | `tests/unit`, `tests/worker`, `tests/e2e` |

## With everything off

No route answers (404 module_off), the board shows no cheers and the table is not read. A member's cheers, given or had,
go with them when their account is deleted (memberLinks.js).
