# CHSPACE-001: every chapter's Room starts with the same seven features

Records for this task, kept in one file because other open pull requests edit the shared logs (as COVER-001 does).
Owner's ask, Dec 31, 2026: decide which features each chapter's Space gets. The answer, after a mock-up: "All seven".

## BUILD-PLAN supplement: scope and impact

- [2026-12-31T20:14:10-05:00 | Claude Duet | Anthropic cloud session | model not recorded | CHSPACE-001 | In progress] Branch `agent/claude-duet/chspace-001-chapter-space-features` from main bb860406.
- **The seven:** Activity, Events, Member list, Discussions, Welcome, Casting & Jobs and Room Chat.
- **Before.** A chapter's Room was made with no `space_modules` rows, so the first four read as on and all eight Room features as off.
- **Change.** `roomStatements` in `cloudflare/data/src/modules/chapters.js` also writes a switched-on row for each of `CHAPTER_ROOM_FEATURES` (`welcome`, `casting_jobs`, `room_chat`), in the same batch as the Room.
- **Both ways a chapter gets its Room use it:** adding a chapter, and "Create n Rooms" in Admin > Chapters (`POST /chapters/rooms/backfill`).
- **Not changed:** Rooms already made, a Space the Super Admin picks for a chapter, and Rooms that aren't a chapter's. Nothing is switched on again later: a feature switched off in Admin stays off.
- **Switches.** No new one: the parent switch is `chapter_rooms`, and each feature keeps its own switch per Room in Admin (R-001).
- No migration, route or permission change. No module boundary or contract changes; MODULE-REGISTRY.md is unchanged.
- The words on the `chapter_rooms` switch name the seven, in English, Spanish, French and Portuguese. Spanish, French and Portuguese use the feature names already in the app; no native speaker has read them.
- Rollback: revert the merge. Rooms made meanwhile keep their rows; each feature can be switched off in Admin.

## BUILD-LOG supplement

- [2026-12-31T20:14:10-05:00 | Claude Duet | Anthropic cloud session | model not recorded | CHSPACE-001 | Built, full tests to run on GitHub] Tests first: two in `cloudflare/data/test/chapter-rooms.test.mjs` failed without the change and all eight pass with it. They cover a new chapter, the backfill, a picked Space, and a feature switched off later.
- How it was run here: the app's packages are not installed in this session, so the Worker's own code ran in Node with a small stand-in for its local database, not in the project's test runtime. Every data service test file was run that way with and without the change: the same results both times (1,188 pass; 259 can't run on the stand-in, with or without the change). That is a comparison, not a pass of the full suite.
- `moduleCatalog.js` is a generated file; its one line was changed by hand to match `adminStore.ts` and compared with it. `catalog.sync.test.ts` checks it on GitHub.

## Notes for later

- Casting & Jobs is empty in a new Room until its moderators pick the departments it shows (Admin tab of the Room). It filters by department, not by city.
- A chapter with guest preview on shows its Room's five newest Activity posts, read only, to people outside the chapter (`chapterWall.js`). That was so before this change.
- LANG-015 (#166) and LANG-016 (#217) add languages with their own copy of the `chapter_rooms` words; those copies still name the old four.
