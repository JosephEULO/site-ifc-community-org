# Current status (live app)
Created/updated: 2026-12-29 | Claude Duet | Anthropic cloud session | ROLL-300 | seeded from the v3.0.0 template
Updated: 2026-12-29T16:55:00-05:00 | Claude Duet | Anthropic cloud session | RECORD-002 | first real contents

This file says what is actually running in the live app right now. Unlike the logs, it is **replaced in place**: keep only the current state, under about 100 lines. The history of how it got there stays in BUILD-LOG.md and CHANGELOG.md.

Last checked: 2026-12-29T16:52:00-05:00 | Claude Duet | Anthropic cloud session | RECORD-002. How: read the Cloudflare deployment records of the production site and Workers, the switch and migration tables of the production database (reads only, no member data) and the GitHub release runs. The pages themselves were not opened in this check. "Observed" means seen in those records at that time. "Reported" lines come from the STATUS-001 check of 2026-12-28 (draft PR #180) or from today's release threads, and were not checked again.

## Live app
- Status: Live (observed: the newest production deployments succeeded).
- Where it runs: Cloudflare, production.

| Part | Name | Address | Live commit | Deployed (UTC) |
|---|---|---|---|---|
| Community app | Pages `ifc-community-prod` (deployment 8e76f04e) | community.theindiefilmcollective.org and the chapter addresses | `783a419bd12a8b49d12c363be3c65d945aafa81d` (PR #187) | 2026-12-29 21:35:29 |
| Data service | Worker `ifc-data-prod` (version acbfa482) | api.theindiefilmcollective.org | same, deploy-production run 52618623132 | 2026-12-29 21:35:09 |
| Media service | Worker `ifc-media-prod` (version 8440129a) | media.theindiefilmcollective.org | same, run 52618623132 | 2026-12-29 21:35:17 |
| Super Admin site | Pages `ifc-superadmin` | superadmin.theindiefilmcollective.org | `8c36f3803dc809b837d08165084453586a78531b` | 2026-12-13 04:17:51 |

- Deployed version: there are no release tags; the commit is the version. Previous live commit, for a rollback: `7168ba26` (Pages deployment 39a3333d).
- Smoke test (16 steps): last passed on `7168ba26` (run 52575129209, 17:29 UTC). It has not been run on `783a419b`, which changed only the look of the sign-in buttons.
- Database: `ifc-community-prod`, 89 migrations applied; newest 0091_founder_feedback (16:26:53 UTC) and 0079_member_notice_emails (16:22:12 UTC), both on 2026-12-29 (observed).

## Turned on right now
Observed 2026-12-29T16:52-05:00 in the production switch table (`community_modules`: 148 rows, 143 on). A switch with no row uses the module catalog's default, marked *. Change them in Admin > Modules or on the Super Admin site.

| Module or feature | State |
|---|---|
| Every switch with a row, except the five below | on |
| member_notice_emails (emails when someone reaches out; at most 3 a day, new activity only) | on since 2026-12-29 16:27:42 UTC |
| quiet_online_dot, chat_icon_setting, handle_choice (FOUNDER-001, migration 0091) | on since 2026-12-29 16:27:09 UTC |
| invite_only_join, signin_apple, signin_passkeys | on |
| turnstile (the "I'm human" check), posthog, web_analytics | **off** |
| teen_membership, teen_jurisdiction_rules | **off** |
| cinematic_event_page* | off, no row (catalog default, reported in #180) |

Sign-in buttons: Google and Facebook are turned on in the production build (`VITE_OAUTH_PROVIDERS` in deploy-production.yml); Apple and passkeys by the switches above.

## Connected services
Reported (STATUS-001 check, 2026-12-28), not checked again today:
- Cloudflare Pages, Workers, D1, R2, Images and Realtime: connected.
- Brevo (email), OneSignal (push), Google, Facebook and Apple sign-in: set up. Turnstile: set up, switched off.
- GitHub: runs releases and nightly database backups.
- Not connected: any AI provider, Stripe, TMDB.

## Known problems right now
Reported (STATUS-001, 2026-12-28), not checked again today:
- The community's AI guides cannot answer: their switches are on, but no AI key is set.
- The 07:37 UTC backup request cannot run, because its dispatch secret is not set; GitHub's own nightly backup still runs.
- A visitor's newsletter sign-up box stays closed while turnstile is off (HANDOFF.md, SIGNIN-002).
- Edge on one member's computer showed a certificate warning for the community address while Chrome was fine; the certificate is a Cloudflare one renewed 2026-12-26 (reported by the owner from a founding member; likely that computer's Edge or antivirus).
- Spanish, French and Portuguese still say "Join" where English now says "Request an invite" (PR #186).

## Not yet live
- The Super Admin site is still on its 2026-12-13 build; later merges that touch it are not on it.
- In progress on 2026-12-29, no pull request yet (reported by the owner's project notes): a slide-out side menu with a "More" tab and new phone tabs Home, Lounge, Discover, Me; the front site's invite form opening by itself when "Request an invite" is tapped (today one more tap is needed on theindiefilmcollective.org).
- Open pull requests are not live: #86, #100, #105, #130, #149, #150, #151, #161, #163, #166, #173, #174, #175, #176, #180, #181.

## Operating instructions
Read at session start, after HANDOFF.md. Update this file in the same pull request as any change that alters the live app: a deployment, a rollback, a module switch or setting change, a connected or disconnected service, or an outage. Also update it whenever you look at the live app and find it differs from this file. Write only what you saw yourself, and mark anything you did not see as "reported" with who reported it. If you could not check the live app, say so in "Last checked" and leave the old entries, marked unverified. Never put secrets, API keys, tokens, signed URLs, personal data or member data here. A project with no running app keeps the file with Status: Not deployed.
Example (illustrative): Status: Live | Deployed version: v1.4.0 at abc1234 on 2026-12-20 | Module ifc-chat: on, set by the `chat_enabled` switch, observed 2026-12-29T09:00-05:00.
