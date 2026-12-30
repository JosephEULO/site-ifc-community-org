# Creative Coffee (`creative_coffee`)

Built by ECO-001 (ecosystem modules, Dec 30, 2026). DEV protocol 3.2.0.

## What it is

Members opt in to be paired at random with another member for a short coffee chat, on video, in person or either, to meet
people across crafts. When they join they say how they'd like to meet, their area (optional, used to pair in-person chats
nearby) and what they'd love to talk about (optional). They can change that, pause (not paired until they come back) or
leave (their past pairs stay in their partners' history).

The Super Admin starts a **round** on the page (one open at a time; dates default to today plus two weeks, up to 60 days)
and closes it. Starting a round pairs everyone who is in and not paused:

- never two people in a block (either way), and never deleted, trashed, hibernated, demo or AI accounts;
- avoids people paired in the last 3 rounds when it can, prefers people who can meet the same way (video with in person is
  the worst fit), and for two in-person members, the same area;
- an odd one out joins the cheapest pair it can as a trio; someone who can't be placed is left unpaired and told why.

Each member of a pair sees their partner's name, how they'd like to meet, their area and what they'd love to talk about,
nothing else, with a link to message them from their profile, and marks We met or We didn't meet. The Super Admin sees how
many are in and paused, and each round's groups, how many said they met and how many were left unpaired. Starting and closing
a round each write one Audit log line.

## Switch and level

- Switch: `creative_coffee`, off (a missing row reads off). Admin › Modules and the Super Admin catalog list it.
- Level: `{ "min": "community" }`: every signed-in member once it is on. The owner's setting in `module_access` wins.

## How it is built

| Part | Where |
|---|---|
| Page | `ui/Screen.tsx` (`/creative-coffee`: join, this round, past chats, my settings, the Super Admin's round panel) |
| Calls | `client/api.ts` → `worker/routes.js` (`makePairs` is the pairing, a pure function with an injectable random) |
| Routes | `GET/PUT/DELETE /m/creative-coffee/me`, `PUT /m/creative-coffee/pairs/:id/mark`, Super Admin: `GET /m/creative-coffee/admin`, `POST /m/creative-coffee/rounds`, `PUT /m/creative-coffee/rounds/:id/close` (audited) |
| Tables | `creative_coffee_members`, `creative_coffee_rounds` (one open at a time), `creative_coffee_pairs` (`migrations/0170_creative_coffee.sql`, block 0170–0179) |
| Words | `i18n/{en,es,fr,pt}.json` (namespace `mod_creative_coffee`) |
| Tests | `tests/unit`, `tests/ui` (Vitest project `creative_coffee`), `tests/worker` (with the pairing rules), `tests/e2e` (the real Worker) |

## With everything off

Every route answers `404 module_off` (with no switch row, to everyone, the Super Admin too); the page is not mounted.

## Not in this version

Starting rounds on a schedule (needs the shared scheduler) and telling members by email or notification that they have a new
partner (needs the shared notification and email hooks). Until then the Super Admin starts each round and members see their
partner on the page. Its menu entry is the integration lead's (`navGroups.ts`).
