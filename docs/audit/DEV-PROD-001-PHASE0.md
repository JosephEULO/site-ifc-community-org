# DEV-PROD-001 Phase 0: code review, UI difference list and pre-build audit

- **Pinned sha:** IFC `main` `ed51c9533274b895444517907a19a7e0656b5120` (includes `ed51c95` docs merge and `a88b855` DEV-OPS-006).
- **Plan:** governance `registry/DEV-PROD-001-PRODUCTION-PLAN.md` at governance main `2e47518`.
- **Date:** 2026-12-11. Engineer session `session_01XhKYjTdD2NDvaeY5b7rRXM`.
- **Scope:** read-only code reading. No Cloudflare, Supabase or other live service was contacted, nothing was deployed, no workflow was changed. No secret value or member data appears here. Paths are relative to `community-app/` unless they start with `.github/`.
- **Method:** answers A and B by the engineer from the code; audit C by the engineer with a delegated sweep, spot-checked. Duet should check C independently, as the plan requires.

## Summary for the owner

1. **Sessions are not signed with `AUTH_SECRET`** (Q3). Changing it does **not** sign members out. A member stays signed in at cutover if the `sessions` table is copied and the site stays on `community.theindiefilmcollective.org`. Decision D4 needs rewording: "sign everyone out" means *not copying* (or clearing) `sessions`.
2. **No write-pause switch exists** (Q2), so Phase 0 step 4 is needed.
3. **Presence stores nothing durable** (Q4): production can start with an empty `PresenceRoom` (D5 as recommended).
4. **Brevo fails closed but keeps a queue** (Q6). Rehearsal without a key sends nothing, but queued emails wait in the copied database and would be sent by whichever copy later gets a key.
5. **The UI on the pilot branch has nothing members use that main lacks** (B). The UI source is identical; `0009_film_synopsis.sql` was already dropped by owner decision and its column comes from `0022`.
6. **Audit:** no Critical. One High (a front-end dependency advisory, `dompurify` 3.4.18 through `posthog-js`). Six Medium, including test and preview origins trusted by the live data API and an unnotified Super Admin account-takeover route.

## Live values (coordinator-reported, read-only Cloudflare read, 2026-12-11; not read by this engineer session)
| Where | Setting | Value |
|---|---|---|
| Pages `ifc-staging`, production env | `VITE_BACKEND` | `cloudflare` |
| | `VITE_FUNCTIONS_BACKEND` | `cloudflare` |
| | `VITE_MEDIA_BACKEND` | `r2` |
| | `VITE_PRESENCE_BACKEND`, `VITE_STRIPE_WEBHOOK_BACKEND` | not set |
| `ifc-media-staging` | `MEDIA_AUTH` | `data` |
| | `APP_ORIGINS` | `https://community.theindiefilmcollective.org`, `https://ifc-staging.pages.dev`, `http://localhost:5173` |
| `ifc-data-staging` | `PASSKEY_RP_ID` | `theindiefilmcollective.org` |
| | `PASSKEY_ORIGINS`, `APP_ORIGIN` | `https://community.theindiefilmcollective.org` |
| | `DAILY_UPKEEP` | `off` |
| | `ALLOWED_ORIGINS` | `community.`, `ifc-staging.pages.dev`, `www.`, apex, `studio.`, `card.`, `cloud-save-test.ifc-member-card.pages.dev`, `festivals.`, `signin-preview.ifc-festivals.pages.dev` (all `https://`) |

What these values mean for the answers below:
- **Q1 (data API and media):** the live app talks to the data Worker (`VITE_BACKEND=cloudflare`). The media Worker asks the data Worker (`MEDIA_AUTH=data`), so neither reads Supabase today. Production must set the same values explicitly.
- **Q1 (functions Worker):** `VITE_FUNCTIONS_BACKEND=cloudflare` routes Supabase-client `functions.invoke` calls to the functions Worker (`src/core/api/functionsRouter.ts:28-29`), and that Worker is Supabase-backed. With `VITE_BACKEND=cloudflare` the Supabase-client paths sampled are guarded by `BACKEND` checks, so members should not reach it: `src/core/live/index.ts:19-24`, `src/core/legal/index.ts:135`, `src/core/services/config.ts:69-77`, `src/core/services/humanPass.ts:14,24`, `src/features/account/ModuleSync.tsx:16-19`. Not every module was checked. **Recommendation:** production leaves `VITE_FUNCTIONS_BACKEND` and `VITE_FUNCTIONS_URL` unset and does not build `ifc-functions-prod` or `ifc-scheduler-prod`, unless a full check finds a live caller.
- **Presence:** `VITE_PRESENCE_BACKEND` unset does not matter. With `VITE_BACKEND=cloudflare` the app uses the data Worker's `/presence` directly (`src/core/community/index.ts:17-19`).
- **Stripe webhook:** `VITE_STRIPE_WEBHOOK_BACKEND` unset does not matter, because the address comes from the data service when it is configured (`src/core/billing/index.ts:64`).
- **Turnstile:** `src/core/services/config.ts:77` forces Turnstile off in the app's cached config on the Cloudflare backend. This is relevant to audit finding L1. Whether the data API's own Turnstile check still applies is not verified.
- **M1 and the media `APP_ORIGINS`:** the live values confirm M1. The live media `APP_ORIGINS` also includes `http://localhost:5173` and `ifc-staging.pages.dev`; production must list `community.` only.
- **D3:** keeping `PASSKEY_RP_ID=theindiefilmcollective.org` keeps member passkeys working.

