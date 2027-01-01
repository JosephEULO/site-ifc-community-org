# Current status (live app)
Created/updated: 2026-12-29 | Claude Duet | Anthropic cloud session | ROLL-300 | seeded from the v3.0.0 template
Updated: 2026-12-29T17:00:00-05:00 | Claude Duet | Anthropic cloud session | STATUS-002 | first real contents, after the Dec 29 releases
Updated: 2026-12-30T10:05:00-05:00 | Claude Duet | Anthropic cloud session | LOGKEEP-001 | Dec 30 release of #181, #191 merged, build board added
Updated: 2026-12-30T10:11:00-05:00 | Claude Duet | Anthropic cloud session | LOGKEEP-001 | #191 released
Updated: 2026-12-30T10:30:00-05:00 | Claude Duet | Anthropic cloud session | LOGKEEP-001 | board: #193 opened, early review notes, main test run
Updated: 2026-12-30T10:50:00-05:00 | Claude Duet | Anthropic cloud session | LOGKEEP-001 | board: #195 and #196 opened, reviews and test-drive reports
Updated: 2026-12-30T11:14:00-05:00 | Claude Duet | Anthropic cloud session | LOGKEEP-001 | board: #193 ready to merge, #198 to #202 opened
Updated: 2026-12-30T11:35:00-05:00 | Claude Duet | Anthropic cloud session | LOGKEEP-001 | board: #204 ready to merge, #202 reviewed, talent approved on its branch
Updated: 2026-12-30T11:48:00-05:00 | Claude Duet | Anthropic cloud session | LOGKEEP-001 | #193 and #204 merged (not released), #196 and #200 approved, #206 opened
Updated: 2026-12-30T12:12:00-05:00 | Claude Duet | Anthropic cloud session | LOGKEEP-001 | #201 ready to merge, #198 approved, #208 and #209 opened, #196 back for a re-check
Updated: 2026-12-30T12:35:00-05:00 | Claude Duet | Anthropic cloud session | LOGKEEP-001 | #198 and #200 ready to merge, #208 approved, #209 reviewed, #211 opened
Updated: 2026-12-30T12:48:00-05:00 | Claude Duet | Anthropic cloud session | LOGKEEP-001 | #196, #208 and #209 ready to merge; #199 and #211 noted
Updated: 2026-12-30T13:00:00-05:00 | Claude Duet | Anthropic cloud session | LOGKEEP-001 | every open build PR approved and ready to merge
Updated: 2026-12-31T02:16:00-05:00 | Claude Duet | Anthropic cloud session | REEL-002 | #215 released; live version, switches and migrations read again; the build board's other rows not re-checked
Updated: 2026-12-31T02:20:00-05:00 | Claude Duet | Anthropic cloud session | REEL-002 | video_autofill turned on
Updated: 2026-12-31T02:56:00-05:00 | Claude Duet | Anthropic cloud session | LOGKEEP-001 | #105 noted as merged with #196
Updated: 2026-12-31T03:21:00-05:00 | Claude Duet | Anthropic cloud session | BANNER-001 | #216 (and #211 with it) released, migration 0470 applied, profile_banner_blend turned on
Updated: 2026-12-31T19:25:00-05:00 | Claude Duet | Anthropic cloud session | COVER-001 | #234 (with #220 and #161) released; live version, switches and migrations read again
Updated: 2026-12-31T20:07:32-05:00 | Claude Duet | Anthropic cloud session | GUIDES-001 | #236 released; only the live version, tests and smoke lines changed, switches and migrations not read again
Updated: 2026-12-31T21:40:00-05:00 | Claude Duet | Anthropic cloud session | RELEASE-238 | the five finished updates (#238) released; video_types and reel_popup turned on; live version, switches and migrations read again
Updated: 2026-12-31T22:34:54-05:00 | Claude Duet | Anthropic cloud session | GUIDES-002 | only the AI settings below added, read from the production database; live version, switches and migrations not read again, and the release of #244 (`ad330c9f`) is not recorded here yet

This file says what is actually running in the live app right now. Unlike the logs, it is **replaced in place**: keep only the current state, under about 100 lines. The history of how it got there stays in BUILD-LOG.md and CHANGELOG.md.

Last checked for RELEASE-238: 2026-12-31, 9:36 to 9:40 PM ET (2027-01-01 02:36 to 02:40 UTC). How: GitHub's merge and run records, Cloudflare's record of the live Pages deployment, reads of `community_modules` and `d1_migrations`, the public switch list, and the live site signed out. Before that, for GUIDES-001: 2026-12-31, 8:03 to 8:07 PM ET (GitHub's run records and the live privacy page, signed out). Full check before that: 2026-12-31, 7:14 to 7:20 PM ET (2027-01-01 00:14 to 00:20 UTC) | Claude Duet | COVER-001. How: GitHub's merge and workflow run records, reads of the production database (`community_modules`, `d1_migrations`), and the live site opened signed out in a browser. "Observed" means seen there; "reported" names who said it. Lines marked Dec 29 or Dec 30, and the smoke test and by-eye notes on earlier releases, were not re-checked.

## Live app
- Status: Live (observed: deploy-production run 53076734992 succeeded, 2027-01-01 02:36 UTC, Dec 31 9:36 PM ET).
- Deployed version: there are no release tags; the commit is the version. Live commit `af3b771a` (main after PR #238), observed in that run's log and in Cloudflare: Pages `ifc-community-prod` (deployment `84603331`) and new Worker versions `44781e5c` and `7f2a7716`. It adds #224 (a check on film awards), #226 (the tifc tab icon), #227 (⋯ beside Share), #174 (the swipe video pop-up) and #232 (tifc wording), and nothing else. No database step.
- Super Admin site: Pages `ifc-superadmin` on `8c36f380` from 2026-12-13 as of the Dec 29 check (not re-checked). It still has the old tab icon and short name: #226 and #232 reach it only with its own release, which was not done and needs the owner's own yes.
- Merged to main since the live commit, **not released**: nothing, as of 9:40 PM ET. The release of `0dfa7805` also carried #220 REEL-002 part 2 and #161 GUIDE-001 on the owner's word, and the records #223 and #230.
- Previous live commit, for a rollback: `bb860402` (main after #236, run 53066449115, 2027-01-01 01:03 UTC), observed. Release that commit again and switch off `video_types` and `reel_popup`; there is no database step. Before that `0dfa7805` (main after #234, run 53060680956, 2027-01-01 00:15 UTC), observed. Release that commit again; there is no database step. Before that `94d7737a` (main after #216, run 52929809205, 2026-12-31 08:17 UTC), observed. Release that commit again; there is no database step. That also takes back #220 and #161. Before that `df1ca502` (main after #215, deploy run 52921314685, 2026-12-31 07:11 UTC), observed. Release that commit again; migration 0470 only adds a table and can stay. For the banner alone, switch off `profile_banner_blend`. Before that `d15de252` (main after #196, run 52891871721, 2026-12-31 03:12 UTC), then `92cd997b` (main after #208, run 52847962594, 2026-12-30 21:56 UTC), which also carried #193 and #204.
- Tests on #238's reviewed commit `568c28c3` (`af3b771a` has the same files): app 3,085 passed, 17 skipped; browser 336 passed, 5 failed, the same 5 that fail on main (GitHub run 53067609786, observed). Types, the app build and the data service bundle passed (run 53067575093). Whole data service list 1,463 of 1,463 (run on a cloud computer).
- CodeQL lists three high alerts, "DOM text reinterpreted as HTML", at `MediaEmbed.tsx` lines 41 (twice) and 103, from #174. Two separate reviews read them as false alarms; the owner released with them open (2027-01-01 02:34 UTC). One real effect, as video links in posts already have: a video on a member's own server lets that server see viewers' internet addresses.
- Tests on #236's reviewed commit `db9a6a93`: app 3,046 passed, 17 skipped; browser 5 failed, the same 5 that fail on main (GitHub run 53062969960, observed). GitHub skipped the build and data service tests after those failures; the change is text only.
- Tests on #234's reviewed commit `6da8bcfe` (`0dfa7805` has the same files): app 3,046 passed, 17 skipped; browser 277 passed, 28 skipped, 5 failed, the same 5 that fail on main without it (GitHub run 53056360958, observed). Whole data service list 1,461 of 1,461 on #161's code (run 53036032822, observed); nothing in the data service changed after it.
- Smoke test (16 read-only checks, signed out): passed on `af3b771a` (run 53076882342, 02:37 UTC), observed. By eye, signed out: the home page, one member profile and Actors & Crew load, and the new tab icon file is served; the public switch list says both new switches are on. Not seen: any signed-in page, so not the pop-up, the swipe, the type menu, ⋯ beside Share or the award check on the live site (videos on a profile show to members only); a real phone or foldable.
- Smoke test on `bb860402`: passed (run 53066604023), observed. By eye, signed out: the live privacy page shows version 0.2.1 and its AI section matches the reviewed text.
- Smoke test on `0dfa7805`: passed (run 53060866653, 00:16 UTC), observed. By eye, signed out: the New York City chapter page at 1440, 669 and 500 px and the New Jersey one at 1440 px show the taller banner with all the lettering; one member profile loads. Not seen: any signed-in page, Change cover, a profile with a real video (so not the smaller title and length on live data), a real phone, tablet or foldable.
- Database `ifc-community-prod`: 93 migrations applied (observed 02:37 UTC on Jan 1, unchanged by this release). Newest: `0470_profile_banner_blend.sql`, 2026-12-31 08:15 UTC (one new, empty table), then `0090_beta_rewards.sql` and `0390_beta_admin.sql`, 2026-12-31 03:10 UTC, then `0380_beta_to_test.sql`, Dec 30. Waiting: `0370_support_guide.sql` (#161), not applied. The site doesn't need it while `support_guide` is off; it must be applied before that switch goes on.

## Turned on right now
Read from `community_modules` on 2027-01-01 at 02:38 UTC: 158 rows, 152 on, 6 off; the two new rows are `video_types` and `reel_popup`. Change switches in Admin > Modules or on the Super Admin site.

| Module or feature | State | Changed |
|---|---|---|
| `member_notice_emails` (email members who are away when someone reaches out; at most 3 a day each, new activity only) | on | 2026-12-29 16:27 UTC |
| `quiet_online_dot`, `chat_icon_setting`, `handle_choice` (seeded by migration 0091, FOUNDER-001) | on | 2026-12-29 16:27 UTC |
| `invite_only_join` (owner, Dec 29: joining on Jan 1 stays approval-only) | on | 2026-12-20 |
| `signin_apple`, `signin_passkeys` | on | 2026-11-28 |
| `front_site` | on | 2026-11-18 |
| `turnstile` (the "I'm human" check) | **off** | 2026-12-26 |
| `posthog`, `web_analytics` | **off** | 2026-11-16 |
| `teen_membership`, `teen_jurisdiction_rules` | **off** | never changed |
| `cinematic_event_page` | off, no row (catalog default `defaultOn: false`) | |
| `beta_hq` (My scorecard), `beta_to_test` (To test), `beta_page` (/beta) | on | 2026-12-30 15:06 UTC |
| `beta_emails` (Pilot emails in Admin), `beta_email_send` (send email 7 to Founding Members) | on | 2026-12-30 22:50 UTC |
| `beta_rewards` (#196) | **off** | never changed |
| `video_autofill` (fills in a video's title and length from its link, #215) | on | 2026-12-31 07:18 UTC |
| `profile_banner_blend` (the blended member banner; signed-in members see a member's connections, each member can hide theirs in Settings, #216) | on | 2026-12-31 08:18 UTC |
| `app_actors_studio` (the Actors Studio as a connected app, #211) | **off**, no row (catalog default off) | never changed |
| `support_guide` (Audrey, the Support Guide, #161; needs migration 0370 first) | **off**, no row (catalog default off) | never changed |
| `video_types` (members pick what each video is, #220) | on | 2027-01-01 02:38 UTC |
| `reel_popup` (a video opens in a pop-up card and swipes to the member's other videos, #174) | on | 2027-01-01 02:38 UTC |
| Every other switch with a row | on | |

- AI settings kept outside `community_modules`, read on 2027-01-01 at 03:34 UTC (observed): the community guides' main setting, `guide_settings.guide_on`, is **off**. The AI support helper, `support_settings.helper_on`, and automatic translation, `language_settings.auto_translate`, are both **off** since Dec 31, 2026, 8:18 PM ET, on the owner's word. The "AI" label, `profiles.ai_tag`, is on for all 29 sample members since Dec 31, 2026, 8:13 PM ET, on the owner's word; until #243 is released, the live site leaves it out in several places.
- Google and Facebook sign-in are on in the production build (`VITE_OAUTH_PROVIDERS: google,facebook` in deploy-production.yml). Apple and passkeys are on by the switches above.
- Live from merged code (no switch): Dec 29 #183 app icons, #184 Add links, #185 and #188 phone tab bar and side menu, #186 "Request an invite", #187 official sign-in buttons. Dec 30 #181 NOTICE-003: one member notice email that can't be made no longer holds up the ones behind it in the queue. Dec 30 #191 PILOT-HQ-001: Pilot HQ (My scorecard, To test) and the public /beta page, behind the three switches above. Dec 31 #215 REEL-002: Featured Work on a profile shows two videos side by side with the title, label and length under each and no arrows; on narrow screens they stack. Released Dec 31, 7:15 PM ET: #220 REEL-002 part 2, a smaller video title with the length beside it; #234 COVER-001, chapter banners three times as wide as they are tall, never shorter than before. Released Dec 31, 9:36 PM ET: #224 an award or credit added to a film after the team listed it shows on another member's banner only once a moderator has checked it, #226 the tifc tab icon, #227 ⋯ beside Share on a member's banner, #232 tifc wording.

## Connected services
- Cloudflare Pages, Workers, D1 and R2; GitHub releases, smoke tests and nightly backups (observed Dec 30: backup-freshness run 52661072412 succeeded 02:14 UTC).
- Brevo (email), OneSignal (push), Google/Facebook/Apple sign-in: set up, reported by STATUS-001 (Dec 28); not re-checked.
- Not on the data service's secret list as of Dec 29 (names only): any AI provider key, Stripe, TMDB, the backup dispatch token.

## Known problems right now
- The community's AI guides cannot answer: their main setting is off (observed 2027-01-01, 03:34 UTC), and no AI key was set as of Dec 29 (not re-checked).
- The 07:37 UTC backup request cannot run without its dispatch secret; backups still run on GitHub's schedule.
- A visitor's newsletter sign-up box stays closed while `turnstile` is off (reported, SIGNIN-002). Owner will set up the human check later.
- Edge on one member's computer showed a certificate warning (reported by the owner; likely that computer).
- Spanish, French and Portuguese still say "Join" where English says "Request an invite" (#186).
- Phone tabs, side menu and sign-in buttons not checked on a real iPhone (#185, #187, #188).

## Build board (Dec 30 builds)
Kept by the build log thread (LOGKEEP-001), the only agent editing this file and BUILD-LOG.md during the Dec 30 builds. States: **Live** (released and seen in a deploy run), **Merged, not released**, **Ready to merge** (reviewer approved, checks pass, waiting for the owner's OK), **Changes needed**, **Building**, **Waiting for owner**. Reviewer verdicts and the testing agent's test drives are summarised from their notes. Release states in this table were updated Dec 31 for #193, #196, #204, #208, #211, #215 and #216 only; the other rows are as of Dec 30, 1 PM ET. None of the open PRs below was merged or live then. "Pending the data worker suite result" means the reviewer had not yet seen the full data worker test run for that PR.

| Workstream | PR | State | Switches | Reviewer verdict |
|---|---|---|---|---|
| Email queue fix (NOTICE-003) | #181 | **Live** in `d0cb00c8`, 13:50 UTC | none | merged on the owner's OK; smoke 16/16 |
| Tester pages: Pilot HQ To test, My scorecard, /beta (PILOT-HQ-001) | #191 | **Live** in `a7832175`, 15:05 UTC; migration 0380 applied | `beta_hq`, `beta_to_test`, `beta_page` on (reported) | Approve with follow-ups (none blocking for Jan 1). Live test drive signed out, phone and desktop: works, two small cosmetic issues |
| Pilot emails as drafts in Admin (BETA-EMAILS-001) | #193 | **Live** since `92cd997b`, Dec 30 21:56 UTC | `beta_emails`, on since Dec 30 22:50 UTC (observed) | Approved on re-check at `ba56b563`; test drive: works, small issues only |
| Pilot emails: send Founding email 7 from Admin, behind its own switch (BETA-EMAILS-002) | #208 | **Live** in `92cd997b`, Dec 30 21:56 UTC | `beta_email_send`, on since Dec 30 22:50 UTC (observed); whether the email was sent was not checked | Approved at `2f322fb5`, including the fix that leaves out members who hibernated themselves; one-click unsubscribe added; test drive passed |
| Pilot HQ follow-ups: To test answers open on a phase's first day, a comment thread on each item, /beta layout fix (PILOT-HQ-002) | #209 | **Ready to merge**, waiting for the owner's OK | comments switch off | Approved at `378f53cc` (the two privacy fixes made). Test drive: works, two low items |
| Actors Studio as a connected app, for Line Learner sign-in (ACTORS-APP-001) | #211 | **Live** in `94d7737a`, Dec 31 08:17 UTC, switched off | `app_actors_studio`, off | Approve |
| Pilot HQ Leaderboard with cheers + public /changelog (PILOT-LB-001, PILOT-CL-001) | #195 | **Ready to merge**, waiting for the owner's OK | switches off | Approved at `4787e073` after the two privacy fixes (7a80484b); migrations safe (second reviewer). Test drive: works, one switch-order problem noted before release |
| Rewards engine + Pilot desk (REWARDS-001, BETA-ADMIN-001) | #196 (replaces #105; GitHub marks #105 merged too, as #196 carries its commits) | **Live** in `d15de252`, Dec 31 03:12 UTC; migrations 0090 and 0390 applied | `beta_rewards` and the desk's switches, off | Re-approved at `d0a95839` (first approval at `8885c4e3`: app 2,950 and data worker 1,388 passed). Release condition: export the database and confirm 0090 and 0390 are not applied before running migration 0090 |
| Learning set: learning paths, masterclasses, mentorship (LEARN-001..003) | #198 | **Ready to merge**, waiting for the owner's OK (head `8a3df040` adds only main merges and regenerated files after the approval) | all off | Approve at `bb120cc3`; clean rerun of the whole data worker suite 1,377 passed. Test drive: a problem was found and fixed; works now |
| IndieMDb connector, enhanced profile and project pages (INDIEMDB-001) | #199 | **Ready to merge**, waiting for the owner's OK | all off | Approved at `5cd3cefd`; second reviewer re-checked after the main merge and the approval holds at `cb422d57`. Test drive: works; the IndieMDb site switch did not hide these pages before #204 |
| Beginners welcome, collaboration matching (COLLAB-001) | #200 | **Ready to merge**, waiting for the owner's OK (head `3ea22141` adds only a main merge after the approval) | `collab_matching`, off | Approve; whole data worker suite 1,370 passed at `3400a450`. Test drive: works, small issues only |
| Ecosystem modules: location library, gear exchange, resource booking, Creative Coffee, activity timeline (ECO-001) | #201 | **Ready to merge**, waiting for the owner's OK (head `972e3e2b` adds only a main merge and regenerated files after the approval) | all off | Approve at `b00447ef`; whole data worker suite 1,413 passed; early finding 1 fixed. Test drive: works, one small tap-size issue (fixed in b00447ef) |
| Casting alerts + self-tape uploads (CAST-001) | #202 | **Ready to merge**, waiting for the owner's OK | switches off | Approved at `d8b559d8`, full data worker suite 1,376 passed; approval holds at `4a6d3e4b` after the main merge (second reviewer). Test drive: works; guests got an error instead of a sign-in page (small fix) |
| Talent and crew tools: table reads, résumé builder, availability calendar (TALENT-001) | #206 | **Ready to merge**, waiting for the owner's OK | switches off | Approved (whole data worker suite 1,376 passed at `fce33bc3`); approval holds at `a8aed197` after the main merge (second reviewer). Test drive: works (UI side) |
| Parent switches turn kit modules off at every level (SWITCH-CHAIN-001, integration lead) | #204 | **Live** since `92cd997b`, Dec 30 21:56 UTC | no switch change; no live effect today | Approve at `a212311e`; no migration. Fixes #191's review finding 5 |
| Featured Work: two videos side by side; video details filled in from the link (REEL-002) | #215 | **Live** in `df1ca502`, Dec 31 07:11 UTC | `video_autofill`, on since Dec 31 07:18 UTC | Approved at `d9c57059` with six small notes for later |
| Featured Work: a menu for the type of video, smaller title with the length beside it (REEL-002 part 2) | #220 | **Live** since `0dfa7805`, Jan 1 00:15 UTC | `video_types`, on since Jan 1 02:38 UTC | Passed at `cfd29055` |
| Five finished updates, joined: award check, tab icon, ⋯ beside Share, swipe video pop-up, tifc wording | #238 (#224, #226, #227, #174, #232) | **Live** in `af3b771a`, Jan 1 02:36 UTC | `reel_popup`, on since Jan 1 02:38 UTC | Passed with notes at `568c28c3` (reported by the coordinating session) |
| The blended member banner: badges, festival laurels and connections in one card (BANNER-001) | #216 | **Live** in `94d7737a`, Dec 31 08:17 UTC; migration 0470 applied | `profile_banner_blend`, on since Dec 31 08:18 UTC (observed) | Pass with notes at `72ec94a2` (reported). Left for later: a member can credit someone on a listed film with an award nobody checks |

- Other open PRs, none live: #175, #173 (draft), #166, #163, #151, #150, #149, #130, #100, #86 (draft), #176, #180 (draft, replaced by merged #189).
- The invite form opening by itself on the main site lives in site-ifc-landing-org (PR #53), reported live by the coordinating session; not checked here.

## Operating instructions
Read at session start, after HANDOFF.md. Update this file in the same pull request as any change that alters the live app: a deployment, a rollback, a module switch or setting change, a connected or disconnected service, or an outage. Also update it whenever you look at the live app and find it differs from this file. Write only what you saw yourself, and mark anything you did not see as "reported" with who reported it. If you could not check the live app, say so in "Last checked" and leave the old entries, marked unverified. Never put secrets, API keys, tokens, signed URLs, personal data or member data here. A project with no running app keeps the file with Status: Not deployed.
Example (illustrative): Status: Live | Deployed version: v1.4.0 at abc1234 on 2026-12-20 | Module ifc-chat: on, set by the `chat_enabled` switch, observed 2026-12-29T09:00-05:00.
