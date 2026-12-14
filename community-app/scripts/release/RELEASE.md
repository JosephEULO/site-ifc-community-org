# Staging and production releases on Cloudflare Workers Builds

Since 2026-12-13, production releases run on Cloudflare Workers Builds, not GitHub Actions. The reason is that the
account's free GitHub Actions minutes ran out, and Workers Builds has its own free build minutes.

- Every release is started by hand through the Cloudflare API, for one chosen commit on `main`.
- Pushes to `main` never build or deploy production.
- No build applies a D1 migration. Migrations are applied by hand, before the release.

`.github/workflows/deploy-production.yml` stays as the fallback, for when Cloudflare builds are unavailable.

**Since 2026-12-14 every release goes to staging first.** Release a sha to staging, smoke-test it there, then release
the same sha to production. Staging is built by the same script with its own `*-staging` steps; see
"Staging" at the end of this file.

## What runs where

| Build | Build command (tests; a failure stops here) | Deploy command (only after the build command passed) |
| --- | --- | --- |
| Workers Build of **ifc-data-prod** | `bash scripts/release/cf-build.sh data-check` | `bash scripts/release/cf-build.sh data-deploy` |
| Workers Build of **ifc-media-prod** | `bash scripts/release/cf-build.sh app-check` | `bash scripts/release/cf-build.sh app-deploy` |

**`data-check`:**
- checks that the commit is on `main`;
- refuses while the production database id is the placeholder;
- runs `npm ci` and the data Worker tests.

**`data-deploy`:**
- runs `wrangler deploy --env production` for `ifc-data-prod`;
- makes `AUTH_SECRET` if it is missing.

**`app-check`:**
- checks that the commit is on `main`;
- runs `pnpm install --frozen-lockfile`, `pnpm typecheck` and `pnpm test`;
- builds the app with the production `VITE_*` settings;
- refuses a bundle that names a Supabase host.

**`app-deploy`:**
- runs `wrangler deploy --env production` for `ifc-media-prod`;
- makes `MEDIA_SIGNING_KEY` if it is missing;
- runs `wrangler pages deploy dist --project-name ifc-community-prod --branch main --commit-hash <sha>`.

The Pages project `ifc-community-prod` has **no build of its own**. It was created as a Direct Upload project, and
Cloudflare does not allow a Direct Upload project to be connected to Git later. So the `ifc-media-prod` build uploads
the app to it, as the GitHub workflow did.

These steps are the same as `deploy-production.yml`. The health check is in the runbook below.

## Build settings

The settings are the same for both Workers, except the commands in the table above.

| Setting | Value |
| --- | --- |
| Git repository | `JosephEULO/site-ifc-community-org` |
| Production branch (`git_repository.branch`) | `release/production`, a branch that does not exist and that nobody pushes to. Pushes to `main` and other branches then start no production build. |
| Preview builds (`previews_enabled`) | off |
| Root directory | `community-app` |
| Build command, deploy command | see the table above |
| Build caching | on |
| Build variables (names; values are not secret) | `NODE_VERSION` = `22`, `PNPM_VERSION` = `10.28.0`, `SKIP_DEPENDENCY_INSTALL` = `1` (the script installs exactly what it needs) |
| API token (build token) | the production deploy token below, registered as a build token |
| Output directory | none (Workers Builds has no output directory; `app-check` builds `community-app/dist`, and `app-deploy` uploads it) |

**Build token.** The token Workers Builds makes by default cannot deploy Pages, so use a user API token with these
permissions, the same as the GitHub production token:
- Account: Workers Scripts Edit, Cloudflare Pages Edit, Cloudflare Images Edit, Account Settings Read.
- Zone `theindiefilmcollective.org`: Workers Routes Edit, DNS Edit.
- User: User Details Read, Memberships Read.

No D1 or R2 permission is needed.

Register it with `POST /accounts/{account_id}/builds/tokens`, then set `build_token_uuid` on both Workers.