### D4 correction
- The owner's intent "members sign in once at cutover" is achieved by **not copying the `sessions` table**, or by emptying it in production after the import. Changing `AUTH_SECRET` does not do it.
- Production still gets a **new** `AUTH_SECRET`; that only cancels sign-ins in progress.
- If `sessions` is ever copied, empty staging's `sessions` table in Phase 5.

## A. Answers to Q1–Q7 and Q11

### Q1. Does main still read Supabase?
| Part | Reads Supabase? | Evidence |
|---|---|---|
| Data Worker (`cloudflare/data`) | **No.** Comments only (the code is a port of the Supabase functions). | `grep -i supabase cloudflare/data/src` gives comments only; no `SUPABASE_*` binding in `cloudflare/data/wrangler.jsonc`. |
| Media Worker | **Only when `MEDIA_AUTH` is not `data`.** Default is `supabase`: sign-in checked with Supabase Auth, permission via Supabase RPC, and files uploaded before R2 are copied from Supabase Storage on first request. With `MEDIA_AUTH=data` it asks the data Worker and never copies. | `cloudflare/media/src/checks.ts:1-16,43,56`; `cloudflare/media/src/supabase.ts:15,23,37-44`; `cloudflare/media/src/index.ts:135` (copy into R2). |
| Functions Worker | **Yes, throughout.** It is the Edge Functions ported, talking to Supabase with the same keys; its own `/presence` checks sign-in with Supabase Auth. The app calls it only when `VITE_FUNCTIONS_BACKEND=cloudflare`. | `cloudflare/functions/src/index.ts:1-19`; `cloudflare/functions/src/presence.ts:128-146`; `src/core/api/functionsRouter.ts:6-7`. |
| Scheduler Worker | **Yes, but its crons are off.** `/health` and the newsletter unsubscribe link still call Supabase REST (`rpc/unsubscribe_newsletter`), and its jobs use `SUPABASE_SERVICE_ROLE_KEY`. | `cloudflare/scheduler/wrangler.jsonc:13-15,40`; `cloudflare/scheduler/src/index.ts:41,51,68-69,92-94`. |
| Front end | **Only through switches.** `VITE_BACKEND` (mock / supabase / cloudflare), `VITE_MEDIA_BACKEND`, `VITE_FUNCTIONS_BACKEND`, `VITE_PRESENCE_BACKEND` and `VITE_STRIPE_WEBHOOK_BACKEND` each default to Supabase (or mock) when unset. | `src/core/api/backend.ts:1-12`; `src/core/media/provider.ts:5-6,31`; `src/core/api/functionsRouter.ts:6-7`; `src/core/community/presenceSocket.ts:5-6`; `src/core/billing/index.ts:55-70`. |

**Consequence for production:** the production Pages build must set `VITE_BACKEND=cloudflare` and `VITE_MEDIA_BACKEND=r2` explicitly; any switch left unset falls back to Supabase. Section 1 of the plan does not list `VITE_BACKEND`, `VITE_FUNCTIONS_BACKEND` or `VITE_PRESENCE_BACKEND` among the live Pages vars; the coordinator should read their live values (not verified here). `ifc-media-prod` needs `MEDIA_AUTH=data`. Whether production needs the functions and scheduler Workers at all depends on those switches. If they stay Supabase-backed, carrying `SUPABASE_*` is a code task first, as the plan says. **Open:** with `MEDIA_AUTH=supabase`, pre-R2 files are copied only when first requested. Confirm that every pre-R2 file is already in R2 before staging's bucket is treated as complete.

### Q2. Is there a write-pause or read-only switch?
**No.** The only write refusal is "view as" (a Super Admin previewing as a member): `src/index.js` (`VIEW_AS_READS` and the `actor.viewAs` check, lines 56, 76-78). There is no maintenance flag, setting or module switch for writes (`grep -i 'read.only|maintenance|pause'` in `cloudflare/data/src` finds none). Cron jobs also write, so a pause must cover `scheduled()` too (`src/index.js:62`). **Phase 0 step 4 is needed.**

### Q3. Cookies, sessions and collision risk on `.theindiefilmcollective.org`
- **Sessions are bearer tokens, not cookies.**
  - The app keeps the token in `localStorage` under `ifc.dataSession` (`src/core/api/cloudflareClient.ts:9,21,79`) and sends `Authorization: Bearer`.
  - The data Worker stores only `sha256(token)` in D1 `sessions`, with 30-day rolling expiry (`cloudflare/data/src/actor.js:28-44`; `SESSION_DAYS` in `cloudflare/data/src/auth/accounts.js:8`).
- **`AUTH_SECRET` does not sign sessions.** It keys HMACs for short-lived items only (`authSecret()` in `cloudflare/data/src/auth/accounts.js:11-14`; uses in `modules/auth.js:22,68,136,184,224,242,305,368` and `modules/signinMore.js:45,141,195,230`):
  - email codes
  - OAuth state
  - Facebook pending codes
  - hand-off codes
  - passkey challenges
  - rate-limit IP keys
  
  Rotating it only cancels sign-ins in progress at that moment.
