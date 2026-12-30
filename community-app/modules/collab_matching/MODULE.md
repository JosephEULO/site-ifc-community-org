# Beginners welcome (`collab_matching`): Collective+ module 07

Beginner-friendly collaboration matching, built as a feature of **Projects** (not a new system), as the Collective+ plan
(`docs/collective-plus/modules/07-collaboration-matching/`, branch `claude/beta-program-docs-1797569802`) asks.

## What it is

- A project owner marks a project **Beginners welcome**, picks up to 8 roles they'd teach (none = any role) and writes a
  short note (280 characters).
- **Collective+ Emerging** members (and up, by the level in force) see every Beginners welcome project, filtered by role
  and place, and a **Projects that welcome you** list ranked by the roles and place on their own profile.
- **I'd like to help** is checked by this module, then sent through the site's own join path
  (`POST /projects/:id/join-requests`), so the Projects rules (its level, open projects, one pending request, 20 a day),
  the join request and the owner's `join_request` notification with its push are exactly the usual ones. The module then
  records that the request came from here (`POST …/projects/:id/help/sent`). The owner accepts or declines it on this
  module's owner page or wherever join requests are answered (`POST /join-requests/:id/answer`): accepting puts the
  member on the team exactly as any request does. The member can withdraw it the usual way too.
- Below the level, members see the list as a preview (the look-only note) and can't offer.

## Privacy: matching uses only what people chose to share

- The member's side: the roles on their profile, and their profile location **only while "Show my location" is on**.
  Nothing is inferred or stored about them; the picks are worked out when the page is opened.
- The project's side: what the owner wrote (roles to teach, note, the project's own location).
- Never shown: hidden, trashed, closed, reported or challenge projects, projects in a private Room, and owners who are
  deleted, trashed, demo, AI or hibernated (while hibernation is on). A block either way hides both sides.
- An owner whose "Who can message me" is **Nobody** can't be sent offers. Any other setting can: marking a project
  Beginners welcome is the owner inviting offers on it.
- Owners see only the offers on their own project. Offers are limited to **5 a day** per member (and the site's 20 join
  requests a day still applies).

## Switch and level

- Switch `collab_matching`, a **feature of Projects** (Projects off = this off), menu group Work. **Off**; a missing row
  reads off, and with no row every route answers 404 to everyone.
- Level: `{ "min": "emerging", "below": "view" }`. The owner's setting in Admin › Modules (`module_access`) wins.
- Marking a project needs no level: any owner can welcome beginners while the switch is on.
- Turning it off hides everything and keeps the data; turning it back on brings it back as it was. Unmarking a project
  keeps the offers already sent (they are join requests the owner can still answer).

## How it is built

| Part | Where |
|---|---|
| Pages | `ui/Screen.tsx` (`/beginners-welcome`), `ui/OwnerScreen.tsx` (`/beginners-welcome/project/:id`) |
| Calls | `client/api.ts` → `worker/routes.js` |
| Routes | `GET /m/collab-matching/projects` (`?role=`, `?near=`), `GET …/for-me`, `GET …/mine`, `GET …/roles`, `GET`/`POST …/projects/:id/welcome`, `POST …/projects/:id/help` (the checks), `POST …/projects/:id/help/sent` (the record), `GET …/projects/:id/helpers` |
| Matching | `worker/match.js` (place words, role ids, scores) |
| Tables | `collab_matching_projects`, `collab_matching_interest` (`migrations/0150_collab_matching.sql`, block 0150–0159; additive, no existing table changed, no switch row seeded) |
| Words | `i18n/{en,es,fr,pt}.json` (namespace `mod_collab_matching`) |
| Tests | `tests/unit`, `tests/ui` (Vitest project `collab_matching`); `tests/worker`, `tests/e2e` (the real Worker) |

## Waiting on the integration lead (shared files this module doesn't edit)

- A **Beginners welcome** filter or link on the Projects page, and an owner's link on a project page, to
  `/beginners-welcome` and `/beginners-welcome/project/:id`.
- A **Projects that welcome you** card on Discover for Emerging members.
- A menu entry (Work group) for `/beginners-welcome`.
- A weekly **Projects that welcome you** notice or email needs the scheduler; today the list is worked out when opened.

## Not in scope

Suggesting a mentor on the project (the plan's open question; module 06 isn't built yet).

## Protocol

DEV protocol 3.2.0 (AGENTS.md). Build log and live status are kept by the build log keeper; see the PR for evidence.
