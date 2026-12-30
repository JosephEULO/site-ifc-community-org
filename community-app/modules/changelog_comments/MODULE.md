# Changelog comments (`changelog_comments`)

Made with `pnpm new:module` for PILOT-CL-001 (docs/beta/BETA-PROGRAM.md, "Changelog comments": comment, 👏, ✓ Works for
me, ⚠ Report as bug, team replies highlighted).

## What it is

On a published `/changelog` item, members comment, add 👏 (once each) and, on a fix, tap **✓ Works for me**. With Pilot
points (`beta_points`) on, ✓ Works for me records "Fix checked" (2, raised by the multiplier in effect) once per member
and item through the ledger (builder.js recordFixCheckedPoints); taking it back takes the points back. A member turns
their **own** comment into a bug report (**⚠ Report as bug**): the same report Report a bug files (Support inbox, team
email, ten a day; feedback.js fileBugFromText), once. Comments by moderators and Super Admins are marked "Team". A member
deletes their own comment; the team deletes any. Thirty comments a day per member. Guests see only the counts on the
changelog.

## Switch and level

- Switch: `changelog_comments`. Starts **off**; a missing row reads off.
- Parent: `changelog`.
- Member level: `{ "min": "community" }`.

## How it is built

| Part | Where |
|---|---|
| Page | none of its own: the changelog's page shows comments and buttons while this is on |
| Calls | `/m/changelog-comments/...` (`worker/routes.js`) |
| Tables | `changelog_comments`, `changelog_claps`, `changelog_works` (`migrations/0420_changelog_comments.sql`, block 0420–0429) |
| Tests | `tests/unit`, `tests/worker`, `tests/e2e` |

## With everything off

No route answers (404 module_off), the changelog shows no counts, and the tables are not read. A member's comments, 👏
and ✓ go with them when their account is deleted (memberLinks.js).