- **The only cookies are short-lived browser-binding cookies:** `__Host-ifc_oauth_google`, `__Host-ifc_oauth_facebook`, `__Host-ifc_oauth_apple` and `__Host-ifc_fb_pending`.
  - Flags: `Path=/; HttpOnly; Secure`, `SameSite=Lax`, except Apple which is `SameSite=None` because Apple POSTs back cross-site.
  - Lifetime: 10 minutes.
  - Evidence: `cloudflare/data/src/modules/auth.js:120-123,296-297`; `cloudflare/data/src/modules/signinMore.js:180-181`.
- **Collision risk: none.**
  - The `__Host-` prefix forbids a `Domain` attribute, so each cookie belongs only to the exact API host (`api-staging.` versus `api.`). Staging and production cookies cannot collide.
  - The session lives in `localStorage` of the `community.` origin, so if staging's UI later moves to another host its tokens stay separate.
- **What this changes in the plan:**
  - D4 is decided by whether `sessions` is copied, not by `AUTH_SECRET`. Copy the table and members stay signed in; leave it out (or empty it after import) and everyone is signed out once.
  - Give production a new `AUTH_SECRET` either way.
  - If `sessions` is copied, empty staging's `sessions` table in Phase 5, because those hashes would still be valid against the staging API.

### Q4. Does `PresenceRoom` store anything durable?
**No.** The data Worker's `PresenceRoom` keeps only per-socket attachments in memory (`serializeAttachment`, `getWebSockets`, `acceptWebSocket`). There is no `state.storage`, SQL or alarm (`cloudflare/data/src/presence.js:21,37-82`; 121 lines). The class is declared `new_sqlite_classes`, but the SQLite store is unused. Production can start empty (D5).

### Q5. Which Worker defines `PresenceRoom`?
**Both, separately.**
- **Data Worker:** `cloudflare/data/src/presence.js:37`, exported in `src/index.js:52`, bound as `PRESENCE` with migration `v1-presence` (`cloudflare/data/wrangler.jsonc`, dev and `env.staging`).
- **Functions Worker:** its own class (`cloudflare/functions/src/presence.ts:55`, exported in `cloudflare/functions/src/index.ts:13`), bound in `cloudflare/functions/wrangler.jsonc:14,28`. Neither binding sets `script_name`, so these are two independent namespaces.

With `VITE_BACKEND=cloudflare` the app uses the data Worker's `/presence` (`src/core/community/index.ts:8,17-19`; `src/core/community/cloudflarePresence.ts`). The functions Worker's presence is the older path behind `VITE_PRESENCE_BACKEND`, and it authenticates with Supabase.

### Q6. Does the code fail closed without `BREVO_API_KEY`?
**Yes, but it keeps a queue.**
- **Sign-in codes:** `sendCodeEmail` throws 503 `email_not_set_up` (`cloudflare/data/src/auth/accounts.js:143`).
- **Email outbox:** `runEmailOutbox` answers 503 "Not connected yet: Brevo" and leaves the emails waiting (`cloudflare/data/src/modules/senders.js:112-124,1101-1104`).
- **Newsletter and confirm emails:** same check (`cloudflare/data/src/modules/outreach.js:524-530`).

**Risk:** queued `email_outbox` and newsletter rows are copied with the database. If a rehearsal or staging copy is later given a real key, it sends emails queued from member actions. Before Phase 2, clear or mark-as-sent the outbox in rehearsal copies. At cutover, decide which side sends what is queued (D8).

### Q7. What do the three data-Worker crons do?
Defined in `cloudflare/data/src/modules/senders.js:1766-1781`, dispatched by `runScheduled` (`src/index.js:62`).

| Cron | Jobs |
|---|---|
| `* * * * *` | `send-emails` (email outbox through Brevo); `send-push` (push outbox through OneSignal, and pruning). |
| `*/10 * * * *` | `send-newsletter` (newsletter deliveries through Brevo); `community-guide` (AI guide jobs, `guides.js runGuideJobs`, which also purge old guide chats); `front-site-signups` (copies new sign-up cards from `FRONT_DB` into `onboarding_signups`, `frontSiteSync.js`). |
| `0 9 * * *` | `daily-upkeep` (retention clean-up, tier refresh, health alert, and the weekly digest on Mondays in New York; `runDaily`, `senders.js:1581-1589`), **only while `DAILY_UPKEEP` is `on`** (`senders.js:1771-1772`). `listing-archive` (archives casting calls and jobs closed 90 days) **runs regardless of `DAILY_UPKEEP`**. |

**For the cutover:**
- During rehearsal and the pause, all three crons write to D1 and can send email, pushes or AI calls. A rehearsal Worker needs `triggers.crons: []`.
- `front-site-signups` must run on only one side at a time, because both sides read the shared `FRONT_DB`.

### Q11. Does Cloudflare Images hold originals?
**No.** The media Worker uses the `IMAGES` binding only to transform in memory (`env.IMAGES.input(...).transform(...).output(...)`, `cloudflare/media/src/index.ts:59-66`). Everything it stores goes to R2 `MEDIA` (`index.ts:78,103,135`). Only the R2 bucket needs copying. Caveat: Q1's on-demand copy of pre-R2 Supabase files.

Note: the top-level (default) block of `cloudflare/media/wrangler.jsonc` binds `ifc-media-staging`, and `env.dev` binds `ifc-media-dev`. A production media config must not inherit the top-level block (see C, hosts).

## B. Pilot UI branch versus main (Phase 0 step 5)

