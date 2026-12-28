# Media backup: uploaded files (R2 `ifc-media-prod` → `ifc-media-backup`)

Added 2026-12-14. Code: `community-app/cloudflare/data/src/modules/mediaBackup.js`. Tests:
`community-app/cloudflare/data/test/media-backup.test.mjs`.

## What it does

- **Who runs it:** the production data Worker (`ifc-data-prod`), on its existing 10-minute cron. No GitHub Actions, no
  new cron trigger, and no token: it uses two R2 bindings, `MEDIA` (`ifc-media-prod`) and `MEDIA_BACKUP`
  (`ifc-media-backup`).
- **When:** a night's run starts at the first tick after 07:40 UTC, after the 07:37 D1 backup dispatch. The very first
  run starts at once.
- **What it copies:** only objects that are new or changed since the last run (same key, different etag or size).
  - Unchanged objects are not copied again.
  - Each call copies at most 150 objects and starts no new copy after 4 minutes, so it never runs into the next tick.
    A big night (the first full copy, say) just carries on at the next tick, and a failed call is retried there.
- **Deletes nothing,** in either bucket.
  - **Overwritten in the source:** the copy the backup held before goes to `versions/<day>/<key>` first.
  - **Deleted from the source:** its last copy stays in `current/<key>`. It is listed once, in that night's manifest,
    and marked gone in the index.
  - **Comes back unchanged:** the mark is cleared. **Comes back different:** it is copied as a change.
- **Output:** counts only. The keys are listed only in the manifests, inside the private backup bucket.

The backup bucket's layout:

| Path | What it holds |
| --- | --- |
| `current/<key>` | The latest copy of every object ever seen. Keeps the object's content type and custom metadata, plus three notes of ours: `ifc-backup-src-etag`, `ifc-backup-src-size` and `ifc-backup-src-uploaded`. |
| `versions/<YYYY-MM-DD>/<key>` | What `current/<key>` held before that day's run replaced it. |
| `manifests/<YYYY-MM-DD>.json` | That night: start and finish times, the source's object count and bytes, the counts, and the keys `added`, `changed` and `removed`. |
| `state/index.json` | What the backup holds: `{ key: { etag, size, uploaded, gone? } }`. |
| `state/run.json` | The current or last run: `day`, `status` (`running` or `done`), `startedAt`, `finishedAt`, `lastSuccessAt`. |

**Free limits:** about 28 MB now. The first night copies everything; later nights copy only what changed.
- R2 storage is billed per GB-month after the free 10 GB, so the backup roughly doubles the media storage.
- Each copy is a read and a write on R2, plus a read for overwrites. That is far inside the free monthly operations.

## Freshness check

The job `media-backup-check` runs on the same 10-minute cron. If `lastSuccessAt` is more than 26 hours old, or no run
has ever finished, it emails the Super Admins one site health alert (kind `media_backup_stale`). It doesn't repeat until
a newer run finishes.

This mirrors the D1 backup's `backup-check`. It is a Worker job rather than a step in `backup-freshness.yml`, so it
needs no GitHub minutes and no new R2 token.

**Check by hand.** Each of these prints a few lines of JSON and changes nothing:
```sh
cd community-app/cloudflare/data
npx wrangler r2 object get ifc-media-backup/state/run.json --pipe --remote
npx wrangler r2 object get ifc-media-backup/manifests/2026-12-15.json --pipe --remote
```

## Setup (once, before the first deploy that carries this)

1. **Create the bucket:** `npx wrangler r2 bucket create ifc-media-backup`. Keep it private: no public access, no
   custom domain.
2. **Deploy `ifc-data-prod`** the usual way. The deploy fails if the bucket does not exist yet.
3. **Check:** after the first 10-minute tick, `state/run.json` shows `"status": "done"`, and
   `manifests/<today>.json` lists everything as added.

## Restore

The backup holds content type and custom metadata. Wrangler's `object put` sets the content type you pass but not
custom metadata. The media Worker serves files by key and content type, so for one file that is enough.

**Before restoring anything**, read the manifest of the night in question. It tells you whether the file was `removed`
(its copy is in `current/`) or `changed` (the older copy is in `versions/<that night>/`).

### One file

Run these from `community-app/cloudflare/data`. `KEY` is the object's key in `ifc-media-prod`, e.g.
`avatars/<id>/<file>.webp`.

```sh
# The latest copy (also the copy of a file deleted from the source):
npx wrangler r2 object get "ifc-media-backup/current/$KEY" --file restore.bin --remote
# ...or the copy from before an overwrite on a given night:
npx wrangler r2 object get "ifc-media-backup/versions/2026-12-15/$KEY" --file restore.bin --remote

# Put it back under the same key, with its content type (image/webp, image/jpeg, video/mp4, application/pdf, ...):
npx wrangler r2 object put "ifc-media-prod/$KEY" --file restore.bin --content-type image/webp --remote
rm restore.bin
```

To find a file's content type, call `head` on the backup copy with any S3 client, such as `rclone lsjson --metadata`.

### Everything, or one night's removals

Use any S3 client against R2. The examples use `rclone` with an R2 S3 API token that has:
- Object Read on `ifc-media-backup`;
- Object Read and Write on `ifc-media-prod`.

The token goes in your local rclone config, never in the repository.

```sh
# Dry run first: lists what would be copied, copies nothing.
rclone copy r2:ifc-media-backup/current r2:ifc-media-prod --metadata --dry-run
# Then for real. Files already identical in the source are skipped; nothing in ifc-media-prod is deleted.
rclone copy r2:ifc-media-backup/current r2:ifc-media-prod --metadata
```

**Careful:** restoring everything also brings back files members deleted on purpose. To bring back only what one night
removed:
```sh
npx wrangler r2 object get ifc-media-backup/manifests/2026-12-15.json --pipe --remote \
  | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).removed.join("\n")))' > removed.txt
rclone copy r2:ifc-media-backup/current r2:ifc-media-prod --metadata --files-from removed.txt --dry-run
rclone copy r2:ifc-media-backup/current r2:ifc-media-prod --metadata --files-from removed.txt
```

With `--metadata`, rclone copies each object's content type and custom metadata. Our three `ifc-backup-src-*` notes
come along too; they are harmless.

To put back the versions overwritten on one night instead, use `r2:ifc-media-backup/versions/2026-12-15` as the source.
Use the manifest's `changed` list with `--files-from` to limit it.
