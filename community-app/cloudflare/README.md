# Cloudflare modules

Each piece of the app that moves from Supabase to Cloudflare is its own module with its own switch, so it can
move (and move back) on its own. Plan: `/mnt/project-files/ifc-phase2/cloudflare-storage/Plan.md` (project files).

| Module | Switch (Cloudflare Pages settings) | Supabase side | Cloudflare side |
|---|---|---|---|
| Media: images and files | `VITE_MEDIA_BACKEND=supabase\|r2`, `VITE_MEDIA_URL` | Storage + `optimise-image` | `cloudflare/media` Worker + R2 |
| Server functions | (next) | Edge Functions | Workers |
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