- **Pilot:** `feature/rough-cuts-insight` at `f81d92d3f97b79c0b136543a70380077cbf13fd6`. **Main:** `ed51c95`.
- **`f81d92d` is an ancestor of main.** `git merge-base` is `f81d92d` itself, merged in `9b8dfcd` (DEV-INTEGRATION-001, owner-approved). Main is 73 commits ahead.
- **The front-end source is identical.** No non-test file under `src/`, `index.html`, `public/`, `package.json` or `vite.config.ts` differs. Under `src/` only 7 test files and the new `src/test/chapterFixtures.ts` differ.
- **The media, functions and scheduler Workers are identical.**
- **All other differences are in the data Worker.** The live `ifc-data-staging` already runs a build of main (version `30a36bbe`, coordinator-verified byte-identical to `049b89f`, which is unchanged in `cloudflare/data` up to `ed51c95`). So no member-facing behaviour on the live API comes from the pilot's data Worker code.
- **Pilot-only member-facing features: none.** **Pilot-only migrations:** `0009_film_synopsis.sql`, already decided. It duplicates `0022_film_details.sql:11` (`alter table films add column synopsis`); the merge did not take it (owner decision: delete); and the Rough Cut synopsis box (`src/features/insight/LoglineSynopsis.tsx`) still saves through `0022` and `filmDetails.js`.
- **In the conflict-resolved files** (data `package.json`, `src/index.js`, `content.js`, `films.js`, `overview.js`), the pilot-only lines are older forms that main refactored (for example `resolveActor` without `applyViewAs`, and films synopsis validation now in `filmDetails.js`). No behaviour is lost. Expected.
- **Unknown items: none.**

99 files differ (direction pilot → main). "Main only" means the file exists only on main; "pilot only" means only on the pilot.

