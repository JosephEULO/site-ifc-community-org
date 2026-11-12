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

Backups and restore: see `scripts/backup/README.md`.
