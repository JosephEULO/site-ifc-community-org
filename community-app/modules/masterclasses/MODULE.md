# Masterclasses (`masterclasses`)

Collective+ module 05 (docs/collective-plus/modules/05-masterclasses), built as LEARN-002 on Dec 30, 2026.

## What it is

Expert-led sessions with a recording members can watch later. As the plan says, a masterclass is not a separate system:
it is an existing event plus an instructor (a member or a guest), an optional recording link once it has ended, and a
choice of whether the recording needs Collective+ Emerging. Members sign up through the event page as usual.

## Switch and level

- Switch: `masterclasses`, a **feature** under `events`. Starts **off**; a missing row reads off, for the team too.
- Member level: `{ "min": "community" }`: the page is open to every member. A masterclass marked "Collective+" shows its
  recording only to Collective+ Emerging and up (`PLUS_RULE` in `worker/routes.js`, checked with `levelAccess`).
- Staff (moderators and the Super Admin) manage masterclasses once the switch row exists.

## How it is built

| Part | Where |
|---|---|
| Pages | `ui/MasterclassesScreen.tsx` (`/learn/masterclasses`), `ui/ManageScreen.tsx` (`/learn/masterclasses/manage`) |
| Calls | `client/api.ts` → `worker/routes.js`, all under `/m/masterclasses/` |
| Table | `masterclasses` (one row per event; `migrations/0190_masterclasses.sql`, block 0190–0199). The site's `events` table is not changed. |
| Words | `i18n/{en,es,fr,pt}.json` (namespace `mod_masterclasses`) |
| Tests | `tests/unit`, `tests/ui`, `tests/worker`, `tests/e2e` |

Routes: `GET /list` (upcoming and past), `GET /item/:eventId`, and for staff `GET /manage/events` (events from the last
180 days on), `PUT /manage/:eventId` (instructor by handle, member id or guest name; recording link, https only;
Collective+ or not), `DELETE /manage/:eventId` (the event stays). Every staff change is in the Audit log
(area `masterclasses`).

Members are shown public events only (not a Room's private events), approved, not removed and not demo; a Challenge's
kickoff or screening event only while Challenges is on; and nothing while the owner's member level for Events keeps the
member out of events. An instructor is
shown as a member only while their profile is live (not deleted, removed, an AI account or hibernated) and neither side
has blocked the other; otherwise the guest name, if any, is shown.

A recording is a plain link: the Collective+ lock hides the link in the app, but it doesn't stop someone who has the link
from passing it on. Treat it as a members' convenience, not as protected video.

## With everything off

Before its migration runs and while the switch has no row, every route answers 404 `module_off`, for the team too.
Switched off (or with Events off), members get 404 and the data stays.

## Not in this module (needs the integration lead or a decision)

- A "Masterclass" badge on event cards and a Masterclass choice in the event form: both are in the Events screens
  (shared site code). The masterclass list is reachable through `/learn/masterclasses` meanwhile.
- A "Masterclasses" entry in the Level-Up menu group (navGroups.ts, lead-owned).
- Owner question from the plan: host recordings on Cloudflare Stream, or links to YouTube/Vimeo. Built for links now.
