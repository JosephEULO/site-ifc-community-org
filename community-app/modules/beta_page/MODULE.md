# Pilot program page (`beta_page`)

Made with `pnpm new:module` for PILOT-HQ-001 (docs/beta/BETA-PROGRAM.md build step 7, "/beta public page").

## What it is

The public page at `/beta` (also `/pilot`): what the pilot program is, how it works, the four phases with their dates
(read live: they can slip), what testing earns, and the steps to free months of Collective+ for Founding and Pilot
Members. Membership is always free.

Guests get **Request an invite**, which goes to `/join` like every other guest link: joining stays invite-only (owner,
Dec 29, 2026: `invite_only_join` stays on), so this page never opens sign-up and has no form. Members get **Open Pilot
HQ** while `beta_hq` is on, else Report a bug.

## Switch and level

- Switch: `beta_page`. Starts **off**; a missing row reads off. No parent.
- Member level: `{ "min": "community" }`; anyone may read it, signed in or not.

## How it is built

| Part | Where |
|---|---|
| Page | `ui/Screen.tsx` (`beta` and `pilot`) |
| Call | `client/api.ts` → `GET /m/beta-page/info` (`worker/routes.js`, anyone): phases, points, multipliers, steps, the Founding cutoff; nothing about any member |
| Words | `i18n/{en,es,fr,pt}.json` (namespace `mod_beta_page`) |
| Tests | `tests/unit`, `tests/ui` (Vitest), `tests/worker`, `tests/e2e` (the real Worker) |

## With everything off

The route answers 404 module_off and the page shows as switched off. No tables of its own.
