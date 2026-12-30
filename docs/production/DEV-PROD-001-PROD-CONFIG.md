# DEV-PROD-001 Phase 0 step 3: production configuration

This PR only adds configuration. Nothing in it deploys anything or touches Cloudflare. The staging config and the existing workflows are unchanged.

| Piece | Where | Production value |
|---|---|---|
| Data Worker | `community-app/cloudflare/data/wrangler.jsonc`, `env.production` | `ifc-data-prod` at `api.theindiefilmcollective.org` (custom domain) |
| D1 | same | `ifc-community-prod`, database_id `ae24c849-6207-4401-9a81-ca80f885cb1e` (created 2026-12-12, empty) |
| FRONT_DB | same | the existing `ifc-front-site` (`f31cbda6-4e2b-4cc1-93e0-1f51c533bc80`), read only |
| R2 (data) | same | `ifc-media-prod` (Rough Cuts cover clean-up only) |
| Presence | same | its own `PresenceRoom` namespace (new Worker name gives a new, empty namespace) |
| Media Worker | `community-app/cloudflare/media/wrangler.jsonc`, `env.production` | `ifc-media-prod` at `media.theindiefilmcollective.org`, R2 `ifc-media-prod`, `MEDIA_AUTH=data`, service `DATA` → `ifc-data-prod`, no `SUPABASE_*` |
| App (Pages) | `.github/workflows/deploy-production.yml` build step | project `ifc-community-prod`, branch `main` |
| Deploy | `.github/workflows/deploy-production.yml` | manual, sha must be on main, environment `production` limited to branch `main`; enabled 2026-12-12 (Phase 1) |
| Release (since 2026-12-13) | Cloudflare Workers Builds of `ifc-data-prod` and `ifc-media-prod` (`community-app/scripts/release/RELEASE.md`) | manual through the Cloudflare API for one sha on main; no D1 migrations; `deploy-production.yml` stays as the fallback (tests only with `run_tests`) |

## Data Worker variables (`env.production.vars`)
- `ALLOWED_ORIGINS`: `community.`, `www.`, the apex, `studio.`, `card.`, `festivals.` and (since Dec 13, production only) `superadmin.`, the separate Super Admin site (all `https://`). No `*.pages.dev`, no localhost (audit M1).
- `APP_ORIGIN`: `https://community.theindiefilmcollective.org`. `PASSKEY_ORIGINS`: the community and `https://superadmin.theindiefilmcollective.org`. `PASSKEY_RP_ID`: `theindiefilmcollective.org` (unchanged, so member passkeys keep working).
- Callbacks: `AUTH_CALLBACK_URL`, `FACEBOOK_CALLBACK_URL` and `APPLE_CALLBACK_URL`, all on `https://api.theindiefilmcollective.org/auth/...`. `PUBLIC_URL` is `https://api.theindiefilmcollective.org`.
- `DAILY_UPKEEP=on` since cutover (M5: tested on the rehearsal, where the one-time run removed 0). `SIGNIN_TEST_PAGE=off`.
- **`MAINTENANCE_MODE=off` (the Phase 1 lock is lifted).** The write-pause was on through Phase 1 and the rehearsal, so the empty production database refused every write until the member data was imported. Cutover (G3) happened on 2026-12-12; production now takes writes. The setting is changed only by a reviewed PR, never in the dashboard.
- **Staging after cutover (D9):** `env.staging` has `MAINTENANCE_MODE=on` and no crons, so it is paused for the rollback window.
- `FRONT_SITE_ORIGIN`: `www.` and the apex. `EMAIL_CODES_PER_DAY=200`. `BREVO_SENDER_EMAIL=support@theindiefilmcollective.org`. `INVITE_WHATSAPP_URL` (INVITE-010, optional, a secret): the WhatsApp group's invite link, only in the invitation email.
- `GOOGLE_CLIENT_ID`, `FACEBOOK_APP_ID`, `BREVO_SENDER_NAME` and the Apple ids are set by the owner in the dashboard. The top-level `keep_vars` keeps them across deploys. Wrangler prints a warning that `GOOGLE_CLIENT_ID` and `FACEBOOK_APP_ID` are not listed in the file; that is intended.

