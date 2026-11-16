# Cloudflare modules

Each piece of the app that moves from Supabase to Cloudflare is its own module with its own switch, so it can
move (and move back) on its own. Plan: `/mnt/project-files/ifc-phase2/cloudflare-storage/Plan.md` (project files).

| Module | Switch (Cloudflare Pages settings) | Supabase side | Cloudflare side |
|---|---|---|---|
| Media: images and files | `VITE_MEDIA_BACKEND=supabase\|r2`, `VITE_MEDIA_URL` | Storage + `optimise-image` | `cloudflare/media` Worker + R2 |
| Server functions | `VITE_FUNCTIONS_BACKEND=supabase\|cloudflare`, `VITE_FUNCTIONS_URL`, optional `VITE_FUNCTIONS_ON_CLOUDFLARE` | Edge Functions | `cloudflare/functions` Worker |
| Live presence | (later) | Realtime | Durable Object |
| Database, sign-in | (later) | Postgres, Auth | to be decided |

## Media (`cloudflare/media`)

- App side: `src/core/media/provider.ts` (the switch, picture addresses, private links) and `src/core/media/r2Upload.ts`.
- Worker: uploads (sign-in and `can_upload_media` checked with the member's own token), WebP sizes with
  Cloudflare Images, public pictures, signed private links (`can_read_media`). Shares the image rules with the
  Edge Function (`supabase/functions/_shared/media.ts`).
- Files uploaded before the switch are copied from Supabase the first time they're asked for, with the asker's
  own sign-in, so nothing has to be moved by hand.
- Buckets: `ifc-media-staging`, `ifc-media-dev` (one per database). Deploys: `.github/workflows/cloudflare-media.yml`.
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
- Not moved by the switch: `stripe-webhook` (Stripe calls it; its address in Stripe would change) and the daily
  upkeep schedule (not scheduled anywhere yet). Both run on the Worker too, whenever Joey points them there.
- Needs the Supabase service role key as a Worker secret, copied from the GitHub secrets
  `SUPABASE_SERVICE_ROLE_KEY_STAGING` / `_DEV` by `.github/workflows/cloudflare-functions.yml`.
- On the free Workers plan each request gets 10 ms of CPU. The functions mostly wait on the network (database, Claude,
  Stripe), which doesn't count, but if one hits the limit it moves back with the list switch.

### Supabase key types (note for early 2027)

The functions Worker uses the legacy `service_role` key (a JWT) for now, the same key the Edge Functions get. Supabase
retires legacy keys in early 2027. Moving to a new `sb_secret_...` key should be only a GitHub secret change, because
the functions reach Supabase through supabase-js, which sends the key in the `apikey` header, and daily-upkeep only
compares its `Authorization` header with the key. Two things to check on the day: supabase-js calls made with the
secret key succeed (Supabase refuses an `sb_` key sent alone as a bearer token), and nothing sends the secret key from
a browser (Supabase refuses those). The public anon keys in the wrangler files move to `sb_publishable_...` the same way.
