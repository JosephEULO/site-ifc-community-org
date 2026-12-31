# BANNER-002: the ⋯ beside Share on the member banner

Records for this task, kept in one file because other open pull requests edit the shared logs.
Owner's ask, Dec 31, 2026: the round ⋯ should always be next to the Share button, on the same line.

## BUILD-PLAN supplement: scope and impact

- [2026-12-31T04:00:00-05:00 | Claude Duet | Anthropic cloud session | model not recorded | BANNER-002 | In progress] Branch from main 01eb5b00. A layout fix inside the blended banner (`profile_banner_blend`): no new module, switch, database change, words or data.

## BUILD-LOG supplement

- [2026-12-31T04:03:00-05:00 | Claude Duet | Anthropic cloud session | model not recorded | BANNER-002 | Built, awaiting its test run and an independent review]
  - **Cause:** from 1000 px the right side of the banner was capped at 380 px. Your own row (Invite friends, Share, ⋯) is about 300 px; a stranger's (Connect, Message, Share, ⋯) is about 408 px in English and up to 476 px in Portuguese, so the last thing in it, ⋯, dropped to a second line.
  - **Fix:** Share and ⋯ are one piece that never breaks. The cap is 480 px (the link tiles keep 380), and the buttons lose 4 px on each side, so the whole row fits on one line in all four languages and the name keeps the room it had in English.
  - **Phones:** Share is inside ⋯ there, so ⋯ is held beside the last button. Before, on a closed Fold (344 px) a stranger's ⋯ dropped to a line of its own. Where Connect, Message and ⋯ don't all fit beside the picture, Connect takes the first line, and Message and ⋯ the second.
  - **The older layout (`ProfileBannerV2`, shown only while `profile_banner_blend` is off):** on a wide screen its row never wraps, and Share is inside ⋯, so the fault can't show. On a narrow phone its ⋯ can still drop under Connect and Message. Left as it is: nobody sees that layout while the switch is on.

## VERIFICATION-LOG supplement

- [2026-12-31T04:03:00-05:00 | Claude Duet | BANNER-002 | builder's own checks, not an independent review] The tests were saved first, without the fix (29bcf06a); that run (52935744462) stopped at the three new screen tests, before the browser tests. Row widths above were measured with the site's own font files.
- [2026-12-31T04:42:00-05:00 | Claude Duet | BANNER-002 | builder's own checks, not an independent review]
  - **Without the fix** (branch `agent/claude-duet/banner-002-browser-test-without-fix`, 157e6c8f, only for this check and not for merging; run 52937355811): 30 of the new browser tests fail on the ⋯ being 40 or 54 px lower than the button beside it: a stranger and a request sent in all four languages, the other two kinds in Spanish, French and Portuguese on a computer, and every kind but your own on a phone. The four tests of your own banner on a phone also failed, for a reason of their own: the sample member had no Invite friends button.
  - **With the fix** (7604c15c, run 52937353175): types pass; 3,035 app tests passed, 17 skipped, 0 failed. Browser: 307 passed, 9 failed. Five are the ones main has too (member-levels-editor at 390 px, pilot-hq on computer and phone, kindness-cards-split, kindness-code-v2). The other four are those same tests of your own banner on a phone.
  - The next commit gives the sample member the Invite friends button. Its full run is named in pull request #227.
  - Not checked: the live site signed in, a real phone or foldable, and a native speaker's eye on the longer labels.
