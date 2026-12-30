# Changelog (`changelog`)

Made with `pnpm new:module` for PILOT-CL-001 (docs/beta/BETA-PROGRAM.md build step 6, "`/changelog` with credit
(opt-out)").

## What it is

The public `/changelog`: the fixes, features and improvements the team ships, newest first, each thanking the members
whose bug reports or ideas led to it. Anyone can read it, signed in or not.

- **Credit** comes only from a bug report the team confirmed (triage) or an idea the team accepted (Planned, Building or
  Done, not a duplicate or spam), linked to the item. Names only: the display name, never a handle, photo, email, link
  or id, and never AI, demo, deleted or trashed accounts.
- **Credit is opt-out** (the plan): a signed-in member turns it off or back on with one button on the page
  (`changelog_prefs`). The Super Admin sees how many people asked not to be named, never who.
- **The Super Admin** writes items on the page as drafts (kind, title, what changed, the day it shipped, the bug reports
  and ideas it came from, by id), publishes, unpublishes, retires and puts back. Every change is one Audit log line.

## Switch and level

- Switch: `changelog`, in Admin › Modules and the Super Admin site. Starts **off**; a missing row reads off.
- No parent. Member level `{ "min": "community" }`; guests can read.
- Comments, 👏 and ✓ Works for me are their own switch, `changelog_comments`.

## How it is built

| Part | Where |
|---|---|
| Page | `ui/Screen.tsx` (`changelog`) |
| Calls | `client/api.ts` → `/m/changelog/...` (`worker/routes.js`) and the comments' `/m/changelog-comments/...` |
| Tables | `changelog_items`, `changelog_links`, `changelog_prefs` (`migrations/0410_changelog.sql`, block 0410–0419) |
| Words | `i18n/{en,es,fr,pt}.json` (namespace `mod_changelog`; the comments' words live here too) |
| Tests | `tests/unit`, `tests/ui` (Vitest), `tests/worker`, `tests/e2e` |

## With everything off

No route answers (404 module_off), the page is hidden, and no table is read. There is no menu link yet: the integration
lead adds one (coordination registry, section 5).
