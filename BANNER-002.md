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

- [2026-12-31T04:03:00-05:00 | Claude Duet | BANNER-002 | builder's own checks, not an independent review] The tests were saved first, without the fix (29bcf06a), and run on GitHub to see them fail. Row widths above were measured with the site's own font files.
