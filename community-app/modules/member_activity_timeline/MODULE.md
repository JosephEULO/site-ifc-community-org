# Member activity timeline (`member_activity_timeline`)

Built by ECO-001 (ecosystem modules, Dec 30, 2026). DEV protocol 3.2.0.

## What it is

Each member has a timeline of what they have already done in the open on the site, newest first: when they joined, their
posts outside Rooms (shown to everyone or to members), the projects and challenges they started or joined, and the events
they host (approved, not cancelled), each with a link to it. It pages 25 at a time with Show older.

It only ever lists what any signed-in member could already find on the site. Never on it: anything in a Room, private
messages, votes, saves, bookmarks, blocks, hidden or binned items, demo items, projects waiting on a moderator's look
at a report, pending or cancelled events, and anything from Projects, Challenges or Events while that area is switched off.

Each member chooses who sees theirs: **Only you** (where everyone starts, and what no choice means) or **Members of the
Collective**. Someone you have blocked, or who has blocked you, sees "This timeline isn't shown", the same as for a member who
keeps theirs to themselves, a deleted or hibernated member, or a handle that isn't here. The team has no way past a member's
choice here. This is not the Admin member activity page (ACT-001, `/admin/members/:id/activity`), which is for the team.

## Switch and level

- Switch: `member_activity_timeline`, off (a missing row reads off). Admin › Modules and the Super Admin catalog list it.
- Level: `{ "min": "community" }`: every signed-in member once it is on. The owner's setting in `module_access` wins.

## How it is built

| Part | Where |
|---|---|
| Pages | `ui/Screen.tsx`: `/timeline` (mine, with Who sees your timeline) and `/timeline/:handle` (another member's) |
| Calls | `client/api.ts` → `worker/routes.js` (one `union all` over posts, projects, project_members and events, cursor `at|kind:id`) |
| Routes | `GET/PUT /m/member-activity-timeline/me`, `GET /m/member-activity-timeline/u/:handle` |
| Tables | `member_activity_timeline_prefs` (`migrations/0100_member_activity_timeline.sql`, block 0100–0109); reads profiles, posts, projects, project_members, events, member_blocks and member_activity (no change to any) |
| Words | `i18n/{en,es,fr,pt}.json` (namespace `mod_member_activity_timeline`) |
| Tests | `tests/unit`, `tests/ui` (Vitest project `member_activity_timeline`), `tests/worker`, `tests/e2e` (the real Worker) |

Changing who sees it is refused in View as.

## With everything off

Every route answers `404 module_off` (with no switch row, to everyone, the Super Admin too); the pages are not mounted.

## Not in this version

A link from each profile page to the member's timeline (the profile page is a shared file; the integration lead's), Rooms
activity for fellow Room members, comments, and badges. Its menu entry is the integration lead's (`navGroups.ts`).
