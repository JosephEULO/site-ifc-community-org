# LANG-016: Persian (Farsi) on the community site, and the languages work brought up to today's main

Records for this task, kept in one file because other open pull requests edit the shared logs (as REEL-002 and ROLL-210 do).
Owner's ask, Dec 31, 2026: "add this language to the list of languages Persian (Farsi) on both community and landing pages".
This is the community half. BUILD-LOG.md and CURRENT-STATUS.md are left to the build log keeper.

## BUILD-PLAN supplement: scope and impact

- [2026-12-31T01:50:20-05:00 | Claude Duet | Anthropic cloud session | model not recorded | LANG-016 | In progress] Branch agent/claude-duet/lang-016-persian, made from the head of pull request #166 (LANG-015, 43e9cf0e) with main merged in (67f10e43, then df1ca502). #166's own branch is left as it was; its history is kept here, so this pull request can replace it.
- **Persian, code fa, right to left**: every word of the site, the kit modules, the emails and notifications; fonts, plurals, dates and lists; the language pickers; the message shown when the page can't load; chapters' languages; telling Persian from Arabic, Urdu, Pashto and Kurdish for "Translate".
- **The eleven other newer languages** got the words that reached main after #166 (member notice emails, Pilot HQ, Pilot emails, Featured Work and more).
- **Right to left**: the phone side menu opens from the reading side in Arabic and Persian; three Pilot screens use start and end instead of left and right.
- **Found by looking at the Persian screens**: member-written titles and summaries (mostly English) keep their own direction on a right-to-left page (class as-written, 69 places; no effect on pages that read from the left); the Live now card's red edge follows the reading side; the events calendar shows one-letter day names in Arabic, Persian and Thai, whose short names are whole words.
- Off to start: the site still offers English, Spanish, French and Portuguese. A Super Admin turns each other language on in Admin › Languages.
- Affected: src/locales, modules/*/i18n, src/core/i18n, src/core/translate, src/app/SideMenu.tsx, index.html, cloudflare/data (words, notice emails, content rules, chapters, translate), migration 0082_chapter_languages.sql (from #166, never run on production; its allowed list gains fa).
- Risk: low for the four languages offered today; their emails and notifications were compared with main and are the same.
- Rollback: revert the merge. A chapter or a member saved with a newer language falls back to English.

## MODULE-REGISTRY supplement

- [2026-12-31T01:50:20-05:00 | Claude Duet | Anthropic cloud session | model not recorded | LANG-016 | Proposed] No new module or switch. languages (existing): 16 languages available, the original four offered by default. chapters (existing): a chapter's language may be any of the 16, once migration 0082 has run.

## BUILD-LOG supplement

- [2026-12-31T01:50:20-05:00 | Claude Duet | Anthropic cloud session | model not recorded | LANG-016 | In progress] Recovery point before merging main: 43e9cf0e. Clashes were settled by keeping both sides (log files, the data worker's test list).
- [2026-12-31T02:12:11-05:00 | Claude Duet | Anthropic cloud session | model not recorded | LANG-016 | Ready for review] Persian, the newest words in eleven other languages, and the right-to-left fixes are finished. Draft pull request #217. Branch agent/claude-duet/lang-016-checks is a helper for the test runs below and is never merged.

## VERIFICATION-LOG supplement

- [2026-12-31T01:50:20-05:00 | Claude Duet | Anthropic cloud session | model not recorded | LANG-016 | Self-check, not independent] Language check: 0 translation file problems, 35 plural forms worth a second look (the hard-coded words part of that check needs the app's packages, so it runs on GitHub). Module kit check: 0 problems. new-languages.test.mjs: 67 passed. Compared with main in English, Spanish, French and Portuguese: 264 emails and 600 member notice emails, 0 different. The app's packages are not installed in this session, so types, build, app, data and browser tests run on GitHub.
- [2026-12-31T02:12:11-05:00 | Claude Duet | Anthropic cloud session | model not recorded | LANG-016 | Self-check, not independent] GitHub, on 0e35205a: types passed, language check and build passed (run 52919036904), all 1,492 data service tests passed (same run), app tests 3,111 passed, 17 skipped, 0 failed, browser tests 264 passed, 5 failed (run 52918890351). The 5 are the ones that fail on main d15de252 too (run 52900553534): member-levels-editor at 390 px, pilot-hq To test on computer and phone, kindness-cards-split and kindness-code-v2 re-accept on phone. The Persian browser tests passed at 344, 390, 690, 884, 1280 and 1512 px, again after the right-to-left fixes (run 52920156847, 26 passed), and their pictures were looked at one by one at 344, 390, 690 and 1280 px.
- [2026-12-31T02:12:11-05:00 | Claude Duet | Anthropic cloud session | model not recorded | LANG-016 | Not run] Real devices, and translation by a real service. The final commit's own runs are in the pull request.
- [2026-12-31T02:38:46-05:00 | Claude Duet | Anthropic cloud session | model not recorded | LANG-016 | Self-check, not independent] Full run 52921595609 on 8c8ffd18: app tests 0 failed; browser tests 265 passed, 5 failed, the same 5 as on main. Pull request checks 52921602160: types, build, data worker bundle and the changed tests passed.
- [2026-12-31T02:38:46-05:00 | Claude Duet | Anthropic cloud session | model not recorded | LANG-016 | Open, for the owner or the reviewer to settle] GitHub's code scan (CodeQL) reports 17 "DOM text reinterpreted as HTML" alerts here. Every flagged line is word for word on main, and the scan says a very large change can bring up alerts it didn't introduce. The addresses in those lines are checked first (safeExternalUrl, httpsHost, embedFromUrl), so they look like false alarms. None was dismissed.
- [2026-12-31T02:38:46-05:00 | Claude Duet | Anthropic cloud session | model not recorded | LANG-016 | Checkpoint] main bde81f45 (#211, #218) merged in without a clash; its new Actors Studio switch is translated into the twelve newer languages; language check 0 problems.
- [2026-12-31T03:16:46-05:00 | Claude Duet | Anthropic cloud session | model not recorded | LANG-016 | Checkpoint] After the separate review of 5e467d43 (pass with notes), three things to settle before a language is switched on. (1) Dates: a project's shoot month, a suspension's end date and the admin overview asked for dates by the bare language code, which brings the Iranian and Buddhist calendars; they now use the site's own locale (currentLocale, fmtDate). English, Spanish, French and Portuguese read the same as before. A test keeps every screen to it. (2) The Terms, Privacy, Account deletion and full Kindness Code texts are English, so they are marked left to right on a right-to-left page. (3) New line Picker.stillEnglish in all sixteen languages, under the language picker in Settings and in the first-time language card, only while a language other than English shows: "Our policies, the full Kindness Code and some emails, like sign-in codes, are in English for now." The owner has not approved that wording yet.
- [2026-12-31T03:20:22-05:00 | Claude Duet | Anthropic cloud session | model not recorded | LANG-016 | Checkpoint] main 94d7737a (#216, the blended member banner) merged in. Two files clashed and both sides were kept: the data service's test list, and ProfileBannerV2.tsx (the reading direction beside the new banner's words; the saved note at the end side). The banner's word file is translated into the twelve newer languages; its fixed left and right places and the picture's shade now follow the reading side, which changes nothing in a left-to-right language. New Persian browser test for it. Language check 0 problems.
- [2026-12-31T03:24:06-05:00 | Claude Duet | Anthropic cloud session | model not recorded | LANG-016 | Self-check, not independent] Pull request checks 52930403275 on dbee1649 failed on three tests, all this task's own. Two asked for the wrong thing in the new calendar test (the nearest element with a direction is the page itself). One, the module kit's "list of waiting words", went over its 5 seconds: it read every word of the site in sixteen languages three times (4.0 to 4.3 seconds in earlier runs). It now gives the check the sixteen languages without the site's own words; what it expects is the same.

## HANDOFF supplement

- Waiting for: GitHub's full run; an independent review of the exact commit; then the owner's own yes for each of these: merge, migration 0082 (before the release that lets chapters pick a newer language), release, and turning a language on.
- Not checked: no native speaker has read the Persian. Notes and questions for one: community-app/src/locales/review/lang-fa.md.
- Known limit, not changed here: lists that members type (skills, gear, roles) split at the Latin comma only, not at the Persian and Arabic comma.

## CHANGELOG supplement

- [2026-12-31T01:50:20-05:00 | Claude Duet | Anthropic cloud session | LANG-016 | Proposed (pending review and merge)] The site, its emails and its notifications can be read in Persian (Farsi), right to left. With it there are 16 languages; English, Spanish, French and Portuguese are offered as before and the other 12 start off.
