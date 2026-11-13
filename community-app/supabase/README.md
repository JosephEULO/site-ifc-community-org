# Database (Phase 2)

Everything the real backend needs, kept in the repository so it can be reviewed and rebuilt.

- `migrations/`: numbered changes, applied in order. Each one has an undo file in `rollbacks/`
  with the same name. `20261112100300_reference_data.sql` is generated from the app's own
  configuration by `pnpm db:gen-reference`; edit the configuration, not the SQL.
- `tests/`: the access-rule tests. They sign in as visitors, members, applicants, moderators and
  the super-admin and check what the database itself allows. `auth-shim.sql` stands in for
  Supabase's sign-in schema so the tests also run on plain PostgreSQL; it is skipped on Supabase.
- `config.toml`: settings for a local Supabase (`supabase start`). No hosted project is linked.

## Running the tests

With any PostgreSQL 16 or newer server you can create databases on:

```
DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432 pnpm test:db
```

Against a local Supabase stack instead (needs Docker and the Supabase CLI):

```
supabase db start
DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322 TEST_DB=postgres SKIP_APPLY=1 pnpm test:db -- supabase/tests/access.test.ts
```

## Using it from the app

The app reads from the mock backend unless `.env.local` sets `VITE_BACKEND=supabase` with the
project URL and anon key (see `.env.example`). Only the functions listed in
`src/core/api/index.ts` have moved so far. Milestone 2 adds sign-up, sign-in, password reset,
Google and Facebook (switched off in `config.toml` until the apps exist), profile saves, handle
changes, onboarding steps, settings, data export and account deletion; the sign-in, join, password,
guided setup and Settings screens use them, and the app then reads the signed-in member from
Supabase Auth instead of the demo switcher. Profile pages are for members unless the member chooses
"Everyone" (`20261112100800_profile_visibility.sql`): signed-out visitors can read only the card
columns of `profiles` (name, handle, picture, moderator badge) plus roles, and get full profiles
through `profile_page()`. Deleting an account
anonymises it in the database and queues it in `account_deletions`; a server job (still to build,
with the service role) then removes the sign-in from Supabase Auth.

Milestone 3 (`20261112101000` to `20261112101400`) adds the Spaces, feed and moderation rules: rich
text cleaned and checked on save (safe links only, length counted on the visible words), per-Space
switches held by the access rules, Space moderators hiding posts and comments in their Spaces,
`find_members()` for role filters, tags from @handles (`mentions`) with `remove_my_tag()`, an in-app
`notifications` inbox, `report_content()` / `moderation_queue()` / `resolve_report()`, and Space invite
links (`create_space_invite()`, `accept_space_invite()`, `revoke_space_invite()`, `space_invite_preview()`;
only a SHA-256 of each code is stored, and no link ever opens the Lab). The app's Spaces, members, tags,
notifications, reports and invite links use them behind the same switch.

Milestone 4 (`20261112101800_media_storage.sql`) adds media:

- **Storage buckets**, images only (JPEG, PNG, WebP, GIF, AVIF), 10 MB each: `incoming` (private: a member's
  upload waits here; members upload only into their own folder and only where the plan's section 2f lets them
  change that picture), `post-images` and `portfolio` (private: read through time-limited signed links by the
  author and whoever can see the post, or the member's full profile), `pictures` (public: banners and pictures
  by size, `{kind}/{owner}/{slot}/{width}/{file}`; deleted by whoever may change that picture) and `originals`
  (private: the untouched original of every upload, Super Admin only). Nobody uploads audio; video files go
  only to Cloudflare Stream, only from the Super Admin. Only the `optimise-image` Edge Function (service role)
  writes the buckets people read from, so a modified app can't skip the server-side optimisation.
- **Posts** may show only the author's own uploads (no outside addresses); `post_files` lists the files each
  post shows, which the signed-link rule uses. `stream_videos` lists the Super Admin's Stream videos.
  `video_link_site()` answers from the same allowed sites as the app (shared test list in
  `tests/fixtures/video-links.json`).
- **Tests:** `tests/media.test.ts`. The plain PostgreSQL run uses a small stand-in for Supabase's
  `storage.buckets` and `storage.objects` (in `tests/auth-shim.sql`), with the same columns the rules use; the
  CI job "Same tests on a local Supabase stack" runs the same file against Supabase's real storage schema.
  Rows are written as the signed-in user, which is how Supabase Storage applies these rules.
- **Undo** removes the rules and the media tables, and removes a bucket only when it's empty (files are never
  deleted by SQL). Restoring a backup clears the new buckets first (`scripts/backup/restore.sh`). Backing up
  the files themselves (not just their rows) is still to do.

Milestone 5 (`20261112101900_lab_for_real.sql`) makes Indie Film Lab real. Joey's rule: applications never
grant membership automatically; only the Super Admin's approval does.

