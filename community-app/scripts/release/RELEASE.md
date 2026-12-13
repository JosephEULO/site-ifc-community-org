# Production releases on Cloudflare Workers Builds

Since 2026-12-13, production releases run on Cloudflare Workers Builds, not GitHub Actions. The reason is that the
account's free GitHub Actions minutes ran out, and Workers Builds has its own free build minutes.

- Every release is started by hand through the Cloudflare API, for one chosen commit on `main`.
- Pushes to `main` never build or deploy production.
- No build applies a D1 migration. Migrations are applied by hand, before the release.

`.github/workflows/deploy-production.yml` stays as the fallback, for when Cloudflare builds are unavailable.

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
