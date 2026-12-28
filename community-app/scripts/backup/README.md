# Database backups and restore

> **2026-12-13: the Supabase-era nightly workflow (`nightly-backup.yml`) is retired.** The community's data lives
> in Cloudflare D1, and `nightly-d1-backup.yml` backs it up (see below). The old job targeted the Supabase Postgres
> databases, which no build reads any more (`VITE_BACKEND=cloudflare`), and it had never produced a copy: its only run
> (2026-12-12, run 49037501366) failed at its first step. `backup.sh` and `restore.sh` stay, to restore the older
> Supabase-era copies (R2 `staging/` and `dev/`, Hostinger) or to take one final archive by hand before the Supabase
> projects are deleted. The sections from "What a backup is" on describe that Supabase era.

Decided by Joey on 2026-11-12: the database stays on Supabase, and every night a full copy goes
to his Hostinger storage, where the last 30 days are kept.

Added on 2026-11-16 (Joey): every night each database (staging and dev) is also copied to the
private Cloudflare R2 bucket `ifc-db-backups`, under `staging/` and `dev/`, keeping 14 days.
Supabase's free plan keeps no backups of its own. Secrets: `SUPABASE_DB_URL_STAGING`,
`SUPABASE_DB_URL_DEV` (session pooler: project, Connect, Session pooler), `R2_BACKUP_ACCESS_KEY_ID`,
`R2_BACKUP_SECRET_ACCESS_KEY` (an R2 token with Object Read & Write on that bucket only) and the
existing `CLOUDFLARE_ACCOUNT_ID`. Each copy is downloaded again and its checksums checked.
To restore from R2, download a folder with
`aws s3 cp --recursive s3://ifc-db-backups/staging/ifc-<date>/ ./ifc-<date> --endpoint-url https://<account id>.r2.cloudflarestorage.com`
and follow the steps below.

## Cloudflare D1 staging backup (DEV-OPS-006)

Added on 2026-12-11 (owner-approved): every night at 07:37 UTC the workflow
`.github/workflows/nightly-d1-backup.yml` exports the D1 database `ifc-community-staging`
(`a583391c-4574-4c92-834f-be8beb5f3f9b`) with wrangler 4.165.0, gzips it and uploads it to the same
private R2 bucket `ifc-db-backups` under `d1-staging/`, keeping 14 days. Each night makes one folder,
`d1-staging/ifc-community-staging-YYYY-MM-DDTHHMMZ/`, holding `ifc-community-staging.sql.gz` and
`SHA256SUMS`. Both objects are checked in R2 (head-object, size as uploaded), then downloaded again and their checksum checked before old folders are pruned; any aws or wrangler error, including a failed listing, fails the run (OPS-010).
Only folders named like that, directly under `d1-staging/`, are ever deleted; `staging/` and `dev/`
are never touched.

