# Community data Worker (Phase 0 skeleton)

The only thing that will ever reach the community's D1 database. Not deployed yet.

- `src/router.js`: route table, closed by default. A route without a module and an access rule stops the Worker from starting.
- `src/policies.js`: the shared rules (anyone, member, moderator, Super Admin, owner-or).
- `src/actor.js`: who is asking. Session token in `Authorization: Bearer`; only its SHA-256 is stored. The sign-in library plugs in here.
- `src/modules/*`: one file per module. Phase 0 has `core`, `onboarding` (file 67) and `frontSite` (files 70 and 71).
- `migrations/`: SQLite versions of the tables. Applied to `ifc-community-dev` on Nov 18, 2026 (not to staging).
- `test/worker.test.mjs`: runs the Worker in a local copy of Cloudflare's runtime with a local D1 and checks every rule as a visitor, member, moderator and Super Admin. 9 of 9 pass.

Run the tests: `npm i -D miniflare` then `node --test test/worker.test.mjs`.

Addresses the front site will use (same JSON as today):
- `POST /onboarding-signup` (body: the ten card fields; answers `{"result": "ok" | "off" | "invalid" | "slow_down" | "busy"}`)
- `GET /front-site-settings` (answers `{"sections": {...}, "hero": {...}}`, cached for a minute)
