# Gear exchange (`gear_exchange`)

Built by ECO-001 (ecosystem modules, Dec 30, 2026). DEV protocol 3.2.0.

## What it is

Film gear members **lend, give away or swap** with each other: cameras, lenses, lights, grip, sound, monitors, power,
storage, costumes and props. Each item has what it is, its kind, the offer, its condition, the pick-up area (city or
neighbourhood) and details (and, for a swap, what the owner wants for it). Up to 40 live items per member.

Another member sends a request with a message (and the first and last day they need it, for a loan). Only the owner and
the sender see a request. The owner accepts or declines: accepting a loan marks the item lent until the last day asked for,
accepting a give or a swap marks it given, and either declines the other open requests. The owner marks a loan returned,
which makes the item available again. The sender can cancel an open request. Archiving or hiding an item declines its
open requests.

**No money changes hands through IFC.** Nothing stores a price, a fee or a deposit; the pages say so. Contact goes through
the member's profile (Message).

A moderator or the Super Admin can hide an item with a reason the owner sees, and show it again (it goes back to how it was: available,
lent, given or archived, so a loan out can still be marked returned); each writes one Audit log line.

## Switch and level

- Switch: `gear_exchange`, off (a missing row reads off). Admin › Modules and the Super Admin catalog list it.
- Level: `{ "min": "community" }`: every signed-in member once it is on. The owner's setting in `module_access` wins.

## How it is built

| Part | Where |
|---|---|
| Pages | `ui/Screen.tsx` (`/gear`: Available gear with search and filters, My gear, My requests, List gear), `ui/ItemScreen.tsx` (`/gear/:id`), shared pieces in `ui/shared.tsx` |
| Calls | `client/api.ts` → `worker/routes.js` |
| Routes | `GET/POST /m/gear-exchange/items`, `GET/PUT …/items/:id`, `POST …/items/:id/archive`, `POST …/items/:id/hide` (moderator, audited), `POST …/items/:id/requests`, `PUT /m/gear-exchange/requests/:id` (accept, decline, returned, cancel), `GET /m/gear-exchange/requests/mine` |
| Tables | `gear_exchange_items`, `gear_exchange_requests` (`migrations/0120_gear_exchange.sql`, block 0120–0129; one open request per member per item) |
| Words | `i18n/{en,es,fr,pt}.json` (namespace `mod_gear_exchange`) |
| Tests | `tests/unit`, `tests/ui` (Vitest project `gear_exchange`), `tests/worker`, `tests/e2e` (the real Worker) |

## Privacy

Items and requests of members in a block with the viewer (either way), and of deleted, trashed or hibernated members, demo people and
AI guides, never show. A member in a block can't send a request, and a request from before a block can't be accepted.
Requests are seen only by their sender and the item's owner. The hide reason is shown only to the owner and the team.

## With everything off

Every route answers `404 module_off` (with no switch row, to everyone, the Super Admin too); the pages are not mounted.

## Not in this version

Photos, notifying the owner of a new request (needs a shared notification hook), a reminder when a loan's last day passes,
and ratings. Its menu entry is the integration lead's (`navGroups.ts`); until then the page shows under More.
