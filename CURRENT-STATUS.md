# Current status (live app)
Created/updated: 2026-12-29 | Claude Duet | Anthropic cloud session | ROLL-300 | seeded from the v3.0.0 template
Updated: 2026-12-28T22:20:00-05:00 | Claude Duet | Claude Code (cloud) | STATUS-001 | first real contents

This file says what is actually running in the live app right now. Unlike the logs, it is **replaced in place**: keep only the current state, under about 100 lines. The history of how it got there stays in BUILD-LOG.md and CHANGELOG.md.

Last checked: 2026-12-28T22:20:00-05:00 | Claude Duet | Claude Code (cloud) | STATUS-001. How: read the Cloudflare records of the production site and Workers, the switch and migration tables of the production database (reads only, no member data) and the GitHub release runs. The pages themselves were **not opened** in a browser in this check, because this session's network did not allow the address. "Observed" below means seen in those records.

## Live app
- Status: Live. Observed: the newest production deployment succeeded and serves community.theindiefilmcollective.org; writes are open (`MAINTENANCE_MODE` is off).
- Where it runs: Cloudflare, production.

| Part | Name | Address | Live commit | Deployed (UTC) |
|---|---|---|---|---|
| Community app | Pages `ifc-community-prod` | community.theindiefilmcollective.org and 22 chapter addresses | `0aad28dc559a7c4b59dc98f38b128aad8b112a49` | 2026-12-28 16:46:51 |
| Data service | Worker `ifc-data-prod` | api.theindiefilmcollective.org | same, from run 52340038407 | 2026-12-28 16:46:28 |
| Media service | Worker `ifc-media-prod` | media.theindiefilmcollective.org | same, from run 52340038407 | 2026-12-28 16:46:38 |
| Super Admin site | Pages `ifc-superadmin` | superadmin.theindiefilmcollective.org | `8c36f3803dc809b837d08165084453586a78531b` | 2026-12-13 04:17:51 |

- Deployed version: there are no release tags; the commit is the version. The release's own health check passed. The 16-step smoke test last passed on the release before this one (`58554aa8`, run 52319400790); it was not run on `0aad28dc`.
- Database: `ifc-community-prod`, 87 migrations applied, newest applied 2026-12-24.
- Scheduled jobs on the data service: every minute, every 10 minutes, 07:37 and 09:00 UTC.

## Turned on right now
All rows: observed 2026-12-28T22:20-05:00 in the production switch table (`community_modules`: 144 rows, 139 on), read against the module catalog at the live commit. A switch with no row uses the catalog's default, marked *. Change them in Admin > Modules or on the Super Admin site. The catalog has 163 switches: 154 on, 9 off. The table names all 9 that are off and the main ones that are on; every switch not named is on.

| Module or feature | State |
|---|---|
| Sign-in, profiles, home feed, spaces, guides, admin (core) | on, no switch |
| Members, connections, talent, near_me, discovery, member_card, languages, independent_crews, and their features | on |
| Messages (photos, reactions, read receipts, chat heads, group calls, call push), lounge_chat, polls | on |
| Events (networking, engagement_tracker), projects, jobs, casting (self tapes, rules, open window, review room, fair play, audition tracker), challenges | on |
| rough_cuts, screening, live (realtime_video), resources, distributor_report_card, lab_applications, fiscal_sponsorship | on |
| Chapters and all 13 chapter features | on; 27 chapters listed, 2 open (New York City, New Jersey) |
| Onboarding, invite_only_join, front_door_v2, guided_tour, profile_required, code_of_conduct with kindness_code_v2, legal_policies | on |
| member_score, badges, beta_points, beta_builder_scorecard, member_perks, collective_plus | on |
| Feedback, bug reports, member_actions, member_activity_page, account_hibernation, email_send_controls, email_tracking, email_insights | on |
| signin_passkeys, signin_apple, signin_linking*, facebook_email_fallback | on |
| ai_failover, guide_skills, guide_memory | on, but see Known problems: no AI key |
| Festivals, Member Cards, Studio and indieMDb connections (app_*)*, front_site | on |
| newsletter, push_notifications | on |
| turnstile, posthog, web_analytics | **off** |
| teen_membership, teen_jurisdiction_rules | **off** |
| quiet_online_dot*, chat_icon_setting*, handle_choice* | **off**, no row yet (migration 0091 not applied) |
| cinematic_event_page* | **off** |

## Connected services
"Set up" means the setting or secret exists by name on the live service. It does not prove the service answers.
- Cloudflare Pages, Workers, D1, R2, Images and Realtime: connected (observed).
- Brevo (email): connected; the newest weekly digest emails were sent 2026-12-28 09:01 UTC (observed).
- OneSignal (push): set up; the one notification sent is from 2026-12-23 (observed).
- Google, Facebook and Apple sign-in: set up. No sign-in was tried in this check.
- Turnstile: set up, switched off.
- GitHub: runs releases and nightly backups; the newest backup of the production database succeeded 2026-12-28 18:05 UTC (observed).
- Not connected (no key on the live service): any AI provider, Stripe, TMDB. Supabase: no setting for it on the live services.

## Known problems right now
- The community's AI guides cannot answer: their switches are on, but no AI key is set (observed).
- The 07:37 UTC backup request cannot run: its secret `GITHUB_BACKUP_DISPATCH_TOKEN` is not set (observed). Backups still succeed daily on GitHub's own schedule, which ran between 14:25 and 18:05 UTC from Dec 23 to 28.
- A visitor's newsletter sign-up box stays closed while turnstile is off (reported, HANDOFF.md, SIGNIN-002).
- Browser errors recorded by the app in the 24 hours before this check: 1 (observed).

## Not yet live
- Merged after the live commit, not released: PR #177 (member notice emails, switch `member_notice_emails`, off) and PR #178 (each email sent once). They need migration 0079 before the switch.
- Not applied in production: migrations 0079 and 0091.
- The Super Admin site is still on its 2026-12-13 build; two later merges that touch it (MEM-001 and FAV-001) are not on it.
- Open pull requests are not live.

## Operating instructions
Read at session start, after HANDOFF.md. Update this file in the same pull request as any change that alters the live app: a deployment, a rollback, a module switch or setting change, a connected or disconnected service, or an outage. Also update it whenever you look at the live app and find it differs from this file. Write only what you saw yourself, and mark anything you did not see as "reported" with who reported it. If you could not check the live app, say so in "Last checked" and leave the old entries, marked unverified. Never put secrets, API keys, tokens, signed URLs, personal data or member data here. A project with no running app keeps the file with Status: Not deployed.
Example (illustrative): Status: Live | Deployed version: v1.4.0 at abc1234 on 2026-12-20 | Module ifc-chat: on, set by the `chat_enabled` switch, observed 2026-12-29T09:00-05:00.
