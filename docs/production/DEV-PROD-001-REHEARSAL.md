# DEV-PROD-001 Phase 2: the rehearsal deployment

What this repo provides so the rehearsal copy can be deployed and walked through safely (plan section 4, Phase 2
step 3). The rehearsal runs against **real member data** copied from staging, so two rules hold throughout:

- **Nothing leaves.** The rehearsal sends no email, push, AI call or payment, to anyone.
- **Nothing from the copy is written down.** No member data goes into logs, tests, PRs or this document. Report counts only.

Paths are relative to `community-app/` unless they start with `.github/` or `docs/`.

## What is in the repo

| Piece | Where | What it guarantees |
|---|---|---|
| Data Worker env `rehearsal` | `cloudflare/data/wrangler.jsonc` | Worker `ifc-data-rehearsal`, workers.dev only. Binds D1 `ifc-community-rehearsal` and R2 `ifc-media-rehearsal`. No crons, no `FRONT_DB`, no `send_email` binding, no service bindings. `MAINTENANCE_MODE` and `DAILY_UPKEEP` are `off`. `ALLOWED_ORIGINS` is the rehearsal site only. It has its own `PASSKEY_RP_ID`. |
| Outbound guard | `cloudflare/data/src/outbound.js`, wired in `src/index.js` | With `OUTBOUND = "off"` (rehearsal only), every request and every scheduled run sees an environment without any email, push, AI or Stripe credential, **even if someone adds keys in the dashboard**. |
| Synthetic sign-in codes | `src/auth/accounts.js` (`REHEARSAL_SIGNIN_CODE_DOMAIN`) | Only with the guard on: a code for an `@rehearsal.test` address is written to the Worker log. Every other address gets no code (`email_not_set_up`). |
| Media Worker env `rehearsal` | `cloudflare/media/wrangler.jsonc` | Worker `ifc-media-rehearsal`, workers.dev only. Binds R2 `ifc-media-rehearsal`, asks `ifc-data-rehearsal` about sign-ins, and accepts the rehearsal site only. |
| Upkeep dry run | `GET /upkeep/preview` (`src/modules/operations.js`) | Counts per table what the daily upkeep would delete. Changes nothing. |
| SQL for the copy | `cloudflare/data/rehearsal/neutralize-outboxes.sql`, `synthetic-testers.sql` | Clears every outbound queue and the copied sign-in material; adds three synthetic testers. |
| Deploy workflow | `.github/workflows/deploy-rehearsal.yml` | Manual, a full sha on main. Runs the tests, builds against the rehearsal hosts, and deploys only `--env rehearsal` and Pages `ifc-community-rehearsal`. **No migration, import or SQL step.** |
| Tests | `cloudflare/data/test/rehearsal-config.test.mjs`, `upkeep-preview.test.mjs` | Lock in all of the above: no staging or production binding, no send under the guard with every key present, the workflow's targets, and both SQL files. |

Hosts:
- Site: `https://ifc-community-rehearsal.pages.dev`
- Data: `https://ifc-data-rehearsal.josepheulo72.workers.dev`
- Media: `https://ifc-media-rehearsal.josepheulo72.workers.dev`

## Order of work (coordinator)

1. Create D1 `ifc-community-rehearsal` and R2 `ifc-media-rehearsal`. Load the staging backup and apply `0034`/`0035`. Copy the media objects.
2. **Before any Worker touches the copy**, run `neutralize-outboxes.sql`, then `synthetic-testers.sql`:
   `npx wrangler d1 execute ifc-community-rehearsal --remote --file cloudflare/data/rehearsal/neutralize-outboxes.sql`
