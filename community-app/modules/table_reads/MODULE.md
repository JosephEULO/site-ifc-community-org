# Table reads (`table_reads`)

TALENT-001, spec `docs/collective-plus/modules/12-table-reads` (branch `claude/beta-program-docs-1797569802`).

## What it is

Events › Table reads (`/table-reads`, `/table-reads/:eventId`). Writers get their script read; performers get to read.
The host of an event (its creator) turns it into a table read: the script's title, the characters, and the **sides**
(the pages to read, as text and/or an https link). Members ask to read a character, with an optional note; the host
confirms or declines. A character has one reader unless the host allows more (1 to 10). The sides show only to the host
and the readers they confirmed.

It is a feature of Events, not a new event system: the date, place, online link and RSVPs stay the event's own. For now
only approved events outside a Room can be table reads, so every reader can see the event.

## Switch and level

- Switch: `table_reads`, a feature of `events`, group Rooms & Events. Starts **off**; a missing row reads off, and with no
  row the routes answer 404 to everyone, the team too. While Events is off, this is off.
- Level: `{ "pick": ["talent", "creator", "studio"], "below": "view" }` (Talent and Creator, Studio included). Below it
  the pages show with the "Part of Collective+" note and the calls are refused (403).

## How it is built

| Part | Where |
|---|---|
| Pages | `ui/Screen.tsx` (list, `table-reads`), `ui/ReadScreen.tsx` (one read, `table-reads/:eventId`) |
| Calls | `client/api.ts` → `worker/routes.js` |
| Tables | `table_reads`, `table_read_roles`, `table_read_signups`, `migrations/0260_table_reads.sql` |
| Words | `i18n/{en,es,fr,pt}.json` (namespace `mod_table_reads`) |
| Tests | `tests/unit`, `tests/ui` (Vitest project `table_reads`), `tests/worker`, `tests/e2e` (the real Worker) |

| Route | Who | What |
|---|---|---|
| `GET /m/table-reads` | level | Upcoming table reads (from yesterday on), plus your own events you can turn into one |
| `GET /m/table-reads/:id` | level | One table read; sides only for the host and confirmed readers; asks only for the host and the team |
| `PUT /m/table-reads/:id` | the event's creator | Make or change it: `{ script_title, about, sides, sides_link, roles: [{ id?, name, about, seats }] }` |
| `DELETE /m/table-reads/:id` | host, or the team (audited) | Back to a plain event |
| `POST /m/table-reads/:id/roles/:role/signup` | level | `{ note }` to ask, `{ withdraw: true }` to withdraw (3 asks per read at most) |
| `POST /m/table-reads/:id/roles/:role/confirm` | host, or the team (audited) | `{ member, decision: confirm | decline | reset }` |

Rules: characters need distinct names (40 at most); roles kept by id keep their sign-ups; a host can't lower a
character's readers below those already confirmed; sign-ups close once the event starts; a declined ask stays declined.
Out of sight to everyone but the team: deleted, removed and AI accounts, demo people while demo content is off,
hibernated members, and anyone the viewer blocked or who blocked the viewer (a blocked member doesn't see the host's
table reads at all). A team member removing a table read, or confirming or declining for a host, is one Audit log line.

## Waiting on the integration lead (shared files, not edited here)

- A "Table reads" filter or tab on the Events page, and "Make it a table read" on an event the member hosts
  (both link to `/table-reads/:eventId`). Until then hosts start from the Table reads page.
- A menu entry for `/table-reads` (navGroups.ts).
- Sides as a private uploaded file (needs the media service's private files; kit modules have no door to it yet).
- A notification to the host when someone asks, and to the reader when confirmed.

## With everything off

No route answers (404), the pages aren't mounted, nothing is queried. Turning it off keeps every table read.

## Protocol

DEV Master Protocol v3.2.0. Build log and CURRENT-STATUS.md are kept by the build log keeper thread.