- **One way in.** `review_lab_application(application, decision, note, internal_note)` (Super Admin only; the
  AI is refused first, and nobody decides their own application) is the only thing that adds a Lab member. A
  trigger on `space_members` refuses every other Lab row, from the API, a server job or anything else, unless the
  decision function's flag is set and the person has an approved application; a trigger on `lab_applications`
  refuses any status change outside the two Lab functions. Nobody removes Lab members through the API: access
  ends only through "Decline" or "Move back to pending", so the history says why. Tiers and invite links can't
  open the Lab.
- **AI accounts** (`profiles.is_ai`, set by the server only) hold no platform role (a check refuses it), can't
  apply, can't make invite links and can't decide.
- **Decision log.** `lab_application_events` records every submit, resubmit, decision and reversal with who,
  when, the status before and after, and the message to the applicant (who sees it). Internal notes are in
  `lab_application_notes`, readable by Super Admins only. The audit log mirrors each step with before and after.
- **Re-apply rule, as written:** a declined applicant can't send a new application from the app; a request for
  more information always lets them update and send it again.
- **Lab invite links** (plan 2b): Super Admins and the Lab's Space moderators make them with
  `create_space_invite()`. They only open the application: `space_invite_preview()` says who sent it,
  `accept_space_invite()` refuses to join, and `submit_lab_application(answers, invite)` marks the application
  "invited by" and uses up one place on the link.
- **Lab emails** (always on, no setting switches them off): each step writes a row to `email_outbox`
  (application received, more information needed, approved, declined; nothing when an application is moved
  back to pending). Super Admins can read it; only the service role changes it. Unsent emails of a deleted
  account are cancelled.
- **Tests:** `tests/lab.test.ts` (also in the CI job "Same tests on a local Supabase stack").

### Lab emails: need Resend (Joey's account)

Not connected yet. The templates and adapters are in `functions/_shared/email.ts` (wording is a draft for Joey).
The app's preview keeps each email in a local outbox and shows it in the review queue, labelled "Preview only";
on Supabase the emails wait in `email_outbox` and the app labels them "Not connected yet: Resend".
`send-emails` answers 503 "Not connected yet: Resend", and the Resend adapter never calls the network. To
connect it, with Joey's yes: open a Resend account in his name, verify the sending domain, set
`RESEND_API_KEY`, `EMAIL_FROM` (and optionally `EMAIL_REPLY_TO`) as the function's secrets (never in the
repository or in any `VITE_` variable), switch the adapter on in `_shared/email.ts`, and schedule `send-emails`
every minute with the service role key.

## Edge Functions (`functions/`, not deployed anywhere)

- `optimise-image`: takes an upload from `incoming`, checks the caller may upload there
  (`can_upload_media()`, with the caller's own sign-in), checks the bytes (images only, 10 MB, 50 megapixels),
  keeps the original in `originals`, and writes an upright WebP (quality 90) and AVIF copy within the size cap
  (post 2,560, banner 2,400, picture 800, video still 1,920 px, plus smaller widths for banners and pictures),
  with camera data removed; animated GIFs are kept as they are. Needs only the variables Supabase sets for every
  function (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`) and `APP_ORIGIN`.
- `stream-video`: the Super Admin's videos on Cloudflare Stream (one-time direct upload addresses, signed
  playback tokens, thumbnails, WebVTT captions).
- `send-emails`: sends the queued Lab emails from `email_outbox` (service role, on a schedule). Not connected
  yet: Resend; it answers 503 and leaves every email queued.
- `_shared/`: the plain TypeScript they use, tested by `pnpm test` (`media.test.ts`, `stream.test.ts`,
  `email.test.ts`). `email.ts` is also imported by the app, so the preview shows the exact words.
  **Untested:** the image codecs (`optimise-image/codecs.ts`, WebAssembly builds of MozJPEG, libpng, libwebp
  and libavif) and both functions end to end, because neither Deno nor the packages are available offline.
  Run them with `supabase functions serve` on a local stack before deploying.

### Cloudflare Stream: needs Joey's Cloudflare account and Stream switched on

Not connected yet. Until it is, the app uses a local mock everywhere and says "Not connected yet: Cloudflare
Stream", and `stream-video` answers 503 with the same words. To connect it, with Joey's yes:

1. In Joey's Cloudflare account, turn on Stream, make an API token with only "Stream: Edit", and create a
   Stream signing key (`POST /accounts/{account_id}/stream/keys`).
2. Set the function's secrets (never in the repository): `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_STREAM_API_TOKEN`,
   `CLOUDFLARE_STREAM_KEY_ID`, `CLOUDFLARE_STREAM_KEY_JWK` (the key's `jwk` value) and
   `CLOUDFLARE_STREAM_CUSTOMER_CODE` (from the account's `customer-….cloudflarestream.com` address), for example
   `supabase secrets set --env-file ./stream.env` from a file kept outside the repository.
3. Set `VITE_STREAM=cloudflare` in the app's environment, next to `VITE_BACKEND=supabase`.
4. Allow `customer-….cloudflarestream.com` in the site's frame and media security policy.

Backups and restore: see `scripts/backup/README.md`.