3. The rehearsal `database_id` (`d414d711-8da3-4f2a-ba45-75f2c6a223d8`) is already in `env.rehearsal` in `cloudflare/data/wrangler.jsonc`. The workflow refuses the all-zero placeholder.
4. Create the Pages project `ifc-community-rehearsal` (direct upload, production branch `main`), and confirm the workers.dev subdomain is `josepheulo72`.
5. The owner makes the token and the GitHub environment (steps below).
6. Run **deploy-rehearsal** from the Actions tab with the full sha. Leave `oauth_providers` empty unless the OAuth setup below is done.

## Owner: the rehearsal token and GitHub environment

**A. Make the Cloudflare token** (dash.cloudflare.com):
1. Click your profile icon (top right), then **My Profile**.
2. Click **API Tokens** on the left, then **Create Token**.
3. Scroll to **Custom token** and click **Get started**.
4. **Token name:** `ifc-rehearsal-deploy`.
5. Under **Permissions**, set the first row to **Account**, **Workers Scripts**, **Edit**.
6. Click **+ Add more**. Set the row to **Account**, **Cloudflare Pages**, **Edit**.
7. Click **+ Add more**. Set the row to **Account**, **Cloudflare Images**, **Edit**.
8. Add nothing else: no **Zone** rows, no **D1**, no **R2**.
9. Under **Account Resources**, choose **Include** and your account.
10. Leave **Client IP Address Filtering** empty. Optionally, set **TTL** to end after the rehearsal.
11. Click **Continue to summary**, check that it lists exactly the three permissions, then click **Create Token**.
12. Copy the token now; it is shown only once. Keep the page open for step B.
13. Copy your **Account ID** too. It is on the right of any domain's **Overview** page, or in the Workers & Pages overview.

**B. Make the GitHub environment** (github.com, the repository):
1. Open **Settings**, then **Environments** on the left, then **New environment**.
2. Name it `rehearsal` and click **Configure environment**.
3. Under **Deployment branches and tags**, choose **Selected branches and tags**, click **Add deployment branch or tag rule**, type `main`, and click **Add rule**.
4. Under **Environment secrets**, click **Add environment secret**. Name `CLOUDFLARE_API_TOKEN`, value the token from A12, then **Add secret**.
5. Click **Add environment secret** again. Name `CLOUDFLARE_ACCOUNT_ID`, value the id from A13, then **Add secret**.
6. Do not reuse the `production` token. When the rehearsal is over, delete the token (Cloudflare → API Tokens → … → **Delete**) and this environment.

Cloudflare tokens cannot be limited to named Workers: this token could edit any Worker in the account. The limit is the workflow, which only ever deploys `--env rehearsal` and Pages `ifc-community-rehearsal` (checked by `test/rehearsal-config.test.mjs`).

The repository's existing `CLOUDFLARE_API_TOKEN` ("Edit Cloudflare Workers" template plus Images Edit, per `cloudflare-media.yml`) would deploy the Workers. But that template has no Pages permission, so it can't run the Pages step. The `production` environment's token is production-only and is not reused.

## Sign-in testing without emailing real members

**Recommended: synthetic testers plus codes in the Worker log.** Passkeys work on top of that. OAuth is optional.