| File | Status | Lines (main vs pilot) | Mark |
|---|---|---|---|
| `cloudflare/data/README.md` | changed | +1/-0 | expected (main newer) |
| `cloudflare/data/migrations/0009_film_synopsis.sql` | pilot only | +0/-9 | **pilot-only, decided**: duplicate of applied `0022_film_details.sql` (`films.synopsis`); not taken in merge `9b8dfcd` (owner decision: delete). Feature still present on main via 0022 + `filmDetails.js`. |
| `cloudflare/data/migrations/0011_front_site_sync.sql` | main only | +7/-0 | expected (main newer) |
| `cloudflare/data/migrations/0015_listing_archive.sql` | main only | +17/-0 | expected (main newer) |
| `cloudflare/data/migrations/0016_bug_screenshots.sql` | main only | +15/-0 | expected (main newer) |
| `cloudflare/data/migrations/0017_delete_for_me.sql` | main only | +16/-0 | expected (main newer) |
| `cloudflare/data/migrations/0018_rough_cut_events.sql` | main only | +43/-0 | expected (main newer) |
| `cloudflare/data/migrations/0019_chat_photos_reactions.sql` | main only | +20/-0 | expected (main newer) |
| `cloudflare/data/migrations/0020_job_images.sql` | main only | +16/-0 | expected (main newer) |
| `cloudflare/data/migrations/0021_view_as.sql` | main only | +5/-0 | expected (main newer) |
| `cloudflare/data/migrations/0022_film_details.sql` | main only | +25/-0 | expected (main newer) |
| `cloudflare/data/migrations/0023_project_details.sql` | main only | +39/-0 | expected (main newer) |
| `cloudflare/data/migrations/0024_rough_cut_event_cover.sql` | main only | +7/-0 | expected (main newer) |
| `cloudflare/data/migrations/0025_room_features.sql` | main only | +27/-0 | expected (main newer) |
| `cloudflare/data/migrations/0026_short_referral_links.sql` | main only | +9/-0 | expected (main newer) |
| `cloudflare/data/migrations/0027_luminary_badge.sql` | main only | +5/-0 | expected (main newer) |
| `cloudflare/data/migrations/0028_engagement_tracker.sql` | main only | +69/-0 | expected (main newer) |
| `cloudflare/data/migrations/0029_chapters.sql` | main only | +157/-0 | expected (main newer) |
| `cloudflare/data/migrations/0030_independent_crews.sql` | main only | +149/-0 | expected (main newer) |
| `cloudflare/data/migrations/0031_ai_failover.sql` | main only | +45/-0 | expected (main newer) |
| `cloudflare/data/migrations/0032_guide_skills_memory.sql` | main only | +24/-0 | expected (main newer) |
| `cloudflare/data/migrations/0033_chapter_archive.sql` | main only | +2/-0 | expected (main newer) |
| `cloudflare/data/package.json` | changed | +1/-1 | expected (main newer) |
| `cloudflare/data/src/actor.js` | changed | +18/-0 | expected (main newer) |
| `cloudflare/data/src/http.js` | changed | +1/-1 | expected (main newer) |
| `cloudflare/data/src/index.js` | changed | +19/-3 | expected (main newer) |
| `cloudflare/data/src/modules/admin.js` | changed | +60/-1 | expected (main newer) |
| `cloudflare/data/src/modules/aiFailover.js` | main only | +278/-0 | expected (main newer) |
| `cloudflare/data/src/modules/badges.js` | main only | +139/-0 | expected (main newer) |
| `cloudflare/data/src/modules/billing.js` | changed | +67/-10 | expected (main newer) |
| `cloudflare/data/src/modules/challenges.js` | changed | +18/-4 | expected (main newer) |
| `cloudflare/data/src/modules/chapters.js` | main only | +574/-0 | expected (main newer) |
| `cloudflare/data/src/modules/chat.js` | changed | +182/-15 | expected (main newer) |
| `cloudflare/data/src/modules/community.js` | changed | +15/-9 | expected (main newer) |
| `cloudflare/data/src/modules/content.js` | changed | +14/-4 | expected (main newer) |
| `cloudflare/data/src/modules/core.js` | changed | +1/-1 | expected (main newer) |
| `cloudflare/data/src/modules/crews.js` | main only | +896/-0 | expected (main newer) |
| `cloudflare/data/src/modules/engagement.js` | main only | +522/-0 | expected (main newer) |
| `cloudflare/data/src/modules/events.js` | changed | +11/-2 | expected (main newer) |
| `cloudflare/data/src/modules/extras.js` | changed | +63/-46 | expected (main newer) |
| `cloudflare/data/src/modules/filmDetails.js` | main only | +139/-0 | expected (main newer) |
| `cloudflare/data/src/modules/films.js` | changed | +47/-23 | expected (main newer) |
| `cloudflare/data/src/modules/frontSiteSync.js` | main only | +100/-0 | expected (main newer) |
| `cloudflare/data/src/modules/guides.js` | changed | +301/-47 | expected (main newer) |
| `cloudflare/data/src/modules/listings.js` | changed | +118/-12 | expected (main newer) |
| `cloudflare/data/src/modules/media.js` | changed | +40/-5 | expected (main newer) |
| `cloudflare/data/src/modules/members.js` | changed | +27/-11 | expected (main newer) |
| `cloudflare/data/src/modules/operations.js` | changed | +6/-0 | expected (main newer) |
| `cloudflare/data/src/modules/overview.js` | changed | +73/-0 | expected (main newer) |
| `cloudflare/data/src/modules/projectDetails.js` | main only | +241/-0 | expected (main newer) |
| `cloudflare/data/src/modules/projects.js` | changed | +7/-2 | expected (main newer) |
| `cloudflare/data/src/modules/resources.js` | changed | +16/-5 | expected (main newer) |
| `cloudflare/data/src/modules/roomFeatures.js` | main only | +206/-0 | expected (main newer) |
| `cloudflare/data/src/modules/roughCutEvents.js` | main only | +383/-0 | expected (main newer) |
| `cloudflare/data/src/modules/senders.js` | changed | +9/-2 | expected (main newer) |
| `cloudflare/data/src/modules/spaces.js` | changed | +24/-4 | expected (main newer) |
| `cloudflare/data/src/modules/support.js` | changed | +17/-2 | expected (main newer) |
| `cloudflare/data/src/posts.js` | changed | +26/-7 | expected (main newer) |
| `cloudflare/data/src/profiles.js` | changed | +41/-0 | expected (main newer) |
| `cloudflare/data/test/admin.test.mjs` | changed | +31/-1 | expected (main newer), test only |
| `cloudflare/data/test/ai-failover.test.mjs` | main only | +269/-0 | expected (main newer), test only |
| `cloudflare/data/test/badges.test.mjs` | main only | +153/-0 | expected (main newer), test only |
| `cloudflare/data/test/billing.test.mjs` | changed | +1/-1 | expected (main newer), test only |
| `cloudflare/data/test/chapters.test.mjs` | main only | +347/-0 | expected (main newer), test only |
| `cloudflare/data/test/chat-extras.test.mjs` | main only | +100/-0 | expected (main newer), test only |
| `cloudflare/data/test/chat.test.mjs` | changed | +73/-0 | expected (main newer), test only |
| `cloudflare/data/test/content.test.mjs` | changed | +5/-1 | expected (main newer), test only |
| `cloudflare/data/test/crews.test.mjs` | main only | +322/-0 | expected (main newer), test only |
| `cloudflare/data/test/delete-for-me.test.mjs` | main only | +93/-0 | expected (main newer), test only |
| `cloudflare/data/test/engagement.test.mjs` | main only | +318/-0 | expected (main newer), test only |
| `cloudflare/data/test/film-details.test.mjs` | main only | +151/-0 | expected (main newer), test only |
| `cloudflare/data/test/films.test.mjs` | changed | +2/-2 | expected (main newer), test only |
| `cloudflare/data/test/front-site-sync.test.mjs` | main only | +129/-0 | expected (main newer), test only |
| `cloudflare/data/test/guide-skills-memory.test.mjs` | main only | +200/-0 | expected (main newer), test only |
| `cloudflare/data/test/helpers.mjs` | changed | +2/-2 | expected (main newer), test only |
| `cloudflare/data/test/job-images.test.mjs` | main only | +103/-0 | expected (main newer), test only |
| `cloudflare/data/test/listing-archive.test.mjs` | main only | +182/-0 | expected (main newer), test only |
| `cloudflare/data/test/members.test.mjs` | changed | +29/-0 | expected (main newer), test only |
| `cloudflare/data/test/overview.test.mjs` | changed | +51/-0 | expected (main newer), test only |
| `cloudflare/data/test/project-details.test.mjs` | main only | +175/-0 | expected (main newer), test only |
| `cloudflare/data/test/room-features.test.mjs` | main only | +183/-0 | expected (main newer), test only |
| `cloudflare/data/test/rough-cut-events.test.mjs` | main only | +239/-0 | expected (main newer), test only |
| `cloudflare/data/test/senders.test.mjs` | changed | +3/-2 | expected (main newer), test only |
| `cloudflare/data/test/short-referral-links.test.mjs` | main only | +125/-0 | expected (main newer), test only |
| `cloudflare/data/test/space-insiders.test.mjs` | main only | +113/-0 | expected (main newer), test only |
| `cloudflare/data/test/support.test.mjs` | changed | +33/-0 | expected (main newer), test only |
| `cloudflare/data/test/view-as.test.mjs` | main only | +131/-0 | expected (main newer), test only |
| `cloudflare/data/wrangler.jsonc` | changed | +8/-3 | expected (main newer) |
| `scripts/backup/README.md` | changed | +79/-0 | expected (main newer) |
| `scripts/backup/d1-backup.sh` | main only | +110/-0 | expected (main newer) |
| `scripts/backup/d1-backup.test.sh` | main only | +95/-0 | expected (main newer), test only |
| `src/core/chapters/chapters.test.ts` | changed | +31/-26 | expected (main newer), test only |
| `src/core/chapters/cloudflare.test.ts` | changed | +11/-11 | expected (main newer), test only |
| `src/core/chapters/site.test.ts` | changed | +10/-10 | expected (main newer), test only |
| `src/features/admin/admin.ui.test.tsx` | changed | +3/-3 | expected (main newer), test only |
| `src/features/chapters/chapters.ui.test.tsx` | changed | +41/-32 | expected (main newer), test only |
| `src/features/networking/networking.test.ts` | changed | +3/-3 | expected (main newer), test only |
| `src/features/networking/pass.test.tsx` | changed | +1/-1 | expected (main newer), test only |
| `src/test/chapterFixtures.ts` | main only | +40/-0 | expected (main newer), test only |

