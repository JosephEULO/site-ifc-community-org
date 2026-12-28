# Cloudflare modules

Each piece of the app that moves from Supabase to Cloudflare is its own module with its own switch, so it can
move (and move back) on its own. Plan: `/mnt/project-files/ifc-phase2/cloudflare-storage/Plan.md` (project files).

| Module | Switch (Cloudflare Pages settings) | Supabase side | Cloudflare side |
|---|---|---|---|
| Media: images and files | `VITE_MEDIA_BACKEND=supabase\|r2`, `VITE_MEDIA_URL` | Storage + `optimise-image` | `cloudflare/media` Worker + R2 |
| Server functions | `VITE_FUNCTIONS_BACKEND=supabase\|cloudflare`, `VITE_FUNCTIONS_URL`, optional `VITE_FUNCTIONS_ON_CLOUDFLARE` | Edge Functions | `cloudflare/functions` Worker |
| Who's online | `VITE_PRESENCE_BACKEND=supabase\|cloudflare`, optional `VITE_PRESENCE_URL` | Realtime presence channel | `PresenceRoom` Durable Object on the functions Worker |
| Stripe webhook | The endpoint address in Stripe; Admin > Billing shows it from `VITE_STRIPE_WEBHOOK_BACKEND=supabase\|cloudflare` | `stripe-webhook` Edge Function | functions Worker `/stripe-webhook` |
| Daily upkeep | `DAILY_UPKEEP=off\|cloudflare\|supabase` (scheduler Worker setting, off by default) | `daily-upkeep` Edge Function | scheduler cron `0 9 * * *` calls the functions Worker |
| Database, sign-in | `VITE_BACKEND=supabase\|cloudflare`, `VITE_DATA_URL` (moving piece by piece; staging stays on `supabase` until every piece is done) | Postgres, Auth | `cloudflare/data` Worker + D1 (`ifc-community-staging`), sign-in by emailed code, Google or Facebook |

## Media (`cloudflare/media`)

- App side: `src/core/media/provider.ts` (the switch, picture addresses, private links) and `src/core/media/r2Upload.ts`.
- Worker: uploads (sign-in and `can_upload_media` checked with the member's own token), WebP sizes with
  Cloudflare Images, public pictures, signed private links (`can_read_media`). Shares the image rules with the
  Edge Function (`supabase/functions/_shared/media.ts`).
- Files uploaded before the switch are copied from Supabase the first time they're asked for, with the asker's
  own sign-in, so nothing has to be moved by hand.
- Buckets: `ifc-media-staging`, `ifc-media-dev` (one per database). Deploys: `scripts/release/cf-build.sh` on Workers Builds (`app-deploy-staging`, `app-deploy`); see `scripts/release/RELEASE.md`.
- Tests: `pnpm exec vitest run --project cloudflare`; the database check is `supabase/tests/r2Media.test.ts`.

To switch staging to R2: deploy the Worker, run the `can_read_media` migration on ifc-staging, then set
`VITE_MEDIA_BACKEND=r2` and `VITE_MEDIA_URL=https://ifc-media-staging.<account>.workers.dev` in the ifc-staging
Pages project and redeploy. To switch back, set `VITE_MEDIA_BACKEND=supabase`.

## Server functions (`cloudflare/functions`)

- One Worker holds all the Edge Functions except `optimise-image`. It's made from `supabase/functions` by
  `scripts/generate.mjs` (Deno imports become package imports, `Deno.serve` becomes a registration), so there is
  only ever one copy of each function. Same code, same database, same keys: only where it runs changes.
- App side: `src/core/api/functionsRouter.ts`. It changes the address of `supabase.functions.invoke` calls, so no
  call site changes. `VITE_FUNCTIONS_ON_CLOUDFLARE=guide-chat,tmdb-credits` moves just those.
- Not moved by the switch: `stripe-webhook` and daily upkeep. Each has its own switch (below).
- Needs the Supabase service role key as a Worker secret, copied from the GitHub secrets
  `SUPABASE_SERVICE_ROLE_KEY_STAGING` / `_DEV` by `.github/workflows/cloudflare-functions.yml`.
- On the free Workers plan each request gets 10 ms of CPU. The functions mostly wait on the network (database, Claude,
  Stripe), which doesn't count, but if one hits the limit it moves back with the list switch.

## Who's online (`cloudflare/functions/src/presence.ts`)

- One Durable Object ("online") on the functions Worker holds every open page's WebSocket with the hibernation API,
  so it sleeps (and costs nothing) between joins, leaves and switch flips. Pings are answered without waking it.
- The page offers its Supabase sign-in as the second WebSocket subprotocol (`ifc-presence, <token>`); the Worker
  checks it with Supabase Auth and tells the Object who it is. Visitors see the list but are never on it, and members
  are listed only while "Show when I'm online" is on, as with the Supabase channel. Only the app's own addresses
  (`APP_ORIGIN`) may connect.
- App side: `src/core/community/presenceSocket.ts`. If the Object can't be reached (not deployed, the free plan's daily
  limit, a network that blocks WebSockets) the page falls back to the Supabase channel by itself.
- Free plan: SQLite-backed Durable Objects only (this stores nothing), 100,000 requests and 13,000 GB-s a day; past
  them, calls fail rather than bill, and pages fall back to Supabase.
- To switch: set `VITE_PRESENCE_BACKEND=cloudflare` in the Pages project (it uses `VITE_FUNCTIONS_URL`) and redeploy.
  To switch back, set it to `supabase` (or remove it) and redeploy.

## Stripe webhook

- The same `stripe-webhook` code runs on the functions Worker at `/stripe-webhook`. Both copies read the signing
  secret saved in Admin > Billing, and editing an endpoint's address in Stripe keeps its signing secret, so moving is
  one edit in Stripe (Developers > Webhooks > the endpoint > Update details). Each event is applied once, even if both
  copies ever receive it.
- `VITE_STRIPE_WEBHOOK_BACKEND=cloudflare` makes Admin > Billing show the Worker address (and the Supabase one to
  switch back to). Signature checks use Web Crypto, well inside the free 10 ms of CPU.

## Daily upkeep

- The scheduler Worker's third cron (`0 9 * * *`, 4 or 5 a.m. in New York) runs `daily-upkeep`: old trash under the
  retention rules, tiers whose trial or grace ended, the health alert, and on Mondays the weekly summaries.
- `DAILY_UPKEEP` in `cloudflare/scheduler/wrangler.jsonc` picks where it runs: `off` (the default, Joey 2026-11-18:
  its first run permanently removes old trash, notifications and records), `cloudflare` (the functions Worker,
  through the service binding) or `supabase` (the Edge Function). Change it in the Worker's settings in
  Cloudflare for a one-minute switch (the next deploy puts back the value in the file, so change it there too). The
  dev copy has no crons.

### Supabase key types (note for early 2027)

The functions Worker uses the legacy `service_role` key (a JWT) for now, the same key the Edge Functions get. Supabase
retires legacy keys in early 2027. Moving to a new `sb_secret_...` key should be only a GitHub secret change, because
the functions reach Supabase through supabase-js, which sends the key in the `apikey` header, and daily-upkeep only
compares its `Authorization` header with the key. Two things to check on the day: supabase-js calls made with the
secret key succeed (Supabase refuses an `sb_` key sent alone as a bearer token), and nothing sends the secret key from
a browser (Supabase refuses those). The public anon keys in the wrangler files move to `sb_publishable_...` the same way.
