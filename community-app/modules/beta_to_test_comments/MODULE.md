# Pilot HQ: To test comments (`beta_to_test_comments`)

PILOT-HQ-002 (owner, Dec 30, 2026: "Start it"; docs/beta/BETA-PROGRAM.md, To test: "a comment thread on each").

## What it is

A comment thread on each Pilot HQ › To test item, at `/beta-hq/to-test/<item id>`. Testers say what they found or ask
how something should work, and the team answers there. Members post plain-text comments (up to 1,000 characters,
30 a day) and delete their own. A Moderator or the Super Admin can take down anyone's comment; each take-down of someone
else's is one Audit log line (ids only, never the words). Comments from Moderators and the Super Admin are marked Team.
Comments earn no points. A retired item's thread can still be read but takes no new comments. Blocks count both ways
(a member never sees comments from someone they blocked or who blocked them), and comments by members who are
suspended, hibernated, trashed or deleted are hidden; the team (not in View as) still sees them to moderate. Deleting a
member deletes their comments. If To test or Pilot HQ is switched off, the page says comments are switched off.

The To test page shows a **Comments** link on each item while this switch is on.

## Switch and level

- Switch: `beta_to_test_comments`, in Admin › Modules and the Super Admin site. Starts **off**; a missing row reads off.
- Parent: `beta_hq` (Pilot HQ). A kit feature's parent must be a module, so the routes also read To test's switch
  (`beta_to_test`) and Pilot Builder points (`beta_builder_scorecard`): while any of them is off, this is off too.
- Member level: community (`module.json` `level`).

## How it is built

| Part | Where |
|---|---|
| Page | `ui/Screen.tsx`, route `beta-hq/to-test/:itemId` |
| Calls | `client/api.ts` → `worker/routes.js`: `GET`/`POST /m/beta-to-test-comments/items/:id`, `POST /m/beta-to-test-comments/comments/:id/remove` |
| Table | `beta_to_test_comments` (`migrations/0460_beta_to_test_comments.sql`, block 0460–0469). Reads To test's `beta_to_test_items` (its sibling's table) and never changes it. |
| Words | `i18n/en.json`, `es.json`, `fr.json`, `pt.json` (namespace `mod_beta_to_test_comments`) |
| Tests | `tests/unit`, `tests/ui` (Vitest), `tests/worker`, `tests/e2e` (the real Worker) |

## With everything off

Before migration 0460 runs and while the switch is off, no route answers (404) and the To test page shows no Comments
link. Nothing is read or written.

## Put live

Apply `0460_beta_to_test_comments.sql`, then turn on `beta_to_test_comments`. Rollback: switch off (comments are kept),
or revert; the migration only adds one table.
