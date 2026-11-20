# Community data Worker

The only thing that will ever reach the community's D1 database. Not deployed yet.

- `src/router.js`: route table, closed by default. A route without a module and an access rule stops the Worker from starting.
- `src/policies.js`: the shared rules (anyone, member, moderator, Super Admin, owner-or).
- `src/actor.js`: who is asking. Session token in `Authorization: Bearer`; only its SHA-256 is stored. The sign-in library plugs in here.
- `src/modules/*`: one file per module: `core`, `auth` (emailed code, Google, Facebook), `tryPage` (dev-only sign-in test page), `onboarding` (file 67) and `frontSite` (files 70 and 71).
- `migrations/`: SQLite versions of the tables. 0001-0004 applied by hand to `ifc-community-dev` on Nov 18, 2026; the deploy workflow applies the rest. Not on staging.
- `test/worker.test.mjs`: runs the Worker in a local copy of Cloudflare's runtime with a local D1 and checks every rule as a visitor, member, moderator and Super Admin, and every sign-in path. 25 of 25 pass.

Run the tests: `npm i -D miniflare` then `node --test test/worker.test.mjs`.

Addresses the front site will use (same JSON as today):
- `POST /onboarding-signup` (body: the ten card fields; answers `{"result": "ok" | "off" | "invalid" | "slow_down" | "busy"}`)
- `GET /front-site-settings` (answers `{"sections": {...}, "hero": {...}}`, cached for a minute)
