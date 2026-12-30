# IndieMDb connector (`indiemdb_connector`)

Collective+ module 03 (INDIEMDB-001), the foundation for the Enhanced IndieMDb profile (`indiemdb_profile`, module 15)
and IndieMDb project pages (`indiemdb_projects`, module 21). IndieMDb is the Collective's own film database; this module
is the community's side of the connection. No outside service, key or paid plan is involved.

## What it is

**Sign-in through the community**, like the other sites, without giving IndieMDb a session: an OAuth-style code flow
with PKCE (S256) and a key shared between IndieMDb's server and the data service.

1. IndieMDb makes a random `state` (16 to 128 characters) and a PKCE verifier, and sends the member to
   `/indiemdb/sign-in?state=<state>&code_challenge=<base64url SHA-256 of the verifier>`. Without both, the page asks the
   member to start again from IndieMDb.
2. One tap makes a one-time code (32 random bytes; only its SHA-256 is stored, with the challenge and state; five
   minutes; one use) and goes to `INDIEMDB_ORIGIN/auth/community/callback?code=…&state=…`.
3. IndieMDb's server checks `state` against what it sent, then calls `POST /m/indiemdb-connector/sign-in/redeem` with the
   header `X-IndieMDb-Key: <INDIEMDB_CONNECT_KEY>` and `{ code, code_verifier }`. It gets back
   `{ state, member: { id, handle, display_name, avatar } }`. The key is compared in constant time. A wrong verifier,
   an ended code or a second try fails, and any try uses the code up. Deleted, trashed, demo and AI accounts can't sign in.

**What IndieMDb may show** comes only from what members and owners chose to publish, through the two features under
this switch: the Enhanced IndieMDb profile (`indiemdb_profile`: `GET /m/indiemdb-profile/people/:handle`,
`/link/:handle`) and IndieMDb project pages (`indiemdb_projects`: `GET /m/indiemdb-projects/projects/:id`,
`/people/:handle`, `/link/:id`). The connector itself has no public read: a first draft did (any open profile and any
visible project), and the early review rightly found that published things nobody had chosen to publish.

## Switch and level

- `indiemdb_connector`, a module under `app_indiemdb` (the IndieMDb site switch), group Staff. Off: a missing row reads off,
  and every route answers `404 module_off`. Turning it off hides everything and keeps the data.
- The kit allows gates one level deep, so the connector is a module, and the app doesn't fold a module under its parent.
  Each of the three pages therefore checks `app_indiemdb` itself and says IndieMDb is off; on the data service every route
  (the connector's and both features') checks the whole chain, `app_indiemdb` included.
- Level `{ "min": "community" }`: the connector is a foundation, not a member-facing Collective+ option.

## Setting it up (the owner's steps, not done)

1. Set `INDIEMDB_ORIGIN` (the IndieMDb site's https address, e.g. `https://indiemdb.theindiefilmcollective.org`) in the
   data Worker's vars, and a long random `INDIEMDB_CONNECT_KEY` as a Worker secret (`wrangler secret put`), the same value
   on IndieMDb's server. Until both are set, sign-in answers "not set up" (409) and links are null. Never commit the key.
2. IndieMDb's site: the steps under "What it is", redeeming server-to-server with `X-IFC-App: indiemdb` and the key.
3. If IndieMDb calls from the browser instead, add its address to `ALLOWED_ORIGINS` and to `app_indiemdb` in `apps.js`.
4. Turn on `indiemdb_connector` (and the two features) in Admin › Modules.

## How it is built

| Part | Where |
|---|---|
| Page | `ui/Screen.tsx` (path `indiemdb/sign-in`) |
| Calls | `client/api.ts` → `worker/routes.js` |
| Table | `indiemdb_connector_signin_codes` (code hash, member, PKCE challenge, state, expiry), `migrations/0440_indiemdb_connector.sql` (block 0440–0449) |
| Words | `i18n/{en,es,fr,pt}.json` (namespace `mod_indiemdb_connector`) |
| Tests | `tests/unit`, `tests/ui` (Vitest project `indiemdb_connector`), `tests/worker`, `tests/e2e` (the real Worker) |

## Not built here (needs the integration lead)

"View on IndieMDb" buttons on the profile and project pages live in shared site files; the lead adds them using
`GET /m/indiemdb-profile/link/:handle` and `GET /m/indiemdb-projects/link/:id` (requested in the coordination registry).

## Protocol

DEV Master Protocol v3.2.0, INDIEMDB-001.
