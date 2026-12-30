# Availability calendar (`availability_calendar`)

TALENT-001, spec `docs/collective-plus/modules/14-availability-calendar` (branch `claude/beta-program-docs-1797569802`).

## What it is

Profile › Availability (`/availability`). Collective+ Talent, Creator and Studio members mark date ranges as **Available**
or **Booked**, so they're found for the right shoots. Every signed-in member can see when a listed member is free over
the next 90 days (a summary route for the profile): the Available ranges only. Notes and Booked dates are the member's
own, because they can say when someone is away. Collective+ Creator and Studio members, and the team, can search Actors & Crew for people who
marked every day of a date range as Available and none of it as Booked.

It extends the availability Actors & Crew already has (`talent_listings.availability`: open, from, booked); it is not a
new system, so it folds under Actors & Crew (`talent`).

## Switch and level

- Switch: `availability_calendar`, a feature of `talent` (Actors & Crew), group People. Starts **off**; a missing row
  reads off, and with no row the routes answer 404 to everyone, the team too. While Actors & Crew is off, this is off.
- Level: `{ "pick": ["talent", "creator", "studio"], "below": "view" }`. Below it, the page shows with the "Part of
  Collective+" note and its calls are refused (403). Searching by dates needs Creator or Studio (`SEARCH_RULE`), checked
  on the data service; the Talent & Creator path holds Creator. The owner can change the module's level in Admin › Modules.

## How it is built

| Part | Where |
|---|---|
| Page | `ui/Screen.tsx` (path `availability`) |
| Calls | `client/api.ts` → `worker/routes.js` |
| Date rules | `worker/ranges.js` (no database; shared by the Worker and the app's tests) |
| Table | `availability_ranges`, `migrations/0130_availability_calendar.sql` |
| Words | `i18n/{en,es,fr,pt}.json` (namespace `mod_availability_calendar`) |
| Tests | `tests/unit`, `tests/ui` (Vitest project `availability_calendar`), `tests/worker`, `tests/e2e` (the real Worker) |

| Route | Who | What |
|---|---|---|
| `GET /m/availability-calendar/me` | Talent, Creator, Studio | Your ranges that haven't ended |
| `PUT /m/availability-calendar/me` | Talent, Creator, Studio | Replace them: `{ ranges: [{ starts_on, ends_on, state, note }] }` |
| `GET /m/availability-calendar/member/:id` | any signed-in member | `{ next_available, ranges }` for the next 90 days: Available ranges only, no notes (the member sees their own in full); only for members listed in Actors & Crew whose own level includes the calendar |
| `GET /m/availability-calendar/search?from=&to=&side=` | Creator, Studio, the team | Listed members free on every day asked (60 at most; up to 120 days) |

Rules the data service applies on save: dates are real `YYYY-MM-DD` days, start before end, up to two years ahead, at
most 60 ranges; ranges that ended before yesterday (UTC) drop off; overlapping or touching ranges of the same kind merge;
where Available and Booked overlap, Booked wins and Available keeps the days around it.

Out of sight to everyone but the team: deleted, removed (trashed) and AI accounts; demo people while demo content is off;
hibernated members (account hibernation on, or Member actions' hibernate); members who blocked the viewer or whom the
viewer blocked. The date search also checks that each listed member's own level still includes the calendar.

Nothing here is a staff action, so nothing goes to the Audit log.

## Waiting on the integration lead (shared files, not edited here)

- A date filter on the Actors & Crew page itself (`src/features/...` talent search, `community.js findTalent`): until
  then the search lives on this page. The route above is what that filter would call.
- An "Availability" link under Profile / the menu (navGroups.ts), and the summary on the profile page.

## With everything off

No route answers (404), the page isn't mounted, nothing is queried. Turning it off keeps every saved range.

## Protocol

DEV Master Protocol v3.2.0. Build log and CURRENT-STATUS.md are kept by the build log keeper thread; this module's
entries are reported there.