## C. Pre-build audit (Phase 0 step 6), at `ed51c95`

**Context:**
- No production environment exists in any `wrangler.jsonc`. The `env.staging` block of the data Worker serves the live community, so staging findings are live findings today.
- Severity is the engineer's proposal; Duet and the owner decide.
- "Sampled" means that only part of the code was read for that check; everything else is listed as not verified.

### Critical
None found.

### High
**H1. Front-end dependency advisory: `dompurify` 3.4.18 (< 3.5.0), pulled in through `posthog-js`.**
- Source: `pnpm audit` (via corepack, registry reachable); `pnpm-lock.yaml:1300,2291,3175`.
- Rated high: SAFE_FOR_TEMPLATES bypass. Whether this app's code paths can be exploited is not verified. It matters more than usual because session tokens are in `localStorage` (M3).
- Fix: upgrade `posthog-js`, or add a pnpm override for `dompurify` at 3.5.0 or later, then re-run the audit.

### Medium
**M1. The live data API trusts preview and test origins.**
- `cloudflare/data/wrangler.jsonc` `env.staging.vars.ALLOWED_ORIGINS` (line 66) includes:
  - `https://ifc-staging.pages.dev`
  - `https://cloud-save-test.ifc-member-card.pages.dev`
  - `https://signin-preview.ifc-festivals.pages.dev`
- The same list drives:
  - credentialed CORS (`cloudflare/data/src/http.js:1-12`)
  - the OAuth `redirect_to` allowlist (`cloudflare/data/src/auth/accounts.js:132-140`)
  - presence (`cloudflare/data/src/presence.js:110-113`)
- Risk: whoever controls a deploy on those Pages projects receives sign-in hand-off codes and can mint 30-day sessions.
- Fix: production gets `https://community.theindiefilmcollective.org`, plus only the confirmed consumers, as the plan already proposes. Remove the test hosts from staging too, and use a separate, narrower redirect list.

**M2. About 259 routes are `allow: anyone` at the router, including about 150 writes; authorization happens only inside the handlers.**
- Examples:
  - `cloudflare/data/src/modules/operations.js:602-614` (`/trash`, `/retention`, `/upkeep/run`)
  - newsletter send in `outreach.js`
  - `services.js:278-282`
  - `live.js:1425-1444`
  - `projects.js:572-588`
  - `listings.js:637-650`
- About 60 of these handlers were sampled. All check access correctly, and no bypass was found. The unsampled ones are not verified.
- Fix: declare the real rule (`member` or `superAdmin`) on each route, so the router fails closed.

**M3. Session token in `localStorage`, with rolling renewal and no absolute maximum age.**
- `src/core/api/cloudflareClient.ts:9,21`; `cloudflare/data/src/actor.js:38-42`.
- A stolen token can be kept alive indefinitely, and any XSS (see H1) can read it.
- Fix: an absolute session lifetime and a Content-Security-Policy. Longer term, an HttpOnly cookie.

**M4. A Super Admin can take over a member's sign-in without telling the member.**
- `POST /admin/members/:id/sign-in` (`cloudflare/data/src/modules/admin.js:544-571`):
  - replaces the member's email
  - unlinks Google and Facebook
  - deletes their sessions
- It is audited, but the audit text records "No email was sent to the old address".
- "View as" (`actor.js:19-26`) is not audited.
- Fix: notify the old address, require a recent re-authentication for this action, and audit view-as.

**M5. Retention clean-up does not run on its own.**
- `DAILY_UPKEEP` is `"off"` in staging (`cloudflare/data/wrangler.jsonc`, `env.staging.vars`). So `runDaily` (retention, trash purge, health alert) runs only when a Super Admin triggers it.
- Auth tables do tidy themselves on sign-in requests (`cloudflare/data/src/auth/accounts.js:40-50`), and guide chats are purged by guide jobs (`guides.js:1336-1346`).
- Fix: turn it on after cutover, as the plan intends, and record the retention periods in the privacy policy.

