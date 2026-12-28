# Community data Worker

The only thing that will ever reach the community's D1 database. Not deployed yet.

- `src/router.js`: route table, closed by default. A route without a module and an access rule stops the Worker from starting.
- `src/policies.js`: the shared rules (anyone, member, moderator, Super Admin, owner-or).
- `src/actor.js`: who is asking. Session token in `Authorization: Bearer`; only its SHA-256 is stored. The sign-in library plugs in here.
- `src/modules/roughCutEvents.js`: Rough Cuts Events (switch rough_cut_events, off): Super Admin events, members send a Rough Cut shared with feedback, approval and lineup order. Migration 0018 (0016 and 0017 are taken by other branches).
- `src/modules/*`: one file per module: `core`, `auth` (emailed code, Google, Facebook), `tryPage` (dev-only sign-in test page), `onboarding` (file 67), `frontSite` (files 70 and 71) `members` (piece 1 of the app's move: the account, profiles, handles, guided setup, settings, the member list, your data and account deletion), `content` (piece 2: the feed, posts, comments, reactions, editing, hiding and pinning, tags and @everyone, reports and the moderation queue) and `lab` (piece 2: Indie Film Lab applications, the Super Admin's decisions, the email outbox and moderator changes). `src/posts.js` holds the post read rules; `src/rules/content.js` the ported text, tag and attachment checks.
- `src/rules/profile.js`: the profile rules ported one for one from the Supabase functions (same words members see today). `src/profiles.js`: reading profiles with Supabase's visibility rules.
- `migrations/`: SQLite versions of the tables. 0001-0004 applied by hand to `ifc-community-dev` on Nov 18, 2026; the deploy workflow applies the rest. Not on staging.
- `test/worker.test.mjs`: runs the Worker in a local copy of Cloudflare's runtime with a local D1 and checks every rule as a visitor, member, moderator and Super Admin, and every sign-in path. 25 of 25 pass.

Run the tests: `npm i -D miniflare` then `node --test test/worker.test.mjs`.

Addresses the front site will use (same JSON as today):
- `POST /onboarding-signup` (body: the ten card fields; answers `{"result": "ok" | "off" | "invalid" | "slow_down" | "busy"}`)
- `GET /front-site-settings` (answers `{"sections": {...}, "hero": {...}}`, cached for a minute)

## Maintenance write-pause (MAINTENANCE_MODE)

For a data copy or cutover (DEV-PROD-001 Phase 0 step 4), set the Worker variable `MAINTENANCE_MODE` to `on`.
While it is on:
- every route that changes data answers **503** `{ "error": "read_only_maintenance" }` with `Retry-After: 900`:
  every non-GET route (sign-in, code sending, sign-out, uploads via `/media/can-upload`, Stripe webhooks, `/senders/run`
  and the rest) and the GET sign-in routes that store state (`/auth/google|facebook/start`, their callbacks, `/auth/apple/start`).
  A few POSTs that only read still answer (`src/maintenance.js`, `PAUSE_READS`), so pictures, videos and names keep loading;
- reads keep working, and sessions are not extended;
- `scheduled()` runs no job on any cron (emails, pushes, newsletter, guides, front-site sign-ups, daily upkeep);
- `GET /maintenance` answers `{ "read_only": true, "message": ... }`; the app shows a "Back soon" bar.

Any other value, or none, changes nothing. Turning it off resumes everything; queued emails and pushes then go out.

## The data move from Supabase (tools/move-data)

- `migrations/0006_full_schema.sql`: every Supabase table in D1 (153 new, plus missing columns on the 5 above).
- `tools/move-data/move.mjs`: `export` (reads Supabase with the service key from the environment, read only), `build` (D1 statements), `load-local` (dry run into a throwaway local D1: counts and links), `load-remote` (ifc-community-dev only since 2026-12-14, `--confirm` with the same name, restore point first, refuses a database that already has members). Reports hold counts only.
- `tools/move-data/synthetic.mjs`: made-up rows for every table, for rehearsals without member data.
- Staging: retired `cloudflare-data-staging.yml` on 2026-12-14. Staging now releases like production through `scripts/release/cf-build.sh` (`*-staging` steps) onto the demo database `ifc-community-staging-demo`; see `scripts/release/RELEASE.md`.
- `npm test` runs all of it, 30 tests.

- `tools/seed-reference/`: loads Supabase's built-in rows (role categories, departments, roles, the Lounge and the Lab, tiers, resource categories) into a fresh dev database only; a database that gets a data move must not be seeded. Module switches come from migration 0007.
- `rehearsal/`: the switch rehearsal. `rehearsal/run-rehearsal.sh path/to/community-app` runs the real data service locally with a small seeded community and walks the app's main journeys against it (the app side is `community-app/src/rehearsal/`).
