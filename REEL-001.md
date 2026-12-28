# REEL-001: demo reels in a pop-up card (records)

Kept apart from the shared logs because other open pull requests edit those (the way ROLL-210.md does). Append only.

## Plan and impact assessment
- [2026-12-28T16:30:25+00:00 | Claude Code (cloud) | claude-duet | model not recorded | site-ifc-community-org | agent/claude-duet/reel-001-reel-popup | REEL-001 | In progress] Owner, Nov 26, 2026: "Allow demo reel videos to open in a pop up card to play"; Dec 28, 2026, asked whether to finish it or drop it: "Yeah. Finish it." Merging, releasing and switching it on each need their own yes.
- Recovery point: branch at 9ba04bf5 (local and GitHub the same), clean worktree, no stashes; main at 58554aa8.
- Scope: a switch `reel_popup` (off), the pop-up card in `features/richtext`, and the four places a reel plays: profile reels, Featured Work, Actors & Crew cards, casting applications. No migration, table, route, Worker setting or new package.
- Boundaries: `features/richtext` owns the card; the other features use its exports. Players still come only from `core/richtext` `embedFromUrl`.
- Owner rules: R-001 (switch in Admin and in the catalog the Super Admin site reads, off to start, tested); R-002 (added lines checked before the push); R-005 (React Native first) doesn't say what happens to apps that already exist on the web, and this is one, so the phone app is not changed here; R-006 (sizes below).
- Undo: switch it off, or revert the merge.

## Build log
- [2026-12-28T16:30:25+00:00 | REEL-001 | Built] Main merged into the branch (six files in conflict: `adminStore.ts`, `Applications.tsx`, `admin.json` in en, es, fr and pt; both sides kept). Added what main has asked of a switch since November: its group, its level and the catalog copy.
- Correction to the pull request's first description: it said to add the switch to the data service's `SEEDED_OFF`. That list is only for switches a migration seeds, and `pre-migration-switches.test.mjs` refuses any other. The gap it meant is real (with no row, the first turn-on left no audit line), so `admin.js` has a small list of its own, `OFF_WITHOUT_ROW`.

## Error log
- [2026-12-28T16:30:25+00:00 | REEL-001 | ERR-REEL001-001] Severity low, never live. A `blob:` address went to the player and to a download link exactly as it was written. Now it plays only when it is a file this same page holds, and the address is rebuilt from the file's id. This is the only path in this change that used an address without rebuilding it, and CodeQL's four alerts (86, 87, 88, 89) all sit where it ended up. They stay open for the owner.
- [2026-12-28T16:30:25+00:00 | REEL-001 | ERR-REEL001-002] Severity medium, never live. The November build predates self-tapes. Merged as it was, a self-tape sent to a casting call would have played on the page, against the owner's decision of Dec 18, 2026 that tapes are only ever a plain link. A call that asks for self-tapes now always keeps the plain link.
- [2026-12-28T16:32:46+00:00 | REEL-001 | Correction to ERR-REEL001-001] The four CodeQL alerts did not come from the `blob:` path alone: the scan of 5cb2ca3e, with that path closed, still shows them (now `MediaEmbed.tsx` 41 twice and 103, `ReelPopup.tsx` 73). What is left is an ordinary link that `embedFromUrl` has checked: only https, no user name or password, a video file's address on its own host, or a YouTube or Vimeo player rebuilt from its id. My reading, not an independent one: false alarms. A test now holds that rule. They stay open for the owner.
- [2026-12-28T16:45:37+00:00 | REEL-001 | ERR-REEL001-003] Severity low, never live. On Actors & Crew, a screen reader would have heard "opens in a new tab" on the button that opens the card. The button now says "Play the reel" and whose it is; the plain link keeps its words.

## Verification log
- Waiting: GitHub's full run on the pushed commit, a real browser at phone, foldable and computer sizes, and a separate agent's review.
- [2026-12-28T16:45:37+00:00] Added `community-app/e2e/reel-popup.spec.ts`: the card at twelve screen sizes from R-006 (phones, iPhone Duo and Galaxy Fold closed and open, iPad, computer), with the video site answered inside the test. Written without running it here (the app's packages are not installed in this workspace); GitHub's full run is its first run. The full run on 5cb2ca3e (52337363660) was replaced by the one on this commit before its tests finished; its type check had passed.
- [2026-12-28T17:15:58+00:00] GitHub's full run on b9b2070f passed (run 52340056619): types, 2,888 app tests (17 skipped, none of them this change's), 240 browser tests including the six new ones at twelve screen sizes, the app build, the data service's production bundle (dry run) and its 1,298 tests. CodeQL still lists the four alerts; they stay open for the owner.
- [2026-12-28T17:15:58+00:00] Merged main at 0aad28dc (#169, the invitation email) with no conflict; no file is changed by both. The full run starts again on this commit, and a separate agent reviews it. Its result goes in the pull request's text, so the reviewed commit stays the last one.
- Still waiting: the owner's look at a preview, and the owner's yes for the alerts, the merge, the release and the switch, each on its own.