**Your own API token,** the one that calls the API in the runbook, needs:
- Workers CI Write (Workers Builds Configuration Edit);
- Workers Scripts Read;
- Cloudflare Pages Read.

**Needs the owner:**
1. Install the Cloudflare Workers and Pages GitHub app on `JosephEULO/site-ifc-community-org`, with access to this
   repository only. This is in GitHub; Cloudflare's API cannot do it.
2. Create the user API token above (Cloudflare → My Profile → API Tokens), unless your token may create tokens. Builds
   accept only user tokens today.

Everything else can be done through the API:
- `PUT /builds/repos/connections`, then `POST /builds/workers` (or `PATCH /builds/workers/{worker_tag}`) with
  `production_settings` and `previews_enabled: false`;
- `PATCH /builds/triggers/{trigger_uuid}/environment_variables` for the build variables.

## Limits (Cloudflare docs, read 2026-12-13)

| | Workers Builds, Free plan |
| --- | --- |
| Build minutes | 3,000 per month |
| Concurrent builds | 1 per account |
| Build timeout | 20 minutes per build |
| Machine | 2 vCPU, 8 GB memory, 20 GB disk |

Pages Free allows 500 builds a month with a 20-minute timeout, but no Pages build is used here.

A release is two builds, each under its own 20-minute limit. These times were measured on 2026-12-13 with the work
pinned to 2 cores, to stand in for the 2-vCPU build machine:

| Build | Step | Time |
| --- | --- | --- |
| `ifc-media-prod` | types | 11 s |
| `ifc-media-prod` | app tests (277 files) | 759 s |
| `ifc-media-prod` | production build | 14 s |
| `ifc-media-prod` | install (not measured cold) | about 1 min |
| `ifc-media-prod` | deploys | about 1 min |
| `ifc-media-prod` | **total** | **about 15 min** |
| `ifc-data-prod` | data Worker tests, one file at a time | 947 s |
| `ifc-data-prod` | data Worker tests, two at a time (what the script runs) | 750 s, measured while another test run shared the cores |
| `ifc-data-prod` | `npm ci` and deploy | about 1 min |
| `ifc-data-prod` | **total** | **about 14 min** |

- Build minutes per release: about 30. Against 3,000 a month, that leaves room for about 100 releases.
- Margin: about 5 minutes on each build. A slower build machine than the one measured would eat into that.
- If a build ever times out, see "If a build times out" below.

## Runbook: release commit `<SHA>`

Variables used below:
- `ACCT`: the account id.
- `CF`: `https://api.cloudflare.com/client/v4/accounts/$ACCT`.
- `H`: `-H "Authorization: Bearer $TOKEN"`.

1. **Pick the commit.** Use a full 40-character sha on `main` whose PR checks passed. Apply any new D1 migrations by
   hand first, as before.
2. **Find the Worker tags** (once). Builds take the Worker's tag, not its name:
   `curl -s $H "$CF/workers/scripts" | jq -r '.result[] | select(.id=="ifc-data-prod" or .id=="ifc-media-prod") | "\(.id) \(.tag)"'`
3. **Data Worker first:**
   `curl -s $H -H 'Content-Type: application/json' -X POST "$CF/builds/workers/$DATA_TAG/builds" -d "{\"commit_hash\":\"$SHA\"}" | jq '.result.build_uuid'`
4. **Wait for it.** Poll until `status` is `stopped`, then check that `build_outcome` is `success`:
   `curl -s $H "$CF/builds/builds/$BUILD_UUID" | jq '.result | {status, build_outcome}'`
   The log is at `curl -s $H "$CF/builds/builds/$BUILD_UUID/logs"`. Only one build runs at a time per account, so
   start the next build after this one stops.
