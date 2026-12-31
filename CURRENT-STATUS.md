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
Updated: 2026-12-31T02:41:00-05:00 | Claude Duet | Anthropic cloud session | ACTORS-APP-001 | #211's review recorded; nothing released

This file says what is actually running in the live app right now. Unlike the logs, it is **replaced in place**: keep only the current state, under about 100 lines. The history of how it got there stays in BUILD-LOG.md and CHANGELOG.md.

Last checked: 2026-12-31, 2:10 to 2:15 AM ET (07:10 to 07:15 UTC) | Claude Duet | REEL-002. How: GitHub's merge and workflow run records, a read of Cloudflare's live deployments, reads of the production database (`community_modules`, `d1_migrations`), and the live site opened signed out in a browser. "Observed" means seen there; "reported" names who said it. Lines marked Dec 29 or Dec 30 were not re-checked.

## Live app
- Status: Live (observed: deploy-production run 52921314685 succeeded, 2026-12-31 07:11 UTC, 2:11 AM ET).
- Deployed version: there are no release tags; the commit is the version. Live commit `df1ca502` (main after PR #215 REEL-002), observed on Pages `ifc-community-prod`, with new versions of the Workers `ifc-data-prod` and `ifc-media-prod` from the same run.
- Super Admin site: Pages `ifc-superadmin` on `8c36f380` from 2026-12-13 as of the Dec 29 check (not re-checked).
- Merged to main since the live commit, **not released**: #211 ACTORS-APP-001 (`7267a23d`, 07:17 UTC Dec 31), as of 2:20 AM ET (observed: no deploy run after `df1ca502`).
- Previous live commit, for a rollback: `d15de252` (main after #196, deploy run 52891871721, 2026-12-31 03:12 UTC), observed. Before that `92cd997b` (main after #208, run 52847962594, 2026-12-30 21:56 UTC), which also carried #193 and #204.
- Tests on `df1ca502`: whole data service list 1,418 of 1,418 (reported by the separate reviewer thread). On the reviewed branch commit `d9c57059`, whose content is the same: app 3,003 passed, 17 skipped; browser 239 passed, 5 failed, and the same 5 fail on `d15de252` (GitHub runs, observed).
- Smoke test (16 read-only checks, signed out): passed on `df1ca502` (run 52921507230, 07:11 UTC) and on `d15de252` (run 52892067527), observed. By eye, signed out: the home page and one member profile load, with the new Featured Work card. Not seen: a profile with two videos, a video playing, any signed-in page, so not the fill-in itself in Edit profile.
- Database `ifc-community-prod`: 92 migrations applied (observed). Newest: `0090_beta_rewards.sql` and `0390_beta_admin.sql`, 2026-12-31 03:10 UTC, then `0380_beta_to_test.sql`, Dec 30. #215 has no migration.

## Turned on right now
Read from `community_modules` on 2026-12-31 at 07:18 UTC: 155 rows, 149 on, 6 off. Change switches in Admin > Modules or on the Super Admin site.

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
| Every other switch with a row | on | |

- Google and Facebook sign-in are on in the production build (`VITE_OAUTH_PROVIDERS: google,facebook` in deploy-production.yml). Apple and passkeys are on by the switches above.
- Live from merged code (no switch): Dec 29 #183 app icons, #184 Add links, #185 and #188 phone tab bar and side menu, #186 "Request an invite", #187 official sign-in buttons. Dec 30 #181 NOTICE-003: one member notice email that can't be made no longer holds up the ones behind it in the queue. Dec 30 #191 PILOT-HQ-001: Pilot HQ (My scorecard, To test) and the public /beta page, behind the three switches above. Dec 31 #215 REEL-002: Featured Work on a profile shows two videos side by side with the title, label and length under each and no arrows; on narrow screens they stack.

## Connected services
- Cloudflare Pages, Workers, D1 and R2; GitHub releases, smoke tests and nightly backups (observed Dec 30: backup-freshness run 52661072412 succeeded 02:14 UTC).
- Brevo (email), OneSignal (push), Google/Facebook/Apple sign-in: set up, reported by STATUS-001 (Dec 28); not re-checked.
- Not on the data service's secret list as of Dec 29 (names only): any AI provider key, Stripe, TMDB, the backup dispatch token.

## Known problems right now
- The community's AI guides cannot answer: switches on, no AI key set (Dec 29, unverified today).
- The 07:37 UTC backup request cannot run without its dispatch secret; backups still run on GitHub's schedule.
- A visitor's newsletter sign-up box stays closed while `turnstile` is off (reported, SIGNIN-002). Owner will set up the human check later.
- Edge on one member's computer showed a certificate warning (reported by the owner; likely that computer).
- Spanish, French and Portuguese still say "Join" where English says "Request an invite" (#186).
- Phone tabs, side menu and sign-in buttons not checked on a real iPhone (#185, #187, #188).

## Build board (Dec 30 builds)
Kept by the build log thread (LOGKEEP-001), the only agent editing this file and BUILD-LOG.md during the Dec 30 builds. States: **Live** (released and seen in a deploy run), **Merged, not released**, **Ready to merge** (reviewer approved, checks pass, waiting for the owner's OK), **Changes needed**, **Building**, **Waiting for owner**. Reviewer verdicts and the testing agent's test drives are summarised from their notes. Release states in this table were updated Dec 31 for #193, #196, #204, #208, #211 and #215 only; the other rows are as of Dec 30, 1 PM ET. None of the open PRs below was merged or live then. "Pending the data worker suite result" means the reviewer had not yet seen the full data worker test run for that PR.

| Workstream | PR | State | Switches | Reviewer verdict |
|---|---|---|---|---|
| Email queue fix (NOTICE-003) | #181 | **Live** in `d0cb00c8`, 13:50 UTC | none | merged on the owner's OK; smoke 16/16 |
| Tester pages: Pilot HQ To test, My scorecard, /beta (PILOT-HQ-001) | #191 | **Live** in `a7832175`, 15:05 UTC; migration 0380 applied | `beta_hq`, `beta_to_test`, `beta_page` on (reported) | Approve with follow-ups (none blocking for Jan 1). Live test drive signed out, phone and desktop: works, two small cosmetic issues |
| Pilot emails as drafts in Admin (BETA-EMAILS-001) | #193 | **Live** since `92cd997b`, Dec 30 21:56 UTC | `beta_emails`, on since Dec 30 22:50 UTC (observed) | Approved on re-check at `ba56b563`; test drive: works, small issues only |
| Pilot emails: send Founding email 7 from Admin, behind its own switch (BETA-EMAILS-002) | #208 | **Live** in `92cd997b`, Dec 30 21:56 UTC | `beta_email_send`, on since Dec 30 22:50 UTC (observed); whether the email was sent was not checked | Approved at `2f322fb5`, including the fix that leaves out members who hibernated themselves; one-click unsubscribe added; test drive passed |
| Pilot HQ follow-ups: To test answers open on a phase's first day, a comment thread on each item, /beta layout fix (PILOT-HQ-002) | #209 | **Ready to merge**, waiting for the owner's OK | comments switch off | Approved at `378f53cc` (the two privacy fixes made). Test drive: works, two low items |
| Actors Studio as a connected app, for Line Learner sign-in (ACTORS-APP-001) | #211 | **Merged, not released** (`7267a23d`, 07:17 UTC Dec 31) | `app_actors_studio`, off, no row (observed 07:19 UTC) | Passed a separate review at `35cf09fd`, Dec 31: whole data worker suite 1,414 passed, and 1,422 passed on a trial merge with `df1ca502` (reported by the reviewer thread). This replaces the earlier "Approve", which had no review behind it. The address `actorsstudio.theindiefilmcollective.org` does not exist yet: no DNS record (observed) |
| Pilot HQ Leaderboard with cheers + public /changelog (PILOT-LB-001, PILOT-CL-001) | #195 | **Ready to merge**, waiting for the owner's OK | switches off | Approved at `4787e073` after the two privacy fixes (7a80484b); migrations safe (second reviewer). Test drive: works, one switch-order problem noted before release |
| Rewards engine + Pilot desk (REWARDS-001, BETA-ADMIN-001) | #196 (replaces #105, which is still open) | **Live** in `d15de252`, Dec 31 03:12 UTC; migrations 0090 and 0390 applied | `beta_rewards` and the desk's switches, off | Re-approved at `d0a95839` (first approval at `8885c4e3`: app 2,950 and data worker 1,388 passed). Release condition: export the database and confirm 0090 and 0390 are not applied before running migration 0090 |
| Learning set: learning paths, masterclasses, mentorship (LEARN-001..003) | #198 | **Ready to merge**, waiting for the owner's OK (head `8a3df040` adds only main merges and regenerated files after the approval) | all off | Approve at `bb120cc3`; clean rerun of the whole data worker suite 1,377 passed. Test drive: a problem was found and fixed; works now |
| IndieMDb connector, enhanced profile and project pages (INDIEMDB-001) | #199 | **Ready to merge**, waiting for the owner's OK | all off | Approved at `5cd3cefd`; second reviewer re-checked after the main merge and the approval holds at `cb422d57`. Test drive: works; the IndieMDb site switch did not hide these pages before #204 |
| Beginners welcome, collaboration matching (COLLAB-001) | #200 | **Ready to merge**, waiting for the owner's OK (head `3ea22141` adds only a main merge after the approval) | `collab_matching`, off | Approve; whole data worker suite 1,370 passed at `3400a450`. Test drive: works, small issues only |
| Ecosystem modules: location library, gear exchange, resource booking, Creative Coffee, activity timeline (ECO-001) | #201 | **Ready to merge**, waiting for the owner's OK (head `972e3e2b` adds only a main merge and regenerated files after the approval) | all off | Approve at `b00447ef`; whole data worker suite 1,413 passed; early finding 1 fixed. Test drive: works, one small tap-size issue (fixed in b00447ef) |
| Casting alerts + self-tape uploads (CAST-001) | #202 | **Ready to merge**, waiting for the owner's OK | switches off | Approved at `d8b559d8`, full data worker suite 1,376 passed; approval holds at `4a6d3e4b` after the main merge (second reviewer). Test drive: works; guests got an error instead of a sign-in page (small fix) |
| Talent and crew tools: table reads, résumé builder, availability calendar (TALENT-001) | #206 | **Ready to merge**, waiting for the owner's OK | switches off | Approved (whole data worker suite 1,376 passed at `fce33bc3`); approval holds at `a8aed197` after the main merge (second reviewer). Test drive: works (UI side) |
| Parent switches turn kit modules off at every level (SWITCH-CHAIN-001, integration lead) | #204 | **Live** since `92cd997b`, Dec 30 21:56 UTC | no switch change; no live effect today | Approve at `a212311e`; no migration. Fixes #191's review finding 5 |
| Featured Work: two videos side by side; video details filled in from the link (REEL-002) | #215 | **Live** in `df1ca502`, Dec 31 07:11 UTC | `video_autofill`, on since Dec 31 07:18 UTC | Approved at `d9c57059` with six small notes for later |

- Other open PRs, none live: #175, #174 (draft), #173 (draft), #166, #163, #161, #151, #150, #149, #130, #100, #86 (draft), #176, #180 (draft, replaced by merged #189).
- The invite form opening by itself on the main site lives in site-ifc-landing-org (PR #53), reported live by the coordinating session; not checked here.

## Operating instructions
Read at session start, after HANDOFF.md. Update this file in the same pull request as any change that alters the live app: a deployment, a rollback, a module switch or setting change, a connected or disconnected service, or an outage. Also update it whenever you look at the live app and find it differs from this file. Write only what you saw yourself, and mark anything you did not see as "reported" with who reported it. If you could not check the live app, say so in "Last checked" and leave the old entries, marked unverified. Never put secrets, API keys, tokens, signed URLs, personal data or member data here. A project with no running app keeps the file with Status: Not deployed.
Example (illustrative): Status: Live | Deployed version: v1.4.0 at abc1234 on 2026-12-20 | Module ifc-chat: on, set by the `chat_enabled` switch, observed 2026-12-29T09:00-05:00.
