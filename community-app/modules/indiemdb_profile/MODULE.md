# Enhanced IndieMDb profile (`indiemdb_profile`)

Collective+ module 15 (INDIEMDB-001). A member chooses to publish their credits on IndieMDb; their headshots and reels go
with them if they like. Spec: `docs/collective-plus/modules/15-indiemdb-talent-profile/`.

## What it is

- **Settings › IndieMDb** (`/indiemdb/profile`): turn publishing on or off, include headshots, include reels, and see
  exactly what IndieMDb would show. Nothing is published until the member turns it on.
- `GET /m/indiemdb-profile/people/:handle` (what IndieMDb reads): name, title, picture, credits (Acting credits,
  Filmography, Production credits: title, role, year, note), headshots (up to 6) and YouTube/Vimeo reels (up to 6;
  uploaded videos stay on the community). Each credit links to the IndieMDb project page when the member is a credited,
  agreeing team member of a published project with the same title (module 21, only while it is on).
- `GET /m/indiemdb-profile/link/:handle`: the "View on IndieMDb" address for a published member, or null.
- Shown only while the member has published, their profile is open to everyone, they aren't deleted, trashed, AI, demo or
  hibernated, and **their level still includes this**. A signed-in caller never sees someone they blocked or who blocked them.
- Unpublishing takes the page down at once and always works, even after the member's level changes.
- The team can take a member's credits off IndieMDb (`POST /m/indiemdb-profile/people/:handle/unpublish`); each is one
  Audit log line.

## Switch and level

- `indiemdb_profile`, a feature under `indiemdb_connector`, group People. Off by default; a missing row reads off.
  Off: every route answers `404 module_off`; the members' choices are kept.
- Level `{ "pick": ["talent", "creator", "studio"], "below": "view" }`: Collective+ Talent and Creator (and Studio).
  Others get a look only, with "Part of Collective+" (KitScreen), and can't publish.
- The spec named the switch `indiemdb_profiles`; it is `indiemdb_profile` to match the block reserved for it on Dec 18
  (`MIGRATION-BLOCKS.md`, append-only). The spec's `profiles.indiemdb_public` column is this module's own table instead,
  since a kit module may only create its own tables.

## How it is built

| Part | Where |
|---|---|
| Page | `ui/Screen.tsx` (path `indiemdb/profile`) |
| Calls | `client/api.ts` → `worker/routes.js` |
| Table | `indiemdb_profile_publish`, `migrations/0340_indiemdb_profile.sql` (block 0340–0349) |
| Words | `i18n/{en,es,fr,pt}.json` (namespace `mod_indiemdb_profile`) |
| Tests | `tests/unit`, `tests/ui` (Vitest project `indiemdb_profile`), `tests/worker`, `tests/e2e` |

## Protocol

DEV Master Protocol v3.2.0, INDIEMDB-001.