5. **Then the media Worker and the app:** do step 3 again with `$MEDIA_TAG`, and wait for it as in step 4.
6. **Verify:**
   - `curl -s https://api.theindiefilmcollective.org/health` answers `{"ok":true...}`.
   - The newest Pages deployment is your commit:
     `curl -s $H "$CF/pages/projects/ifc-community-prod/deployments?per_page=1" | jq '.result[0].deployment_trigger.metadata.commit_hash'`
   - The site loads and signs in.

   `smoke-production.yml` (about 1 minute of Actions) can also be dispatched.

**If step 3 is refused for a commit that is not on the production branch:** the API documents `commit_hash`, but this
has not been tried on this account. If it fails, start the build by branch instead:
1. Point `release/production` at the sha with the GitHub API:
   - the first time: `gh api repos/JosephEULO/site-ifc-community-org/git/refs -f ref=refs/heads/release/production -f sha=$SHA`;
   - later releases: `gh api -X PATCH repos/JosephEULO/site-ifc-community-org/git/refs/heads/release/production -f sha=$SHA -F force=true`.
2. Start the build with `-d '{"branch":"release/production"}'`.

Moving that branch is itself a push to the production branch, so it starts the two builds by itself. Only the person
releasing moves it, so releases stay deliberate.

**Roll back:**
- Pages: `POST $CF/pages/projects/ifc-community-prod/deployments/{deployment_id}/rollback`.
- Workers: `npx wrangler rollback --env production` in `cloudflare/data` or `cloudflare/media`. You can also release
  the previous sha again.

## If a build times out

The `ifc-media-prod` build is the long one: app install, types, the full app test suite, and the build.
- **First,** retry it with build caching on. The cached dependencies save most of the install time.
- **If it still runs past 20 minutes,** split the app tests across the two builds:
  - the data build also runs the Worker test projects: `pnpm install` and
    `pnpm vitest run --project cloudflare --project edge-functions --project superadmin`;
  - the media build runs only `--project app`.

  This is a small change to `cf-build.sh`, and it is not made yet.
- **Last resort,** while Actions minutes remain: dispatch `deploy-production.yml` with `run_tests` on.

## Staging

Staging is a full copy of the stack that never touches production and can never send anything to anyone. It runs
the same `cf-build.sh` steps as production, with `-staging` added, so a sha that passed staging is released to
production unchanged.

### The release flow: one sha, staging first

1. **Pick the sha** on `main` whose PR checks passed (as in step 1 of the production runbook). Apply any new D1
   migration to `ifc-community-staging-demo` by hand first:
   `npx wrangler d1 migrations apply ifc-community-staging-demo --remote --env staging` (in `cloudflare/data`).
2. **Release it to staging:** the production runbook's steps 2 to 5, with the staging Workers
   (`ifc-data-staging`, then `ifc-media-staging`) and the same `$SHA`.
3. **Smoke-test staging** (below). Stop here if anything fails; production is untouched.
4. **Apply the same migration to production** by hand, as before.
5. **Release the same `$SHA` to production:** the production runbook, unchanged.

### What staging uses, and what it never uses

| | Staging | Production |
| --- | --- | --- |
| Data Worker | `ifc-data-staging` (`--env staging`) at `api-staging.theindiefilmcollective.org` | `ifc-data-prod` |
| Media Worker | `ifc-media-staging` (top level of `cloudflare/media/wrangler.jsonc`) at `media-staging.theindiefilmcollective.org` | `ifc-media-prod` |
| D1 | `ifc-community-staging-demo`: **demo rows only** (new, see "Staging data") | `ifc-community-prod` |
| R2 | `ifc-media-staging` | `ifc-media-prod` |
| Pages | `ifc-staging` at `staging.theindiefilmcollective.org` | `ifc-community-prod` |
| Secrets | its own `AUTH_SECRET` and `MEDIA_SIGNING_KEY`, made once by the first staging release | its own |
| Front-site DB (`FRONT_DB`) | **not bound** | `ifc-front-site` |
| Email binding, crons | **none** | yes |
| `OUTBOUND` | `off`: email, push, AI and payment keys are stripped before any handler runs | not set |
| Sign-in codes | for `@staging.test` addresses only, written to the Worker log | sent by email |