**M6. Member content is sent to third-party AI providers.**
- What is sent:
  - first name, handle, roles, city
  - post and comment bodies
  - the member's last guide chat messages
  - the guide's notes about the member
- Recipients:
  - Anthropic, OpenAI and Gemini (`cloudflare/data/src/modules/guides.js:214-243,316`)
  - through the free-AI failover, Groq, OpenRouter and Workers AI (`guides.js:283-286`; `aiFailover.js:53-61`)
  - translation sends text to Workers AI (`translate.js:266`)
- Prompts are built at `guides.js:1080-1105,1555-1590`.
- Switches gate this: `guide_*` and `ai_failover`. The failover starts off, according to the commit history.
- Fix: disclose this in the privacy policy, keep providers with unknown retention away from direct messages, and send fewer fields.

### Low
- **L1.** A member's address receives a code even when the Turnstile check fails, up to 10 per day. Once a non-member address hits its daily cap, the `busy` answer tells it apart from a member's (`cloudflare/data/src/modules/auth.js:41-62`).
- **L2.** Turnstile accepts `localhost` as the hostname in every environment (`cloudflare/data/src/auth/turnstile.js:17`; `outreach.js:446`; `senders.js:1694`). Fix: allow it in dev only.
- **L3.** Media `upload()` checks only the `Content-Length` header before reading the body (`cloudflare/media/src/index.ts:73-75`). Whether a larger body is refused after it is read is not verified. Fix: check `bytes.length`.
- **L4.** `/members/find` and `/members/by-ids` are open to visitors. `find` loads every profile on each call (`members.js:244-246,277-290`), which allows scraping and load spikes. Fix: rate limit, and page in SQL.
- **L5.** `/billing/referral-click` has no rate limit (`billing.js:621,715-721`).
- **L6.** A `moderateMessage` action of `__proto__` or `constructor` causes a 500 (`live.js:770-773`). Fix: `Object.hasOwn`.
- **L7.** `resolveActor` does not filter `deleted_at` or `trashed_at` (`actor.js:33-36`). It relies on sessions being deleted on deletion or trashing, which they are (`operations.js:153`, `members.js:461`).
- **L8.** Legacy Supabase functions compare the service-role bearer with `!==`, which is not constant-time (`supabase/functions/send-emails/index.ts:23` and siblings). This goes away with Supabase.
- **L9.** Dev settings: `SIGNIN_TEST_PAGE` is `on` and `http://localhost:5173` is in the allowed origins (`cloudflare/data/wrangler.jsonc:25-29`). Production must not copy the dev block.

### Passed (information)
- **Secrets in the repository and its history: none found.**
  - Checked the working tree and `git log -p --all` for private keys, `AKIA`, `sk_live`/`sk_test`, `xkeysib-`, `GOCSPX-`, `ghp_`, `AIza`, service-role JWTs and committed `.env` files.
  - Public values only: two Supabase **anon** JWTs in the functions, media and scheduler `wrangler.jsonc` files, the Google client id and the Facebook app id.
  - A test-time generated key (`cloudflare/data/test/signin-more.test.mjs:79`) and a rehearsal dummy `AUTH_SECRET` (`cloudflare/data/rehearsal/serve.mjs:42`).
  - Not run: gitleaks itself. Installing tools was not available in this session, so pattern grep was used instead.
- **Sessions:**
  - 256-bit random tokens, stored as SHA-256. Sign-out and sign-out-everywhere exist.
  - CORS matches the exact origin.
  - Cookies are covered under Q3.
- **OAuth:**
  - Google and Facebook use random state bound to the browser cookie: single use, 10 minutes, PKCE S256.
  - Google and Apple use a nonce. ID tokens are claim-checked as they come straight from the token endpoint.
  - `redirect_to` must match an exact origin (but see M1).
  - Hand-off codes are single use and last 120 seconds.
- **Passkeys:**
  - Challenges are HMAC-stored, single use, bound to purpose and member, and last 5 minutes.
  - Origin, type, `crossOrigin` and the RP ID hash are checked; user verification is required; the counter must increase.
  - Adding or removing a passkey needs a sign-in within the last 15 minutes.
- **Email codes:**
  - 6 digits without bias, HMAC-stored, 10-minute expiry.
  - Guesses: 5 wrong per code and 20 per address per day.
  - Sends: 5 per hour and 10 per day per address; 10 per hour per IP.
  - Checks: 30 per hour per IP.
  - `EMAIL_CODES_PER_DAY` caps codes to non-member addresses.
- **SQL:** every value is bound. Interpolated identifiers come from constants or allowlists. No injection found in the sampled modules.
- **Media Worker:**
  - With `MEDIA_AUTH=data`, the data Worker is asked over the service binding.
  - Signed links are HMAC-SHA256 with a TTL of 60–3600 seconds and a constant-time compare.
  - Paths are checked against a safe pattern (no `..`, `cloudflare/media/src/index.ts:53-55`), and uploads must be in the uploader's own folder.
  - PDFs are checked for the `%PDF-` header and capped at 10 MB. Responses send `nosniff`.
