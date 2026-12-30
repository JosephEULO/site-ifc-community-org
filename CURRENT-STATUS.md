# Current status (live app)
Created/updated: 2026-12-29 | Claude Duet | Anthropic cloud session | ROLL-300 | seeded from the v3.0.0 template
Updated: 2026-12-29T17:00:00-05:00 | Claude Duet | Anthropic cloud session | STATUS-002 | first real contents, after the Dec 29 releases

This file says what is actually running in the live app right now. Unlike the logs, it is **replaced in place**: keep only the current state, under about 100 lines. The history of how it got there stays in BUILD-LOG.md and CHANGELOG.md.

Last checked: 2026-12-29 at about 4:40 PM ET (21:40 UTC), deployment records again at 4:58 PM ET | Claude Duet | STATUS-002. How: Cloudflare's deployment records for the Pages project and both Workers, the production database's migration and switch tables (reads only, no member data, no secret values), and the GitHub release and smoke runs. The pages were **not opened** in a browser: this session's network does not allow the site's address. "Observed" below means seen in those records; "reported" names who said it.

## Live app
- Status: Live (observed: newest production deployments of all three parts succeeded).
- Deployed version: there are no release tags; the commit is the version. Live commit `678a5f85` (main after PR #188), deploy-production run 52621917564.

| Part | Name | Address | Live commit | Deployed (UTC) |
|---|---|---|---|---|
| Community app | Pages `ifc-community-prod` (deployment 17dc6792) | community.theindiefilmcollective.org and the chapter addresses | `678a5f85` | 2026-12-29 21:55:22 |
| Data service | Worker `ifc-data-prod` | api.theindiefilmcollective.org | `678a5f85`, same run | 2026-12-29 21:54:56 |
| Media service | Worker `ifc-media-prod` | media.theindiefilmcollective.org | `678a5f85`, same run | 2026-12-29 21:55:05 |
| Super Admin site | Pages `ifc-superadmin` | superadmin.theindiefilmcollective.org | `8c36f380` | 2026-12-13 04:17:51 |

- Previous live commit, for a rollback: `783a419b` (Pages deployment 8e76f04e), observed.
- Smoke test (16 read-only checks): passed on the live commit `678a5f85` (run 52622234137, 21:57 UTC), which includes #183 and #187. Earlier today it passed on `dbe93197`, `d43aaeec`, `dd518802` and `7168ba26`; it was not run on `fa800acf` or `783a419b` alone.
- Database `ifc-community-prod`: 89 migrations applied. Newest: `0079_member_notice_emails.sql` (2026-12-29 16:22 UTC) and `0091_founder_feedback.sql` (16:26 UTC), both observed.
- Nightly database backup ran and succeeded 2026-12-29 15:55 UTC (observed, GitHub run 52557649366).

## Turned on right now
Observed in the production switch table `community_modules`: 148 rows, 143 on, 5 off. A switch with no row uses the module catalog's default. Change switches in Admin > Modules or on the Super Admin site.

| Module or feature | State | Changed |
|---|---|---|
| `member_notice_emails` (email members who are away when someone reaches out; at most 3 a day each, new activity only) | **on** | 2026-12-29 16:27 UTC |
| `quiet_online_dot`, `chat_icon_setting`, `handle_choice` (the three switches migration 0091 seeds, from FOUNDER-001: online dot off for new members, chat button only in Messages, one early handle change) | **on** | 2026-12-29 16:27 UTC |
| `invite_only_join` | on | 2026-12-20 |
| `signin_apple`, `signin_passkeys` | on | 2026-11-28 |
| `front_site` | on | 2026-11-18 |
| `turnstile` (the "I'm human" check) | **off** | 2026-12-26 |
| `posthog`, `web_analytics` | **off** | 2026-11-16 |
| `teen_membership`, `teen_jurisdiction_rules` | **off** | never changed |
| `cinematic_event_page` | off, no row (catalog default `defaultOn: false`) | |
| Every other switch with a row | on | |

- Google and Facebook sign-in are turned on in the production build: `VITE_OAUTH_PROVIDERS: google,facebook` in `.github/workflows/deploy-production.yml` (read in the repository). Apple and passkeys are on by the switches above.
- Live since today, from merged code (no switch): new app icons (#183), Add links prompt and Links moved up in Edit Profile (#184), phone tab bar Home, Rooms, Events, Projects, Me with the full menu under Me (#185), "Request an invite" on every guest join link and /join going to the invite request card while invite-only joining is on (#186), official Google, Facebook, Apple and passkey sign-in buttons (#187), phone tabs Home, Lounge, Discover, Me with a slide-out side menu from a More tab and the logo (#188).

## Connected services
- Cloudflare Pages, Workers, D1 and R2: connected (observed).
- GitHub: runs releases, smoke tests and nightly backups (observed).
- Brevo (email), OneSignal (push), Google/Facebook/Apple sign-in: set up, reported by the STATUS-001 check of 2026-12-28 (PR #180); not re-checked here.
- Not set on the data service's secret list (names read, observed): any AI provider key, Stripe, TMDB, the backup dispatch token.

## Known problems right now
- The community's AI guides cannot answer: their switches are on but no AI key is set (observed: no such secret name).
- The 07:37 UTC backup request cannot run without its dispatch secret (observed: no such secret name). Backups still run on GitHub's own schedule (observed today).
- A visitor's newsletter sign-up box stays closed while `turnstile` is off (reported, HANDOFF.md, SIGNIN-002). The owner plans to set up the human check later (reported by the owner, Dec 29).
- Edge on one member's computer showed a certificate warning for the community address while Chrome was fine; the certificate is Cloudflare's, renewed 2026-12-26 (reported by the owner, from a founding member; likely that computer's Edge or antivirus).
- Spanish, French and Portuguese still say "Join" where English now says "Request an invite" (reported, PR #186).
- The phone tabs, side menu and new sign-in buttons have not been checked on a real iPhone (reported, PRs #185, #187 and #188).

## Not yet live
- The Super Admin site is still on its 2026-12-13 build; later merges that touch it are not on it.
- Open pull requests are not live, among them #181 NOTICE-003 (draft), #175 SIGNIN-003, #174 REEL-001 (draft), #166 LANG-015, #161, #151, #150, #149, #105.
- The invite form opening by itself on the main site is in a separate repository (site-ifc-landing-org PR #53), reported live by the coordinating session; not checked here.

## Operating instructions
Read at session start, after HANDOFF.md. Update this file in the same pull request as any change that alters the live app: a deployment, a rollback, a module switch or setting change, a connected or disconnected service, or an outage. Also update it whenever you look at the live app and find it differs from this file. Write only what you saw yourself, and mark anything you did not see as "reported" with who reported it. If you could not check the live app, say so in "Last checked" and leave the old entries, marked unverified. Never put secrets, API keys, tokens, signed URLs, personal data or member data here. A project with no running app keeps the file with Status: Not deployed.
Example (illustrative): Status: Live | Deployed version: v1.4.0 at abc1234 on 2026-12-20 | Module ifc-chat: on, set by the `chat_enabled` switch, observed 2026-12-29T09:00-05:00.