`scripts/release/check-staging.mjs` runs first in every staging step and refuses the release if the staging config
names any production Worker, database, bucket, Pages project or host, binds more than its own D1 and bucket, turns
`OUTBOUND` on, adds an email binding or a cron, or allows an origin other than the staging site. It also refuses while
the staging D1 id is still the placeholder. The production steps never run it and are unchanged.

These `-staging` steps are the only way to release staging. `cloudflare-media.yml`, which deployed the staging
media Worker from GitHub Actions without this check, was retired on 2026-12-14. The test
`cloudflare/data/test/staging-config.test.mjs` checks the same rules, and that a real staging Worker sends nothing.

**`ifc-community-staging` is not staging's database any more.** It holds the real pre-cutover member data, is frozen
for the rollback window, is backed up nightly and is the source of `restore-d1-production.yml`. Nothing in this repo
binds it or writes to it now: `cloudflare-data-staging.yml` (which loaded Supabase member rows into it) is retired,
and `tools/move-data/move.mjs load-remote` loads only into `ifc-community-dev`. The nightly backup still exports it by
name, unchanged.

### Staging data: demo only

Staging never gets a copy of production, scrubbed or not. Scrubbing is easy to get wrong (free-text bios, messages,
file names and uploads all carry personal data), and staging does not need real data to test a release. It gets:

1. **The reference rows** every database has (roles, departments, the Lounge and the Lab, tiers, resource
   categories), from `tools/seed-reference`.
2. **Three made-up testers** from `cloudflare/data/staging/staging-testers.sql`: `admin@staging.test` (Super Admin),
   `member@staging.test` and `talent@staging.test`. `.test` is a reserved domain that can never receive mail.
3. **Whatever the testers make** while smoke-testing: posts, uploads, Spaces. That is the demo content.

**One-time setup (the owner, on Cloudflare):**

```bash
cd community-app/cloudflare/data
npx wrangler d1 create ifc-community-staging-demo
# Paste the new database_id into env.staging.d1_databases in wrangler.jsonc (replacing the 0000... placeholder)
# and merge that change; the staging release refuses while the placeholder is there.
npx wrangler d1 migrations apply ifc-community-staging-demo --remote --env staging
node tools/seed-reference/seed.mjs load --database ifc-community-staging-demo --confirm ifc-community-staging-demo
npx wrangler d1 execute ifc-community-staging-demo --remote --env staging --file staging/staging-testers.sql
```

To start over, delete and recreate the database and run the setup again. Nothing in it is worth keeping.

**Signing in on staging:** enter a tester's address on `staging.theindiefilmcollective.org`, then read the code from
the Worker log: `npx wrangler tail ifc-data-staging --format pretty` (in `cloudflare/data`). Any other address gets
`email_not_set_up` and nothing is sent. The staging build switches Google and Facebook off, so their buttons say "coming soon".

### One-time Cloudflare setup (the owner)

Nothing below is done by this PR; it changes no Cloudflare setting.

1. **Create the demo D1** and load it (above).
2. **Clean the staging Workers' secrets.** List them with `npx wrangler secret list --env staging` (data) and
   `npx wrangler secret list` (media). Delete every sending or provider key left from before the cutover (Brevo,
   Resend, push, AI, payment keys): `npx wrangler secret delete <NAME> --env staging`. The guard strips them anyway, but
   staging should not hold them. Keep `AUTH_SECRET` and `MEDIA_SIGNING_KEY` only if they are not the production values;
   if in doubt, delete them and the first staging release makes new ones.
3. **Lift the pause.** The staging data Worker was paused at cutover. The first staging release deploys it again, with
   no crons and `MAINTENANCE_MODE` off.
