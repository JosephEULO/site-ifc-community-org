# IndieMDb connector (`indiemdb_connector`)

Collective+ module 03 (INDIEMDB-001), the foundation for the Enhanced IndieMDb profile (`indiemdb_profile`, module 15)
and IndieMDb project pages (`indiemdb_projects`, module 21). IndieMDb is the Collective's own film database; this module
is the community's side of the connection. No outside service, key or paid plan is involved.

## What it is

- **Read-only API for IndieMDb**, public fields only:
  - `GET /m/indiemdb-connector/people/:handle`: a member's card (id, handle, name, title, picture, up to 5 roles, the
    community profile address). Only members whose profile is open to everyone (Settings › Privacy). Never email,
    location or anything else.
  - `GET /m/indiemdb-connector/projects/:id`: a project's public page data (title, summary, stage, genre, format, still,
    owner when the owner's profile is open to everyone). Only projects a visitor can see on the community.
  - `GET /m/indiemdb-connector/link?kind=person|project&id=`: the "View on IndieMDb" address, or null.
- **Sign-in through the community**, like the other sites, without giving IndieMDb a session. IndieMDb sends the
  member to `/indiemdb/sign-in?state=<its state>`; one tap makes a one-time code (32 random bytes, only its SHA-256 is
  stored, five minutes, one use) and goes to `INDIEMDB_ORIGIN/auth/community/callback?code=…&state=…`. IndieMDb's
  server trades it with `POST /m/indiemdb-connector/sign-in/redeem {code}` for `{ member: { id, handle, display_name,
  avatar } }`. Deleted, trashed, demo and AI accounts can't sign in.

Never returned: deleted, trashed, AI, demo (while demo content is off) or hibernated (while hibernation is on) members;
anyone a signed-in caller has blocked or is blocked by; hidden, trashed or under-review projects.

## Switch and level

- `indiemdb_connector`, a module under `app_indiemdb` (the IndieMDb site switch), group Staff. Off: a missing row reads off,
  and every route answers `404 module_off`. Turning it off hides everything and keeps the data.
- Level `{ "min": "community" }`: the connector is a foundation, not a member-facing Collective+ option.

## Setting it up (the owner's steps, not done)

1. Set `INDIEMDB_ORIGIN` (the IndieMDb site's https address, e.g. `https://indiemdb.theindiefilmcollective.org`) in the
   data Worker's vars. Until it is set, sign-in answers "not set up" (409) and links are null.
2. IndieMDb's site: link "Sign in with the Collective" to `https://community…/indiemdb/sign-in?state=<random>`, handle
   `/auth/community/callback`, check `state`, and redeem the code server-to-server with the header `X-IFC-App: indiemdb`.
3. If IndieMDb calls from the browser instead, add its address to `ALLOWED_ORIGINS` and to `app_indiemdb` in `apps.js`.
4. Turn on `indiemdb_connector` (and the two features) in Admin › Modules.

## How it is built

| Part | Where |
|---|---|
| Page | `ui/Screen.tsx` (path `indiemdb/sign-in`) |
| Calls | `client/api.ts` → `worker/routes.js` |
| Table | `indiemdb_connector_signin_codes`, `migrations/0440_indiemdb_connector.sql` (block 0440–0449) |
| Words | `i18n/{en,es,fr,pt}.json` (namespace `mod_indiemdb_connector`) |
| Tests | `tests/unit`, `tests/ui` (Vitest project `indiemdb_connector`), `tests/worker`, `tests/e2e` (the real Worker) |

## Not built here (needs the integration lead)

"View on IndieMDb" buttons on the profile and project pages live in shared site files; the lead adds them using
`GET /m/indiemdb-connector/link` (requested in the coordination registry).

## Protocol

DEV Master Protocol v3.2.0, INDIEMDB-001.
