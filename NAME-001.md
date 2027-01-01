# NAME-001: the short name is tifc

Records for this task, kept in one file because other open pull requests edit the shared logs (as BANNER-001 and REEL-002 do).
Owner's decision, Dec 31, 2026: the short name of the indie film collective is **tifc**, always in lowercase. Before that it was ifc.
His ask the same day: "Replace all instances of “ifc” with “tifc” any where it appears" (written about the landing page's documents; passed on for this site by the coordinating session).

## BUILD-PLAN supplement: scope and impact

- [2026-12-31T13:56:12-05:00 | Claude Duet | Anthropic cloud session | model not recorded | NAME-001 | Completed, awaiting independent review] Branch agent/claude-duet/name-001-tifc-wording-679xja from main 47727c6.
- Wording only, in every place a person sees or hears the short name, in English, Spanish, French and Portuguese. The full name stays.
- Not changed: code names, storage keys, web and email addresses, headers, files, databases, buckets, Workers, repositories, switches, anything members wrote.
- No migration, no new switch, no module boundary, route or stored value changes. MODULE-REGISTRY and ARCHITECTURE: no change.
- Rollback: revert the merge.

## What changed

- Members see: the member card help on the profile, the event check-in card and My engagement (en, es, fr, pt).
- Admin: four module descriptions (Engagement Tracker, Kindness Code agreement, New profile banner, Member card), and the same words in the data service's catalog.
- Emails: the sender names "tifc | Member Support" and "tifc | Community", and the sign-off of the member action emails in four languages.
- Super Admin site: its heading and page title.
- Backstage passes: numbers start with tifc-0001. Other prefixes still print in capitals. The sample sheet downloads as tifc-passes-sample.csv.
- The preview's made-up discount code, an error line for the retired backend, and the title a new live stream gets in Cloudflare's dashboard.
- New check: `pnpm check:name` (scripts/check-short-name.mjs), also run by src/test/shortName.test.ts. It found 58 places on main 47727c6 and 0 here. The download name and the preview's code (2 more) are outside what it can see.

## Left as it was, on purpose

- Six setup steps in Admin, API keys (each in four languages) name keys and apps the owner may already have made: "IFC site" (Anthropic, Resend, OneSignal), "IFC newsletter" (Brevo), "IFC staging" (Turnstile, OneSignal). A seventh step names the app "ifc-staging" (Cloudflare Realtime). Allowed in the check.
- The holiday email's picture has a gift tag that says "Love, IFC", so its description still says so. Change both together.
- Browser tab icons and the Super Admin site's icons still show ifc. PR #226 replaces them.
- Legal texts: the Terms, Privacy Policy, account deletion page and Kindness Code don't use the short name, so nothing to propose.
- The handle "ifc" stays reserved. "tifc" is not reserved yet: a suggestion for the owner.
- Developer notes and records keep the old name where they describe the past.

## For the release

- The sender names saved in Brevo (Senders) still say ifc. The site sends its own names with each email, so nothing breaks; the owner can change them there to match.
- The Super Admin site has its own release.

## Other open pull requests that add the old name

| PR | Places | Where |
|---|---|---|
| #166 (15 languages) | 98 | member card, check-in and Admin words, email sign-offs, in the new languages |
| #217 (Persian, built on #166) | 108 | the same, plus 10 in Persian |
| #201 (ecosystem modules) | 22 | "No money changes hands through IFC", "IFC takes no payments", in four languages and the catalog |
| #161 (Support Guide) | 15 | "the ifc member support team" and the guide's own answers |

Once this is merged, the new check fails on those branches until their words are changed. #226 changes the line beside the Super Admin page title, so whichever merges second has a small conflict: keep both.

## Evidence

- Run here: the new check (0 places in 1,464 files), its own cases in plain Node, every language file parses.
- On GitHub, for commit afb35e3e. Quick run 53022634808 passed: types, the 25 tests in the four app test files changed, the build, the data Worker's production bundle (dry run, nothing deployed) and the 73 tests in the three data Worker test files changed. Full app run 53021023655: 3,037 app tests passed and 17 skipped; browser tests 271 passed and 5 failed.
- The same 5 browser tests failed on main earlier the same day (run 52932911490, e987fc26): member-levels-editor at 390 px, pilot-hq on computer and phone, kindness-cards-split and kindness-code-v2 on phone. None is about this change.
- Not run: the whole data Worker suite and the Super Admin site's build (the full run stops at the failed browser tests, and the app's packages were not installed in this session).
- Width: in Inter, the site's font, "tifc" is no wider than "IFC" (1.48 against 1.59 of the letter size), so screens gain no width. All changed sentences wrap. The two sender names are one letter longer.
- Not checked: a real phone, a real inbox, a native speaker's read of the Spanish, French and Portuguese lines.