4. **Custom domains.** `api-staging.theindiefilmcollective.org` is already the data Worker's route.
   `media-staging.theindiefilmcollective.org` is new on the media Worker (a custom domain, made on its first staging
   release, which needs the build token's DNS Edit). `staging.theindiefilmcollective.org` goes on the Pages project
   (step 5).
5. **Repoint the Pages project `ifc-staging`.** It is Git-connected to the old repository
   (`Maple-Indie-Film-Lab-Indie-Film-Collective-`, production branch `feature/rough-cuts-insight`). A Git-connected
   project cannot be turned into a Direct Upload project, but it still accepts `wrangler pages deploy`. So:
   1. Pages → `ifc-staging` → Settings → Builds & deployments: turn **off** automatic production deployments, and set
      preview deployments to **None**. The old repository then deploys nothing.
   2. Set the **production branch to `main`**, so `wrangler pages deploy --branch main` (what `app-deploy-staging`
      runs) is a production deployment of the project and is served on its custom domain.
   3. Custom domains → add `staging.theindiefilmcollective.org`.
   4. Optional, later: disconnect the old repository. If Cloudflare then insists on a new project, create a Direct
      Upload project with the same name after deleting the old one.
   From then on the site is deployed only by the `ifc-media-staging` build.
6. **Workers Builds for the two staging Workers**, the same as production's build settings except:

   | Setting | `ifc-data-staging` | `ifc-media-staging` |
   | --- | --- | --- |
   | Build command | `bash scripts/release/cf-build.sh data-check-staging` | `bash scripts/release/cf-build.sh app-check-staging` |
   | Deploy command | `bash scripts/release/cf-build.sh data-deploy-staging` | `bash scripts/release/cf-build.sh app-deploy-staging` |
   | Production branch | `release/staging` (does not exist; nobody pushes to it) | `release/staging` |
   | Preview builds | off | off |

   **Build token:** the same permissions as production's build token. A token limited to the staging Workers and the
   `ifc-staging` Pages project is better if your plan allows per-resource limits; Workers and Pages permissions are
   account-wide otherwise, which is why `check-staging.mjs` refuses any production name in the staging config.
7. **Build minutes.** A staging release costs the same as a production one, about 30 minutes, so a release through
   both is about 60. That leaves room for about 50 full releases a month on the free 3,000 minutes.

### Smoke test for staging

`smoke-production.sh` checks production's own bundle and origins, so it does not fit staging as it is. After a
staging release, check by hand (about two minutes):

```bash
curl -s https://api-staging.theindiefilmcollective.org/health          # {"ok":true...}
curl -s https://api-staging.theindiefilmcollective.org/maintenance     # "read_only":false
curl -s -o /dev/null -w '%{http_code}\n' -X POST https://api-staging.theindiefilmcollective.org/auth/passkeys/add/start  # 401
curl -s -o /dev/null -w '%{http_code}\n' https://media-staging.theindiefilmcollective.org/   # answers (not 5xx)
curl -s $H "$CF/pages/projects/ifc-staging/deployments?per_page=1" | jq '.result[0].deployment_trigger.metadata.commit_hash'  # your sha
```

Then in a browser on `staging.theindiefilmcollective.org`: sign in as `member@staging.test` (code from the log), open
the Lounge, write a post, upload a picture, and sign in as `admin@staging.test` to open the admin area. Nothing should
reach any real inbox, phone or payment account; if a feature needs a sending key it shows that it is not set up.

### Roll back staging

The same as production, with the staging names: `npx wrangler rollback --env staging` (data), `npx wrangler rollback`
(media, top level), and the Pages rollback API on `ifc-staging`. Or release the previous sha again.

### Note on the old rollback path

Before this change, rolling back the cutover meant pointing the app at the staging data Worker again, with its crons
restored. Staging now runs on demo data, so that path is gone. The data rollback through the nightly backups of
`ifc-community-staging` (and `restore-d1-production.yml`) is unchanged.