| Method | How | Real members emailed? |
|---|---|---|
| **Email code** | Sign in as `admin@rehearsal.test` (Super Admin), `member@rehearsal.test` or `talent@rehearsal.test` (from `synthetic-testers.sql`). The code appears in `npx wrangler tail ifc-data-rehearsal --format pretty --search rehearsal-sign-in-code`. Any other address, a real member's included, gets no code and a "not set up" refusal. | Never: the guard removes every sender. |
| **Passkey** | Signed in as a tester, add a passkey in Settings, sign out, then sign in with it. The rehearsal has its own `PASSKEY_RP_ID` (`ifc-community-rehearsal.pages.dev`), so a rehearsal passkey can never sign in on the real site, and a member's real passkey does nothing here. | No. |
| **Google** (optional) | The owner adds the redirect URI `https://ifc-data-rehearsal.josepheulo72.workers.dev/auth/google/callback` to the Google OAuth client. Then set `GOOGLE_CLIENT_ID` (text) and `GOOGLE_CLIENT_SECRET` (secret) on `ifc-data-rehearsal`, and deploy with `oauth_providers=google`. Test with the tester's own Google account, which is not a member's. | No. |
| **Facebook** (optional) | The owner adds the Valid OAuth Redirect URI `https://ifc-data-rehearsal.josepheulo72.workers.dev/auth/facebook/callback` in the Facebook app (Facebook Login settings). Then set `FACEBOOK_APP_ID` and `FACEBOOK_APP_SECRET` on the Worker, and deploy with `oauth_providers=google,facebook`. | No. Facebook's email fallback sends its code through the same guarded sender, so only `@rehearsal.test` codes appear, in the log. |
| **Apple** (not recommended) | Sign in with Apple needs the domain and return URL (`https://ifc-data-rehearsal.josepheulo72.workers.dev/auth/apple/callback`) registered on the Apple Services ID, plus the `APPLE_*` ids and key on the Worker. Whether Apple accepts a workers.dev domain is not verified. Keep the `signin_apple` switch off in the copy and test Apple on production at cutover. | — |

Do **not** sign in as a real member. Two consequences of the copy are intended:
- staging sessions are cleared by `neutralize-outboxes.sql`;
- real members' passkeys can't work here, because of the different RP ID.

## The M5 one-time upkeep run

1. Sign in as `admin@rehearsal.test`, on the site or by API:
   - `POST https://ifc-data-rehearsal.josepheulo72.workers.dev/auth/email/start` with body `{"email":"admin@rehearsal.test"}`;
   - read the code from `wrangler tail`;
   - `POST /auth/email/verify` with body `{"email":"admin@rehearsal.test","code":"<code>"}`, which answers with `token`.
2. **Dry run (changes nothing):** `GET /upkeep/preview` with `Authorization: Bearer <token>`. It answers:
   - `wouldRemove`: counts per rule (`trash`, `notificationsRead`, `notificationsOld`, `emails`, `supportChats`, `bugReports`, `errorReports`, `stripeEvents`, `trashStubs`, `upkeepRuns`, and `auditLines` when audit retention is set);
   - `trashDueByKind`;
   - `rules`: each table and its cutoff;
   - `retention`: the settings used.

   Counts only, no names.
3. **The run itself:** `POST /upkeep/run` with the same token and body `{}`. This is exactly what the daily job runs for retention (`runUpkeep`). It answers with what it removed per rule, and records the run in `retention_runs` and the audit log ("Ran the data upkeep by hand"). Admin → Operations → Daily upkeep → "Run it now" calls the same route.

   `POST /senders/daily/run` runs the **whole** daily job instead. Besides the retention clean-up, it refreshes tiers, queues the health alert and, on Mondays, the weekly digest. Those emails are queued but never sent here. For the owner's question, `POST /upkeep/run` is the one to show.

## Tables that hold queued outbound messages

Run `neutralize-outboxes.sql` on the copy before any Worker touches it. It marks rows instead of deleting them, so counts still match staging.

| Table | What waits there | Set to |
|---|---|---|
| `email_outbox` | Transactional and notice emails (invites, Lab decisions, digests, health alerts) | `cancelled` (anything not `sent`, `cancelled` or `failed`) |
| `push_outbox` | Phone and browser pushes (OneSignal) | `skipped` |
| `newsletter_deliveries` | One row per newsletter recipient | `skipped` |
| `newsletter_issues` | An issue still `sending` | `cancelled` |
| `guide_jobs` | AI guide jobs (`queued`, `working`); they send member content to an AI provider | `skipped` |
| `sessions`, `auth_handoffs`, `email_codes` | Copied staging sign-in material | deleted |

Not outbound, left as they are:
- `email_send_counts` (the gauge's counters);
- `digest_runs` and `connection_sends` (history);
- `jobs` (job listings);
- `facebook_pending` (expires in minutes).