## Secrets (names only)
- **`ifc-data-prod`:**
  - `AUTH_SECRET`: made once by the workflow, never printed. It is a new value, separate from staging's (D4).
  - `BREVO_API_KEY`, `FACEBOOK_APP_SECRET`, `GOOGLE_CLIENT_SECRET`: set by the owner.
  - Set only if staging uses them: `APPLE_PRIVATE_KEY`, `STRIPE_SECRET_KEY`, `ONESIGNAL_API_KEY`, `TMDB_API_KEY`, `TURNSTILE_SECRET_KEY`, `IP_HASH_SALT`, `CLOUDFLARE_AI_TOKEN`.
- **`ifc-media-prod`:** `MEDIA_SIGNING_KEY`, made once by the workflow, never printed.
- **GitHub `production` environment:** `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. Optional: `CF_ACCESS_CLIENT_ID` and `CF_ACCESS_CLIENT_SECRET` (a Cloudflare Access service token, see "Health check and Cloudflare Access").

## Crons: attached at cutover (G3, 2026-12-12)
- Before cutover, `env.production.triggers` was `{ "crons": [] }`, so the production Worker ran no scheduled job.
- Since cutover, `env.production.triggers` is `{ "crons": ["* * * * *", "*/10 * * * *", "0 9 * * *"] }` (staging's former three).
- In the same cutover, staging's crons were removed (`env.staging.triggers` is `{ "crons": [] }`), so the outboxes and `front-site-signups` (both sides read the same `FRONT_DB`) run on one side only. A rollback restores them in a reviewed PR.

## Pages build settings (production)
- **Set:**
  - `VITE_BACKEND=cloudflare`
  - `VITE_DATA_URL=https://api.theindiefilmcollective.org`
  - `VITE_MEDIA_BACKEND=r2`
  - `VITE_MEDIA_URL=https://media.theindiefilmcollective.org`
  - `VITE_OAUTH_PROVIDERS=google,facebook`
  - `VITE_SITE_ENV=live`
- **Deliberately unset:** every `VITE_SUPABASE_*`, `VITE_FUNCTIONS_*`, `VITE_PRESENCE_*` and `VITE_STRIPE_WEBHOOK_BACKEND`.
- These live in the workflow's build step, not in a `.env.production` file. A file like that would also apply to any other `vite build` (for example a staging build).

## No functions or scheduler Worker, no Supabase (evidence)
With the settings above, nothing in the app can reach the functions Worker or Supabase:
1. **Supabase client.** It is the only route to the functions Worker: `routeFunctionCalls` is only wired into the Supabase client's fetch (`src/core/api/supabaseClient.ts:16`). That client throws when `VITE_SUPABASE_URL` or `VITE_SUPABASE_ANON_KEY` is unset (`supabaseClient.ts:14`), so no `functions.invoke` can be sent. A call fails closed instead of reaching Supabase or the functions Worker.
2. **Functions switch.** `functionsConfig` falls back to `supabase` unless `VITE_FUNCTIONS_BACKEND=cloudflare` and `VITE_FUNCTIONS_URL` is an address (`src/core/api/functionsRouter.ts:26-31`). Both are unset.
3. **Presence.** Presence uses the data Worker's `/presence` when `VITE_BACKEND=cloudflare` (`src/core/community/index.ts:17-19`). `presenceConfig` would only point at the functions Worker if `VITE_PRESENCE_URL` or `VITE_FUNCTIONS_URL` were set (`src/core/community/presenceSocket.ts:19-26`).
4. **Stripe webhook.** The address comes from the data service first (`src/core/billing/index.ts:64`). The functions Worker address is only display text, and only if `VITE_FUNCTIONS_URL` is set.
5. **Built bundle** (`pnpm build` with exactly these settings): no Supabase project host. The only `supabase.co` text is the `https://<your-project>.supabase.co/...` placeholder in billing help and a docs link in admin help. The workflow fails the run if a real project host (`https://<20 chars>.supabase.co`) ever appears.
6. **Media Worker.** With `MEDIA_AUTH=data`, the data checker never copies from Supabase Storage (`old` returns `null`, `cloudflare/media/src/checks.ts:95`). Production therefore sets no `SUPABASE_*`. Wrangler warns that the top-level ones are not inherited; that is intended.
7. **Data Worker.** It has no `SUPABASE_*` binding and no Supabase calls (Phase 0 audit, Q1).