- **Logs:** no tokens, codes or email addresses found in log lines. A failed cron job can log up to 500 characters of its result (`senders.js`, in `runScheduled`), and unexpected errors are logged raw (`src/index.js`).
- **Super Admin:**
  - The role is `profiles.platform_role = 'super_admin'` (`cloudflare/data/src/policies.js:6`), set only in the database. `setModerator` cannot grant it.
  - Trash, purge, restore, retention, roles and sign-in-email changes are audited, and the audit log is kept at least 365 days.
- **Dependencies (data Worker, `npm audit`):** 5 high (`miniflare`, `wrangler`, `sharp`, `undici`, `ws`), all dev-only; `--omit=dev` finds 0. The app (`pnpm audit`) has H1 plus 1 moderate (`i18next` < 26.3.4). The media, functions and scheduler Workers have no package files of their own.

### Route authorization summary (data Worker, 522 routes)
| Group | Rule at the router |
|---|---|
| Sign-in: email codes, Google, Facebook, Apple, passkeys, hand-off exchange | `anyone`; rate-limited, Turnstile where configured |
| Token-gated public writes: invite accept, newsletter signup, confirm, unsubscribe and one-click, guide unsubscribe, Stripe webhook (signed, 300 s tolerance), onboarding sign-up (Turnstile) | `anyone`, by design |
| About 209 member routes (`/me`, settings, passkeys, chat, posts and others) | `member`; ownership checked in the handler |
| About 150 writes in operations, newsletter, live, projects, listings, events, resources, support and services | `anyone` at the router; real check in the handler (M2) |
| About 50 Super Admin routes (admin, lab, chapters, rough-cut events, crews, senders, AI failover, overview and stats) | `superAdmin` |
| `/presence` | origin allowlist plus session check |

No IDOR was found in the sampled routes. Unsampled routes are not verified.

### Hard-coded hosts that production must not inherit
| Where | Host | Production risk |
|---|---|---|
| `cloudflare/data/wrangler.jsonc` `env.staging` (lines 58, 66-68, 76) | `api-staging.`, `ifc-staging.pages.dev`, member-card and festivals test hosts | New production block needed (M1) |
| `cloudflare/data/wrangler.jsonc` top level (lines 19, 25-27, 40, 43) | `api-dev.`, `localhost:5173` | Dev only; do not copy |
| `cloudflare/media/wrangler.jsonc` top level (lines 8, 10, 13) | R2 `ifc-media-staging`, Supabase hosts, `ifc-staging.pages.dev` and `localhost:5173` in `APP_ORIGINS` | The default block **is** staging; production needs its own `env` |
| `cloudflare/functions/wrangler.jsonc:17,19,30,32` | Supabase hosts, `ifc-staging.pages.dev`, `localhost:5173` | Same: default block is staging |
| `cloudflare/scheduler/wrangler.jsonc:18-19,23,33-35` | `ifc-scheduler-staging` workers.dev, `ifc-staging.pages.dev`, Supabase | Same |
| `cloudflare/data/src/auth/turnstile.js:17`, `outreach.js:446`, `senders.js:1694` | `localhost` always allowed | L2 |
| `cloudflare/data/src/modules/guides.js:338`, `outreach.js:519` | `https://community.theindiefilmcollective.org` default | Intended |
| `src/features/admin/OnboardingSection.tsx:14` | `https://ifc-staging.pages.dev` fallback | Preview build only |
| `src/core/apiKeys/keyHelp.ts:101,125,141`, `src/locales/*/admin.json` | `ifc-staging.pages.dev` in help text | Text; update for production |
| `.github/workflows/cloudflare-data-staging.yml:36,102` | Supabase staging host, `api-staging` health check | CI; a production workflow needs its own |

The front-end `src/` has no hard-coded `-staging` or `-dev` API host; it uses `VITE_DATA_URL`, `VITE_MEDIA_URL` and `VITE_FUNCTIONS_URL`.

## Open items for the coordinator
1. Done: live values coordinator-reported (see "Live values"). Remaining: a full check that nothing in the app calls the functions Worker with `VITE_BACKEND=cloudflare`, before deciding not to build `ifc-functions-prod` and `ifc-scheduler-prod`.
2. Confirm that every pre-R2 media file is in R2 (Q1 and Q11).
3. D4 corrected (see "D4 correction"): not copying `sessions` signs members in once; production still gets a new `AUTH_SECRET`.
4. Phase 0 step 4: a write-pause is needed, and it must also stop the crons (Q2, Q7).
5. Clear or mark-as-sent the email, newsletter and push outboxes in rehearsal copies; decide which side sends the queue at cutover (Q6).
6. Duet independently checks section C. H1 is fixed through a reviewed PR before G0a, or accepted in writing.

## Phase 0 step 7: backups on (coordinator-reported, 2026-12-11)
- **Done.** The owner set the secrets, and `nightly-d1-backup` ran on `main`.
- Run `48850824413`, attempt 2, succeeded:
  - export of 204 tables and 1,593 row statements, 108K gzipped
  - uploaded to `ifc-db-backups/d1-staging/ifc-community-staging-2026-12-11T1849Z/` (`ifc-community-staging.sql.gz`, 109,136 bytes, plus `SHA256SUMS`)
  - the re-downloaded copy passed its checksum
- The coordinator confirmed both objects through the R2 API.
- Attempt 1 failed at the upload with `SignatureDoesNotMatch`: a wrong R2 secret had been pasted. The owner re-entered it.
- This engineer session did not see the run itself.
