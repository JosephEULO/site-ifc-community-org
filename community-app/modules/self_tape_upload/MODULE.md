# Self-tape uploads (`self_tape_upload`)

CAST-001, Dec 30, 2026 (Tony: "Start casting now"). Spec: `docs/collective-plus/modules/10-self-tape-uploads` (branch
`claude/beta-program-docs-1797569802`).

## What it is

On a casting call that asks for a self-tape (audition kind `self_tape` or `either`), an applicant can upload one video
instead of sending a link: MP4, MOV or WebM, up to 95 MB. They apply as usual, tick "I'll upload my tape after I send this",
and land on **Self-tapes** (`/self-tapes`) to upload it. They can replace it or take it down until the call closes. Only the
applicant, the call's poster and the Super Admin can watch it; the poster sees every uploaded tape on
`/self-tapes/call/:id` (linked from the call's applicant list).

## Switch and level

- Switch: `self_tape_upload`, a feature of Casting calls (`casting`), in Admin › Modules and the Super Admin site, group
  Gigs. Starts **off**; a missing row reads off and the whole module answers 404 to everyone until the row exists.
- Level: Collective+ Talent or Creator (`pick`), below that a look-only preview. Applying itself still needs Talent (site rule).
- Needs Self-tapes (`casting_self_tapes`) on too, for a call to ask for tapes at all.

## How it is built

| Part | Where |
|---|---|
| Pages | `ui/Screen.tsx` (`/self-tapes`), `ui/CallTapes.tsx` (`/self-tapes/call/:id`) |
| Calls | `client/api.ts` → `worker/routes.js` under `/m/self-tape-upload/` |
| Daily job | `worker/jobs.js` (`daily`, run by senders.js `kit-jobs-daily`) |
| Tables | `migrations/0230_self_tape_upload.sql`: `self_tapes`, `self_tape_plays` |
| Words | `i18n/{en,es,fr,pt}.json` |
| Tests | `tests/unit`, `tests/ui`, `tests/worker` (real Worker with R2), `tests/e2e` |

- **Storage**: the data service's own `MEDIA` R2 binding (already on production, staging and rehearsal), private keys
  `self-tapes/<call>/<application>/<uuid>`. No new bucket, no new service, no new cost beyond R2 storage.
- **Upload**: `PUT .../applications/:id/tape` with the video as the body. Streamed to R2 (never held in memory) through a
  `FixedLengthStream` of the declared `Content-Length`; the first bytes decide the type (ftyp box = MP4/MOV, EBML = WebM),
  never the file name. Over the limit is refused before anything is read (413). A smaller limit can be set with the Worker
  setting `SELF_TAPE_MAX_BYTES`; 95 MB is the most, just under Cloudflare's 100 MB request body limit on the Free and Pro plans.
- **Watching**: `POST .../applications/:id/play` gives a link that works for 10 minutes for that viewer (only its hash is
  stored); `GET /m/self-tape-upload/play/:token` serves the video with Range support, `Cache-Control: private, no-store`.
  The poster loses access when the applicant blocks them (either way), hibernates, is trashed or deleted, or withdraws.
- **Audit**: the Super Admin watching a tape that isn't on their own call, taking one down, or running the clean-up by hand
  is one Audit log line each.
- **Clean-up** (daily, whatever the switch says, because it is a promise to applicants): a video goes 90 days after its call
  closes (`closed_at`, else the closing day), at once when its application is withdrawn, and when its application, call or
  account is gone. At most 200 a run.
- Site touches: `auditions.js` takes `tapeUpload: true` instead of a link while this switch is on; the apply dialog shows the
  choice and goes to `/self-tapes` after sending; the applicant list links to the poster's tape page.

## With everything off

Before migration 0230 nothing reads the tables (a missing table answers "nothing yet"; writes refuse kindly). While the switch
is off, every route answers 404 and a self-tape call needs a link, exactly as before. Turning it off keeps the tapes (and
the daily clean-up keeps removing them on time).

## Release note

Deploy this branch (with the media backup's `self-tapes/` exclusion) before anyone switches `self_tape_upload` on: an older
backup would copy tapes it can never delete.

## Known limits

- The nightly media backup never deletes, so it leaves `self-tapes/` out (`mediaBackup.js` `SKIP_PREFIXES`, like the
  website's sign-up photos): a tape is never in `ifc-media-backup`, so a lost MEDIA bucket would lose the tapes too.
- Deleting an account deletes its videos from storage at once (operations.js `forgetSelfTapesStatements`): the member's
  own tapes, and the tapes other people sent to their casting calls; the rows go with the erase (memberLinks.js).
- A play link works for 10 minutes for whoever has it: a viewer who passes it on lets someone else watch in that window.
- No transcoding or thumbnails: the browser plays the file as uploaded (MOV from older iPhones may not play in every browser).
- The size limit is 95 MB (under Cloudflare's 100 MB request limit); the storage budget is still the spec's open question.

## Protocol

DEV protocol 3.2.0: impact in BUILD-PLAN.md, an entry in MODULE-REGISTRY.md, independent review before merge.
