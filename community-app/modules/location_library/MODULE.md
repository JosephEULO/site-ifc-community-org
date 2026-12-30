# Location library (`location_library`)

Built by ECO-001 (ecosystem modules, Dec 30, 2026). DEV protocol 3.2.0.

## What it is

Places members could film at, shared with the community: a house, a bar, a warehouse, a street. Each place has a name,
its kind, the **area only** (a city or neighbourhood; the service refuses anything that reads like a street address), what
it is like, what it has (parking, power, a restroom, step-free access, quiet for sound and so on), how access works and what
permits are needed. Members search and filter the library, save places to their own list and share their own (up to 50 live
at a time). The person who shared a place changes it, archives it or puts it back. Contact goes through the member's profile
(Message), and the address is agreed there. A moderator or the Super Admin can hide a place with a reason the owner sees,
and show it again (it goes back to live or archived, as it was); each of those writes one Audit log line. No money, no uploads and no emails.

## Switch and level

- Switch: `location_library`, off (a missing row reads off). Admin › Modules and the Super Admin catalog list it.
- Level: `{ "min": "community" }`: every signed-in member once it is on. The owner's setting in `module_access` wins.

## How it is built

| Part | Where |
|---|---|
| Pages | `ui/Screen.tsx` (`/locations`: All, Saved, Shared by me, search and filters, Share a place), `ui/PlaceScreen.tsx` (`/locations/:id`), shared pieces in `ui/shared.tsx` |
| Calls | `client/api.ts` → `worker/routes.js` |
| Routes | `GET/POST /m/location-library/places`, `GET/PUT /m/location-library/places/:id`, `POST …/:id/archive`, `POST …/:id/hide` (moderator, audited), `PUT …/:id/save` |
| Tables | `location_library_places`, `location_library_saves` (`migrations/0110_location_library.sql`, block 0110–0119) |
| Words | `i18n/{en,es,fr,pt}.json` (namespace `mod_location_library`) |
| Tests | `tests/unit`, `tests/ui` (Vitest project `location_library`), `tests/worker`, `tests/e2e` (the real Worker) |

## Privacy

- The area field takes a city or neighbourhood only: the service refuses anything that reads like a street address there
  (a heuristic: a house number next to a street word). It can't stop someone typing an address into the description or
  the access notes, so the form and the place page ask members to agree the address in a message.
- Places shared by someone in a block with the viewer (either way), by deleted, trashed or hibernated members, or by demo people
  and AI guides, never show, in lists or by id.
- Archived and hidden places are seen only by their owner (and the team for hidden ones). The hide reason is shown only to
  the owner and the team. Who saved a place is never shown; only the count.

## With everything off

Every route answers `404 module_off` (and with no switch row, to everyone, the Super Admin too); the pages are not mounted.
The tables exist once the migration runs but nothing reads them.

## Not in this version

Photos (needs the media service), a map, linking a place to a project or a booking, and telling the owner when someone saves a
place. Its menu entry is the integration lead's (`navGroups.ts`); until then the page shows under More.
