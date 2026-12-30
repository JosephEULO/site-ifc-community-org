# IndieMDb project pages (`indiemdb_projects`)

Collective+ module 21 (INDIEMDB-001). A project owner publishes a project as a page on IndieMDb; cast and crew who agreed
are named and linked. Spec: `docs/collective-plus/modules/21-indiemdb-project-pages/`.

## What it is

- **Publish to IndieMDb** (`/indiemdb/projects`): the owner's projects with a Publish / Take off button and each team
  member's answer; below it, the projects the member is on, with "Name me" and "Don't name me".
- `GET /m/indiemdb-projects/projects/:id` (what IndieMDb reads): title, summary, description, stage, genre, format,
  location, the owner, and the team members who said yes with their roles. A member's handle comes only when their profile
  is open to everyone, and a link to their own IndieMDb page only when they also published one (module 15).
- `GET /m/indiemdb-projects/link/:id`: the "View on IndieMDb" address for a published project, or null.
- `GET /m/indiemdb-projects/people/:handle`: the published projects that name a member (for their filmography).
- A project in a private or by-application Room (or a trashed Room) can't be published and never appears; nor does any
  project while the Projects switch is off.
- Only published projects appear, only while the project is visible (not hidden, trashed or under review) and the
  owner's level still includes this. Nobody is named without a yes; a "no" or no answer is never named. Deleted, trashed,
  AI, demo and hibernated members are never named; a signed-in caller never sees people they blocked or who blocked them.
- Only the owner publishes. The team can take a project down; each take-down is one Audit log line.
- Answering for your own credit works at any level (it's consent, not a Creator tool).

## Switch and level

- `indiemdb_projects`, a feature under `indiemdb_connector`, group Work. Off by default; a missing row reads off. Off: every
  route answers `404 module_off`; publish choices and answers are kept.
- Level `{ "pick": ["creator", "studio"], "below": "view" }`: Collective+ Creator (and Studio); others get a look only.
- The spec's `projects.indiemdb_public` column is this module's own tables instead (a kit module may only create its own).

## How it is built

| Part | Where |
|---|---|
| Page | `ui/Screen.tsx` (path `indiemdb/projects`) |
| Calls | `client/api.ts` → `worker/routes.js` |
| Tables | `indiemdb_projects_published`, `indiemdb_projects_credits`, `migrations/0350_indiemdb_projects.sql` (block 0350–0359) |
| Words | `i18n/{en,es,fr,pt}.json` (namespace `mod_indiemdb_projects`) |
| Tests | `tests/unit`, `tests/ui` (Vitest project `indiemdb_projects`), `tests/worker`, `tests/e2e` |

## Protocol

DEV Master Protocol v3.2.0, INDIEMDB-001.