**Production (added after the 2026-12-12 cutover).** The same workflow also backs up `ifc-community-prod`
into `d1-prod/ifc-community-prod-YYYY-MM-DDTHHMMZ/`, with the same 14 days. It runs first, then staging, which
stays backed up while it is frozen for the rollback window. `d1-backup.sh` accepts only these two databases, each
with its own fixed folder (`d1-prod/`, `d1-staging/`), so one database's pruning can never reach the other's copies.
A remote D1 export blocks other queries to that database while it runs (Cloudflare's D1 documentation), so the
production export pauses the live site's database for its duration: a few seconds at today's size, at 07:37 UTC.
The media bucket `ifc-media-prod` is **not** covered by this backup.

**Trigger (added 2026-12-13).** GitHub's scheduler has run this workflow hours late or not at all, so the production
data Worker's 07:37 UTC cron (`backup-dispatch`) asks GitHub to run it through `workflow_dispatch`. The workflow's
own schedule stays as a fallback. A second run the same UTC day finds today's complete copy in R2 and stops before
exporting, so production is never paused twice; the workflow's `force` input takes another copy anyway. The Worker
needs one secret, which the owner adds in Cloudflare (Workers, ifc-data-prod, Settings, Variables and Secrets):
`GITHUB_BACKUP_DISPATCH_TOKEN`, a GitHub fine-grained personal access token with **Repository access: only
JosephEULO/site-ifc-community-org** and **Repository permissions: Actions: Read and write** (nothing else; Metadata:
Read is added by GitHub automatically). Without it the Worker's backup jobs do nothing.

**Email alert (added 2026-12-13).** The same Worker's 10-minute cron (`backup-check`) records each successful
`nightly-d1-backup` run in `backup_runs` (shown on Admin, Health) and, when the last success is more than 26 hours
old, emails the Super Admin one "Site health alert" with the reason. It does not send again until a newer success is
recorded. It asks GitHub only while the last recorded success is more than 24 hours old.

**Freshness alert.** `.github/workflows/backup-freshness.yml` runs at 13:13 and 21:43 UTC. It lists R2 and fails
when the newest copy of either database is older than 26 hours, incomplete (missing `SHA256SUMS` or the dump) or
missing. It also opens the issue "Nightly D1 backup is stale", or comments on it if it is already open, and closes it
once the copies are fresh again. It reads R2 itself rather than GitHub's run history, and only lists
(`backup-freshness.sh`, `backup-freshness-alert.sh`, tested offline by `backup-freshness.test.sh`).

It only exports: no `d1 execute`, no migrations. The export stays in a temporary folder on the runner
and never goes to the log or an artifact. Wrangler prints a one-hour signed download link for the
export; the script hides every line with a link, so the log shows counts and sizes only. The script
is `d1-backup.sh`; `d1-backup.test.sh` tests it offline with fake `wrangler` and `aws` commands, and
the workflow runs that test before each backup.

### Secrets (the owner creates them; the workflow does nothing, green, until all four exist)

They can be repository secrets or secrets of the `staging` environment, which the job uses.

| Secret | What it is |
|---|---|
| `CLOUDFLARE_ACCOUNT_ID` | Already saved. |
| `CLOUDFLARE_D1_BACKUP_TOKEN` | A new Cloudflare API token, used only for this export (see below). |
| `R2_BACKUP_ACCESS_KEY_ID`, `R2_BACKUP_SECRET_ACCESS_KEY` | The R2 token the nightly Supabase backup already uses: **Object Read & Write**, applied to the bucket `ifc-db-backups` only. Reuse it if it exists. |

### The minimum token for `CLOUDFLARE_D1_BACKUP_TOKEN`

Create it in the Cloudflare dashboard (Manage Account, Account API Tokens, Create Token, Custom token;
or My Profile, API Tokens) with exactly:

- **Permissions:** `Account` / `D1` / `Edit`. Nothing else.
- **Account Resources:** Include, the IFC account (`e5fc62d2ad0478b458680cf84506d647`) only.
- **Client IP filtering:** none (GitHub's runners have no fixed address).
- **TTL:** optional; if you set an end date, put a reminder to rotate it.

Why Edit and not Read: Cloudflare's D1 docs (Debug D1, "Error 10000 and token permissions") say the
export API "requires D1 Write permission because it locks the database until the export completes";
a D1 Read token fails with error 10000. In the token form that permission is shown as **D1 Edit**
(`D1:Edit`). The same permission covers the database lookup by name that wrangler makes first
(`GET /accounts/{id}/d1/database?name=…`, D1 Read is included in Edit). With `CLOUDFLARE_ACCOUNT_ID`
set, wrangler needs no user or membership permission. D1 permissions cannot be narrowed to a single
database, so this token could in principle write to any D1 database in the account: keep it only in
this secret, and the workflow only ever runs `wrangler d1 export`. (This list comes from Cloudflare's
documentation and wrangler 4.165.0's source; it has not been tried against Cloudflare yet.)

The first run is by hand: Actions, nightly-d1-backup, Run workflow (on `main`), then check that a
folder appears under `d1-staging/` in the bucket. If the `staging` environment ever gets required
reviewers, the nightly run will wait for approval each night.

### Restoring a D1 backup

Restore into a **new, empty** D1 database, never over `ifc-community-staging` itself (for a recent
mistake on the live database, D1 Time Travel is the first tool: `wrangler d1 time-travel restore`).

1. Download the folder you want and check it (the R2 token above, or the dashboard):

   ```
   aws s3 cp --recursive s3://ifc-db-backups/d1-staging/ifc-community-staging-<date>/ ./d1-restore \
     --endpoint-url https://<account id>.r2.cloudflarestorage.com
   cd d1-restore && sha256sum -c SHA256SUMS && gunzip ifc-community-staging.sql.gz
   ```

2. Create an empty database and load the file into it (needs a token or login with D1 Edit):

   ```
   npx wrangler@4.165.0 d1 create ifc-community-restore
   npx wrangler@4.165.0 d1 execute ifc-community-restore --remote --file ./ifc-community-staging.sql
   ```

   The dump already contains the schema and the `d1_migrations` table, so do not run migrations on it
   first. To look at it locally instead, load it into a plain SQLite file:
   `sqlite3 restore.db < ifc-community-staging.sql`.
3. Compare row counts of a few tables with the live database, then, only if you mean to switch over,
   point the Worker's `d1_databases` binding at the new database id and redeploy through the usual
   gated staging workflow.
4. Delete the local `.sql` file when done: it holds member data.

### Restore rehearsal (DEV-PROD-001 Phase 2)

`.github/workflows/restore-d1-rehearsal.yml` (manual, input `backup_folder`, e.g.
`ifc-community-staging-2026-12-12T0829Z`) does steps 1 and 2 above on a runner, into the database
`ifc-community-rehearsal` only (hard-coded in `d1-restore-rehearsal.sh`). Create that database empty first
(`npx wrangler@4.165.0 d1 create ifc-community-rehearsal`). The script refuses to load into it once it
holds any table, so a second rehearsal needs a fresh empty database. It prints the file size, the seconds
for download, check and load, and each table's row count (names and numbers only, never SQL or rows).
`d1-restore-rehearsal.test.sh` tests it offline with fake `wrangler` and `aws` commands.

Before loading, `d1-dump-prepare.py` prepares the dump. Remote D1 always enforces foreign keys and did not keep the
dump's `PRAGMA defer_foreign_keys`, and `wrangler d1 export` can list a child table and its rows before the parent.
So the script writes every `CREATE TABLE` first, then the rows table by table with parents before children (sorted
on the dump's own foreign keys), then indexes and triggers. A reference to a later row of the same table, or one
nullable edge of a cycle between tables (ours: `comments`/`posts`, `spaces`/`crews`), is inserted empty and set by
an `UPDATE` after all rows. A cycle with no nullable edge stops the run with the table names. The prepared file must
load into an in-memory SQLite with foreign keys on and no deferral before anything is sent to D1. It prints counts and
table names only.
With `strip_sqlite_sequence` (on by
default) the dump's `sqlite_sequence` statements are set aside and their values written back after the load, only
ever raising a value. If D1 refuses that write, the run warns: new AUTOINCREMENT ids then continue from
max(rowid)+1, so an id of a row deleted from the end of a table could be used again.

### Prepare rehearsal (DEV-PROD-001 Phase 2)

After the restore, **prepare-d1-rehearsal** (`.github/workflows/prepare-d1-rehearsal.yml`) runs
`d1-prepare-rehearsal.sh`. The script applies the two rehearsal SQL files to `ifc-community-rehearsal` (hard-coded):
`cloudflare/data/rehearsal/neutralize-outboxes.sql` first, then `synthetic-testers.sql`.
- It refuses unless the copy is loaded: user tables, including every outbound queue.
- It prints counts only: rows waiting to go out (0), sign-in rows (0) and testers (3). No SQL or row data.
- It uses the same `staging` secrets as the restore: `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_D1_BACKUP_TOKEN`.

`d1-prepare-rehearsal.test.sh` tests it offline, against a fake `wrangler` and a SQLite copy of the real migrations.

## Media backup (uploaded files, DEV-OPS-007)

Uploaded media in R2 (`ifc-media-prod`) are copied each night into `ifc-media-backup` by the production data Worker,
incrementally, never deleting. See [MEDIA-BACKUP.md](MEDIA-BACKUP.md) for the layout, the freshness email and the
restore runbook.

## What a backup is

Each night `backup.sh` makes one folder, `ifc-YYYY-MM-DDTHHMMZ`, holding:

- `data.sql.gz`: every row of our tables and of Supabase's sign-in tables, so accounts and logins
  come back on restore.
- `schema.sql.gz`: the full structure, kept as a safety net.
- `COUNTS` and `SHA256SUMS`: row counts and checksums, checked when restoring.

Until 2026-12-13 the GitHub workflow `.github/workflows/nightly-backup.yml` ran it at 3 AM New York
time and copied the folder to Hostinger and R2. That workflow is retired (see the top of this file);
to take a copy now, run `backup.sh` by hand with `SOURCE_DB_URL` set.

## Setting it up (once Joey has opened the accounts)

1. In Supabase, copy the **session pooler** connection string (Project settings, Database) and
   put it, with the database password, in the repository secret `SUPABASE_DB_URL`.
2. In Hostinger, turn on SSH access, add a new public key made just for backups, and create a
   folder outside the website, for example `~/ifc-backups`.
3. Add the secrets `HOSTINGER_HOST`, `HOSTINGER_PORT`, `HOSTINGER_USER`, `HOSTINGER_PATH`,
   `HOSTINGER_SSH_KEY` and `HOSTINGER_KNOWN_HOSTS`.
4. (Retired 2026-12-13: there is no nightly-backup workflow any more; run `backup.sh` by hand.)

## Restoring

Restore into a **new, empty** Supabase project, never over the live one.

1. Open a new Supabase project (in Joey's name, like the first).
2. Download the backup folder you want from Hostinger.
3. Run, with the new project's session-pooler connection string:

   ```
   TARGET_DB_URL='postgresql://...' scripts/backup/restore.sh path/to/ifc-2026-11-12T0700Z
   ```

   It checks the checksums, builds our tables, access rules and functions from
   `supabase/migrations`, loads every row with triggers paused, and compares row counts with the
   backup's. It refuses to run if the target already has our tables.
4. Point the app at the new project (its URL and anon key) and redeploy.

Pictures and other uploaded files live in storage buckets, not the database; their backup is set
up with storage in milestone 3.

## Tested

`supabase/tests/backup.test.ts` backs up a database with members, posts, a Lab application and
audit history, restores it into an empty one, and checks that everything came back, sign-ins
included, and that new sign-ups still work afterwards. It runs with the other database tests
(`pnpm test:db`) on every push.

## Stripe keys after a restore

The Stripe secret key and webhook signing secret are kept in Supabase Vault, which the backup leaves out on purpose. After a restore, open Admin, Billing, Stripe and paste them again; the restore clears the old references so the page shows Stripe as not connected until you do.