So production builds neither `ifc-functions-prod` nor `ifc-scheduler-prod`.

**Known leftovers (text only, not calls):** the bundle still has `ifc-staging.pages.dev` in admin help text and translations, and as the admin onboarding fallback origin (`src/features/admin/OnboardingSection.tsx:14`). `api-staging` appears only in the reserved-handle word list. These are the audit's "update for production" text items, left for a separate change.

## Health check and Cloudflare Access
- Cloudflare Access in front of `api.` and `media.` is **optional**. The Phase 1 lock is the write-pause (`MAINTENANCE_MODE=on`, above), not Access. If Access is put in front anyway, an unauthenticated `/health` gets the Access login (a redirect to `<team>.cloudflareaccess.com`) instead of `{"ok":true}`.
- The workflow's last step handles this:
  - **With** the optional `production` secrets `CF_ACCESS_CLIENT_ID` and `CF_ACCESS_CLIENT_SECRET` (an Access service token allowed by the `api.` application's policy), it sends them as `CF-Access-Client-Id` and `CF-Access-Client-Secret`, and `/health` must answer `{"ok":true}`.
  - **Without** them, an Access redirect or login page gives a warning, not a failure. Any other failure still fails the run.
- Without Access, the check needs no token: `/health` answers during the write-pause.

## Owner setup (before the deploy workflow is enabled)
Do these in order. None of them is done by this PR.
1. **Cloudflare D1.** Done 2026-12-12: `ifc-community-prod` was created (`ae24c849-6207-4401-9a81-ca80f885cb1e`, empty), and its id is in `community-app/cloudflare/data/wrangler.jsonc`. The workflow still refuses to deploy if the id is ever the all-zero placeholder.
2. **Cloudflare R2.** Done 2026-12-12: bucket `ifc-media-prod` was created.
3. **Cloudflare Pages.** Created 2026-12-12: project `ifc-community-prod` (`ifc-community-prod.pages.dev`), direct upload, production branch `main`. Do not attach `community.theindiefilmcollective.org` until cutover (G3); it serves staging today.
4. **Cloudflare API token** for production only:
   - Account: Workers Scripts Edit, Cloudflare Pages Edit, Cloudflare Images Edit.
   - Zone `theindiefilmcollective.org`: Workers Routes Edit and DNS Edit (the custom domains `api.` and `media.` create their own DNS records on first deploy).
   - No D1 or R2 write permission is needed to deploy bindings. The data import uses its own token later.
5. **GitHub environment `production`.** Limit deployment branches to `main` only, and add the secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. Add Required reviewers (the owner) if the GitHub plan allows it; on the current plan, private-repository environments can't have them, so the approval is the manual run itself plus the `INERT` line.
6. **Worker secrets** on `ifc-data-prod`, after its first deploy or with `wrangler secret put --env production`: `BREVO_API_KEY`, `FACEBOOK_APP_SECRET`, `GOOGLE_CLIENT_SECRET`, plus any optional ones staging uses.
7. **Dashboard text vars** on `ifc-data-prod`: `GOOGLE_CLIENT_ID`, `FACEBOOK_APP_ID`, `BREVO_SENDER_NAME`, and the Apple ids if used.
8. **OAuth consoles.** Add these redirect URIs:
   - Google: `https://api.theindiefilmcollective.org/auth/google/callback`
   - Facebook: `https://api.theindiefilmcollective.org/auth/facebook/callback`
   - Apple (if used): `https://api.theindiefilmcollective.org/auth/apple/callback`
9. **Enable the workflow** (G0/G1). Done by the enable-deploy PR: it deleted only the line marked `INERT` (`if: false`) in `.github/workflows/deploy-production.yml`. Then run it from the Actions tab with a full commit sha on main. If the plan allows Required reviewers on the `production` environment, the reviewer approves the run.
