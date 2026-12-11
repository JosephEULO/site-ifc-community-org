# Database backups and restore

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

## What a backup is

Each night `backup.sh` makes one folder, `ifc-YYYY-MM-DDTHHMMZ`, holding:

- `data.sql.gz`: every row of our tables and of Supabase's sign-in tables, so accounts and logins
  come back on restore.
- `schema.sql.gz`: the full structure, kept as a safety net.
- `COUNTS` and `SHA256SUMS`: row counts and checksums, checked when restoring.

The GitHub workflow `.github/workflows/nightly-backup.yml` runs it at 3 AM New York time, copies
the folder to Hostinger over SSH, checks the copy, and deletes copies older than 30 days there.
It does nothing until its secrets are set (listed at the top of the workflow).

## Setting it up (once Joey has opened the accounts)

1. In Supabase, copy the **session pooler** connection string (Project settings, Database) and
   put it, with the database password, in the repository secret `SUPABASE_DB_URL`.
2. In Hostinger, turn on SSH access, add a new public key made just for backups, and create a
   folder outside the website, for example `~/ifc-backups`.
3. Add the secrets `HOSTINGER_HOST`, `HOSTINGER_PORT`, `HOSTINGER_USER`, `HOSTINGER_PATH`,
   `HOSTINGER_SSH_KEY` and `HOSTINGER_KNOWN_HOSTS`.
4. Run the workflow once by hand (Actions, nightly-backup, Run workflow) and check the folder
   appears on Hostinger.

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
