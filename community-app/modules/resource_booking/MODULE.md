# Resource booking (`resource_booking`)

Built by ECO-001 (ecosystem modules, Dec 30, 2026). DEV protocol 3.2.0.

## What it is

Spaces and kits members share for others to book for a shoot or a session: a studio, an edit suite, a rehearsal room, a
sound booth, a screening room, a gear kit or something else. Each has a name, its kind, the area, how many people it fits,
what it is like, house rules, when it is usually available, the notice needed (0–336 hours, default 24) and the longest
booking (1–72 hours, default 8). Up to 10 live per member.

Another member asks for a time (a day, a start and an end, picked in their own time zone and sent in UTC) and says what it
is for. A time can't overlap an accepted booking, must respect the notice and the longest booking, and must be within 180
days. The owner accepts or declines; accepting declines the open requests it overlaps. The member who asked can cancel a
waiting or accepted booking; the owner can cancel an accepted one with a reason. Other members see only which times are
taken, never who booked. The owner can pause booking, change it, archive it (which declines open requests) or bring it back.

**IFC takes no payments.** Nothing stores a price, a fee or a deposit; the pages say so. Contact goes through the member's
profile (Message).

A moderator or the Super Admin can hide one with a reason the owner sees, and show it again (it goes back to how it was: open, paused or archived); each
writes one Audit log line.

## Switch and level

- Switch: `resource_booking`, off (a missing row reads off). Admin › Modules and the Super Admin catalog list it.
- Level: `{ "min": "community" }`: every signed-in member once it is on. The owner's setting in `module_access` wins.

## How it is built

| Part | Where |
|---|---|
| Pages | `ui/Screen.tsx` (`/bookings`: Spaces and kits, My spaces, My bookings, Share a space), `ui/ResourceScreen.tsx` (`/bookings/:id`), shared pieces in `ui/shared.tsx` |
| Calls | `client/api.ts` (with `localToUtc`) → `worker/routes.js` |
| Routes | `GET/POST /m/resource-booking/resources`, `GET/PUT …/resources/:id` (PUT also opens or pauses), `POST …/resources/:id/archive`, `POST …/resources/:id/hide` (moderator, audited), `POST …/resources/:id/requests`, `PUT /m/resource-booking/requests/:id` (accept, decline, cancel), `GET /m/resource-booking/requests/mine` |
| Tables | `resource_booking_resources`, `resource_booking_requests` (`migrations/0140_resource_booking.sql`, block 0140–0149) |
| Words | `i18n/{en,es,fr,pt}.json` (namespace `mod_resource_booking`) |
| Tests | `tests/unit`, `tests/ui` (Vitest project `resource_booking`), `tests/worker`, `tests/e2e` (the real Worker) |

## Privacy

Resources and requests of members in a block with the viewer (either way), and of deleted, trashed or hibernated members, demo people
and AI guides, never show. A member in a block can't book, and a request from before a block can't be accepted. Requests
are seen only by the member who asked and the owner; everyone else sees only the taken times.

## With everything off

Every route answers `404 module_off` (with no switch row, to everyone, the Super Admin too); the pages are not mounted.

## Not in this version

Weekly opening hours that the booking form checks against, telling the owner about a new request and the member about the
answer (needs a shared notification hook), calendar invites, and a chapter or IFC itself as a resource's owner. Its menu
entry is the integration lead's (`navGroups.ts`); until then the page shows under More.
