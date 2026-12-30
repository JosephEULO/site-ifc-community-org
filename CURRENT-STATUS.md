# Current status (live app)
Created/updated: 2026-12-29 | Claude Duet | Anthropic cloud session | ROLL-300 | seeded from the v3.0.0 template
Updated: 2026-12-29T17:00:00-05:00 | Claude Duet | Anthropic cloud session | STATUS-002 | first real contents, after the Dec 29 releases
Updated: 2026-12-30T10:25:00-05:00 | Claude Duet | Anthropic cloud session | LOGKEEP-001 | Dec 30 release of #181, #191 merged, build board added

This file says what is actually running in the live app right now. Unlike the logs, it is **replaced in place**: keep only the current state, under about 100 lines. The history of how it got there stays in BUILD-LOG.md and CHANGELOG.md.

Last checked: 2026-12-30 at about 10:20 AM ET (15:20 UTC) | Claude Duet | LOGKEEP-001. How: GitHub's pull request, merge and workflow run records only. Cloudflare and the production database were **not** read in this check, and the pages were not opened. So the switch table and migration count below are from the Dec 29 STATUS-002 check and are marked unverified. "Observed" means seen in GitHub's records; "reported" names who said it.

## Live app
- Status: Live (observed: deploy-production run 52763602330 succeeded, 2026-12-30 13:50 UTC).
- Deployed version: there are no release tags; the commit is the version. Live commit `d0cb00c8` (main after PR #181 NOTICE-003), deployed to Pages `ifc-community-prod` and Workers `ifc-data-prod` and `ifc-media-prod` in that one run (one job, "Deploy production (data, media, Pages)", success).
- Super Admin site: Pages `ifc-superadmin` still on `8c36f380` from 2026-12-13 (STATUS-002, unverified today).
- Previous live commit, for a rollback: `678a5f85` (main after #188), observed in STATUS-002.
- Smoke test (16 read-only checks): passed on `d0cb00c8` (run 52763853295, 13:52 UTC, observed).
- Merged to main but **not yet released**: `a7832175`, PR #191 PILOT-HQ-001, merged 15:03 UTC. Its release, migration 0380 and three switches are being done by the tester pages thread on the owner's OK of Dec 30 9:49 AM ET (reported by the channel coordinator). This file is updated when that release is seen.
- Database `ifc-community-prod`: 89 migrations as of the Dec 29 check, newest 0079 and 0091 (unverified today; the release workflow runs no migrations, so nothing on Dec 30 changed it unless someone applied one by hand).

## Turned on right now
From the Dec 29 STATUS-002 read of `community_modules` (148 rows, 143 on, 5 off), **not re-read Dec 30**. Change switches in Admin > Modules or on the Super Admin site.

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
| `beta_hq`, `beta_to_test`, `beta_page` (PR #191) | not live yet: code merged, not released; catalog default off | |
| Every other switch with a row | on | |

- Google and Facebook sign-in are on in the production build (`VITE_OAUTH_PROVIDERS: google,facebook` in deploy-production.yml). Apple and passkeys are on by the switches above.
- Live from merged code (no switch): Dec 29 #183 app icons, #184 Add links, #185 and #188 phone tab bar and side menu, #186 "Request an invite", #187 official sign-in buttons. Dec 30 #181 NOTICE-003: one member notice email that can't be made no longer holds up the ones behind it in the queue.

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
Kept by the build log thread (LOGKEEP-001), the only agent editing this file and BUILD-LOG.md during the Dec 30 builds. States: **Live** (released and seen in a deploy run), **Merged, not released**, **Ready to merge** (reviewer approved, checks pass, waiting for the owner's OK), **Changes needed**, **Building**, **Waiting for owner**. Reviewer verdicts are summarised from the review threads' notes.

| Workstream | PR | State | Switches | Reviewer verdict |
|---|---|---|---|---|
| Email queue fix (NOTICE-003) | #181 | **Live** in `d0cb00c8`, 13:50 UTC | none | merged on the owner's OK; smoke 16/16 |
| Tester pages: Pilot HQ To test, My scorecard, /beta (PILOT-HQ-001) | #191 | **Merged, not released** (`a7832175`, 15:03 UTC); release + migration 0380 + switches in progress | `beta_hq`, `beta_to_test`, `beta_page`, all off until switched | Approve with follow-ups (none blocking for Jan 1) |
| Rewards engine (REWARDS-001) + beta admin tools | #105 | **Changes needed**: conflicts with main in 11 files; admin tools not opened yet | `beta_rewards`, off | Changes needed: merge main, rerun tests, back up before migration 0090 |
| Leaderboard + public /changelog (PILOT-LB-001, PILOT-CL-001) | none yet | **Building** (branch claude/project-thread-0wt9fi) | | not reviewed yet |
| Beta emails as drafts | none yet | **Building** | | not reviewed yet |
| Casting alerts + self-tape uploads | none yet | **Building** | | not reviewed yet |
| Learning set; talent and crew tools; collaboration matching; IndieMDb connector; ecosystem modules | none yet | **Building** (an engineer thread each, started Dec 30 ~15:02 UTC) | | not reviewed yet |

- Other open PRs, none live: #175, #174 (draft), #173 (draft), #166, #163, #161, #151, #150, #149, #130, #100, #86 (draft), #176, #180 (draft, replaced by merged #189).
- The invite form opening by itself on the main site lives in site-ifc-landing-org (PR #53), reported live by the coordinating session; not checked here.

## Operating instructions
Read at session start, after HANDOFF.md. Update this file in the same pull request as any change that alters the live app: a deployment, a rollback, a module switch or setting change, a connected or disconnected service, or an outage. Also update it whenever you look at the live app and find it differs from this file. Write only what you saw yourself, and mark anything you did not see as "reported" with who reported it. If you could not check the live app, say so in "Last checked" and leave the old entries, marked unverified. Never put secrets, API keys, tokens, signed URLs, personal data or member data here. A project with no running app keeps the file with Status: Not deployed.
Example (illustrative): Status: Live | Deployed version: v1.4.0 at abc1234 on 2026-12-20 | Module ifc-chat: on, set by the `chat_enabled` switch, observed 2026-12-29T09:00-05:00.
