# Super Admin site (superadmin.theindiefilmcollective.org)

A small separate site for the Super Admin (Dec 13, 2026). It shares the community app's packages but none of its code.

- **Sign-in:** an emailed 6-digit code, or Google. Neither makes an account here; an address or Google account with no
  Collective account is refused (`no_account`). The session token is kept in this site's own storage.
- **Gate:** `GET /viewer` must say `platform_role: super_admin`. Anyone else sees one line ("This site is for the Super
  Admin only") and a sign-out button; no admin call is made. The data service refuses every `/admin` call from anyone
  else in any case.
- **Modules:** rendered from `GET /admin/modules/catalog` (generated from the app's own module definitions, see
  `src/core/modules/catalog.ts`). Switching uses `POST /admin/modules/:id`, the same route and audit as Admin, Modules in
  the community app, so both screens always show the same state.

## Build, test, deploy

- `pnpm exec vitest run --project superadmin` runs its tests; `pnpm typecheck` includes it.
- `VITE_DATA_URL=https://api.theindiefilmcollective.org pnpm build:superadmin` builds `superadmin/dist`.
- `.github/workflows/deploy-superadmin.yml` (manual, a full sha on main) builds it and uploads it to the Pages project
  `ifc-superadmin`. Nothing else is deployed.

## Before it works (owner / coordinator)

1. The production data service must include `https://superadmin.theindiefilmcollective.org` in `ALLOWED_ORIGINS` (in
   `cloudflare/data/wrangler.jsonc`, deployed by deploy-production). Without it, CORS refuses the site's calls and Google
   can't hand the sign-in back.
2. The Pages project `ifc-superadmin` needs the custom domain `superadmin.theindiefilmcollective.org`.
3. Google needs no change: its callback stays on `api.theindiefilmcollective.org`.
4. Optional, an owner decision: Cloudflare Access in front of the site (never in front of `api.`).

`public/_headers` keeps it out of search engines and frames, and lets its pages call only the production data service.
