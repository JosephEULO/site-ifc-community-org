# Community data Worker

The only thing that will ever reach the community's D1 database. Not deployed yet.

- `src/router.js`: route table, closed by default. A route without a module and an access rule stops the Worker from starting.
- `src/policies.js`: the shared rules (anyone, member, moderator, Super Admin, owner-or).
- `src/actor.js`: who is asking. Session token in `Authorization: Bearer`; only its SHA-256 is stored. The sign-in library plugs in here.
- `src/modules/*`: one file per module: `core`, `auth` (emailed code, Google, Facebook), `tryPage` (dev-only sign-in test page), `onboarding` (file 67), `frontSite` (files 70 and 71) and `members` (piece 1 of the app's move: the account, profiles, handles, guided setup, settings, the member list, your data and account deletion).
- `src/rules/profile.js`: the profile rules ported one for one from the Supabase functions (same words members see today). `src/profiles.js`: reading profiles with Supabase's visibility rules.
- `migrations/`: SQLite versions of the tables. 0001-0004 applied by hand to `ifc-community-dev` on Nov 18, 2026; the deploy workflow applies the rest. Not on staging.
- `test/worker.test.mjs`: runs the Worker in a local copy of Cloudflare's runtime with a local D1 and checks every rule as a visitor, member, moderator and Super Admin, and every sign-in path. 25 of 25 pass.

Run the tests: `npm i -D miniflare` then `node --test test/worker.test.mjs`.

Addresses the front site will use (same JSON as today):
- `POST /onboarding-signup` (body: the ten card fields; answers `{"result": "ok" | "off" | "invalid" | "slow_down" | "busy"}`)
- `GET /front-site-settings` (answers `{"sections": {...}, "hero": {...}}`, cached for a minute)

## The data move from Supabase (tools/move-data)

- `migrations/0006_full_schema.sql`: every Supabase table in D1 (153 new, plus missing columns on the 5 above).
- `tools/move-data/move.mjs`: `export` (reads Supabase with the service key from the environment, read only), `build` (D1 statements), `load-local` (dry run into a throwaway local D1: counts and links), `load-remote` (named database only, `--confirm` with the same name, restore point first, refuses a database that already has members). Reports hold counts only.
- `tools/move-data/synthetic.mjs`: made-up rows for every table, for rehearsals without member data.
- `.github/workflows/cloudflare-data-staging.yml`: staging steps, each run only by pushing this commit to its own `run/` branch (see the file's header).
- `npm test` runs all of it, 30 tests.
