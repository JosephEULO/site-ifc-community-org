# IFC Challenges API (dev)

**Nov 20, 2026:** grew from the sign-in check into the full Challenges API (sign up, Crew Up, teams, entries, uploads to R2, judging, feedback, votes, awards, organizer tools, module switches). Needs `migrations/0002_app.sql` run first. Rules tests: `node test-api.mjs`.

The sign-in check for IFC Challenges, `ifc-challenges-api-dev`. Dev only. Staging and production aren't set up.

- **Database:** `ifc-challenges-dev` (Cloudflare D1, free plan). Its tables already exist (made Nov 19, 2026), so this Worker changes no tables.
- **Sign-in:** comes from the community sign-in service `ifc-data-dev` over a private service binding (`COMMUNITY`). A member signs in on the community side; Challenges forwards their session token to the community's `/me` and gets back their profile id, name and role. Challenges never sees passwords or email codes and needs no secrets of its own. Members are stored by their community profile id.

Routes:
- `GET /health`: Worker up, table count, community link present.
- `GET /challenges`: public list of non-draft challenges. No sign-in.
- `GET /me`: needs `Authorization: Bearer <community session token>`. Saves the member's name, returns their row and role. A bad or signed-out token gets `401 not_signed_in`; if the community service can't be reached it's `503`, never a false sign-in.

A member's lookup is remembered for one minute per token, to spare the community service.

Tests: `node test.mjs` (Node 22+, offline: a local SQLite copy of the schema and a fake community service).

Deploy: the `cloudflare-challenges` GitHub workflow runs the tests on every push to `feature/challenges-api`, then deploys this Worker to dev if the repo holds `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. It needs `ifc-data-dev` to be deployed first, because of the service binding. It touches no database tables, no DNS and no other Worker.
