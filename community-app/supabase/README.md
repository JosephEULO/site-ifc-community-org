# Database (Phase 2)

Everything the real backend needs, kept in the repository so it can be reviewed and rebuilt.

- `migrations/`: numbered changes, applied in order. Each one has an undo file in `rollbacks/`
  with the same name. `20261112100300_reference_data.sql` is generated from the app's own
  configuration by `pnpm db:gen-reference`; edit the configuration, not the SQL.
- `tests/`: the access-rule tests. They sign in as visitors, members, applicants, moderators and
  the super-admin and check what the database itself allows. `auth-shim.sql` stands in for
  Supabase's sign-in schema so the tests also run on plain PostgreSQL; it is skipped on Supabase.
- `config.toml`: settings for a local Supabase (`supabase start`). No hosted project is linked.

## Adding a column to `profiles`

Signed-in members read `profiles` column by column, and never `location` (file 46). So a migration that adds a
column to `profiles` must:

1. end with `select private.grant_profile_columns();`, which grants the new column (everything but `location`); and
2. add the column to `PROFILE_COLUMNS` in `src/core/api/supabaseApi.ts` if the app reads it.

`profileLocationLock.test.ts` fails until step 1 is there. Never read `profiles` with `select *` from the app: that
needs `location` and is refused. A person's location comes from `profile_locations()` (`withLocations()` in the app).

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

### Milestone 6: memberships and payments (`20261113100000_memberships_payments.sql`)

- **Where a tier comes from:** the member's Stripe subscription, or a tier the Super Admin set by hand
  (`set_member_tier()`, optional end date and note; a direct tier change on a profile counts as hand-set). A
  hand-set tier wins until it ends. `private.effective_tier()` works it out live, so end dates, trials, grace
  periods and cancellations take effect on time; `profiles.tier` follows (`refresh_tiers()` on a schedule).
- **Failed payments:** the tier stays for `billing_settings.grace_days` (7 to start) while Stripe retries, then
  drops to free. Cancelling keeps the tier to the end of the paid period. Nothing is deleted.
- **Tier rules in the database:** `private.module_access_for()` answers full, view or locked from Admin, Modules;
  locked modules hide their events and projects. `spaces.min_tier` (Super Admin only, never on the Lounge or the
  Lab) stops members below it joining a Space themselves; people added by a moderator, invite link or code keep
  access.
- **Trials:** per tier in `tier_plans` (off, 7, 14 or 30 days; all off until Joey picks), one per person,
  skipped by a code. `checkout_plan()` decides.
- **Discount codes:** Super Admin only, percent or amount off, end date and use limit, optional Spaces to add once
  Stripe confirms payment. A code refuses the Lab and the Lounge, and the Lab's own guard refuses it too.
- **Referrals and Ambassadors:** `create_referral_link()` (Ambassadors only to start; a setting can open it to
  everyone), `referral_click()`, `claim_referral()` within the window after joining, a pending reward when someone
  referred first pays, `ambassador_dashboard()`. None of it grants a tier, a role or the Lab.
- **Connecting Stripe from the dashboard (Joey, 2026-11-13):** Admin, Billing, Stripe calls `save_stripe_keys()`.
  The secret key and the webhook signing secret go into Supabase Vault (encrypted); the table keeps only their
  vault ids and last 4 characters. Only the service role reads them back (`stripe_server_config()`), for the Edge
  Functions. `remove_stripe_keys()` disconnects. Backups leave the vault out: paste the keys again after a restore.
- **Stripe events:** `apply_stripe_event()` (service role only) applies each event once (`stripe_events`) and
  ignores events from the other mode (test or live).
- **Emails:** `trial_ending` (from Stripe's "trial will end" event, 3 days before) and `payment_failed` join the
  outbox; templates in `functions/_shared/email.ts`. Not connected yet: Resend.
- **Tests:** `tests/billing.test.ts` (15).

### Milestone 7: admin and operations (`20261113110000_admin_operations.sql`)

- **Before and after in the audit log:** `audit_log` gains `target_kind`, `target_id`, `before` and `after`. An
  `aa_note_change` trigger on spaces, events, projects, posts, comments and profiles keeps only the fields that
  changed (`audit_diff()`), and `write_audit()` attaches them to the line the existing audit triggers write.
- **The 30-day trash:** `trash_item(kind, id, note)` (Super Admin only) sets `trashed_at` on a Space, event,
  project, post, comment or member. Restrictive policies hide trashed rows from everyone, the Super Admin
  included; a trashed Space hides its posts, a trashed member hides their posts and profile. `trash_items` keeps
  a snapshot. `restore_item()` puts it back; `purge_item()` deletes for good (a member through the same
  `private.erase_account()` as account deletion). The Lab, the Lounge and super-admin accounts can't be trashed.
  `run_retention()` purges trash older than 30 days.
- **Adding a member by email invite:** the `invite-member` function checks the form (`check_new_member()`, as the
  Super Admin), creates the sign-in account with no password and calls `prepare_invited_member()`, which queues a
  `member_invite` email. `send-emails` makes the one-time link only when it sends (`issue_member_invite_token()`;
  only its hash is stored; 7 days). `accept-invite` redeems it and returns a one-time sign-in token; the member
  then chooses a password. `resend_member_invite()`, `cancel_member_invite()` (also trashes the member).
  Nothing in it touches the Lab.
- **Data retention:** `retention_settings` (read notifications 90 days, unread 365, sent emails 90, closed support
  chats 365, fixed bug reports 365, error reports 30, Stripe events 400; the audit log kept for good). Starting
  points for Joey. `run_retention()` writes a line to `retention_runs`.
- **Monitoring:** `report_client_error()` (anyone; page and message only, repeats counted, capped per hour),
  `backup_runs` (the nightly backup records each run), `site_health()` and `health_alerts()` for Admin, Health,
  and `queue_health_alert()` emails the Super Admin at most once every 20 hours.
- **Support:** `support_settings` (helper off until the Super Admin turns it on; model `claude-haiku-5-5` until Joey
  picks; daily, monthly and per-member caps), `help_page()`, `support_conversations`, `support_messages`,
  `bug_reports`, `ai_usage`. Members see only their own chats; community moderators and the Super Admin see all
  (Space-only moderators don't). A staff reply pauses the helper. The helper's own RPCs are service role only and
  can do nothing but add a message, file a bug report or ask for a person.
- **Tests:** `tests/adminOps.test.ts` (23).

### Milestone 8: community features I (`20261113120000_community_features.sql`)

- **Notifications follow settings:** `private.notify()` now checks `private.wants_notice()` for every kind (mentions,
  comments and answers, event updates and waitlist places, Space activity); reactions and moderation outcomes stay
  always on. `account_settings.show_online` (on by default) drives the online dots.
- **Saved posts** (`saved_posts`, private, only posts you can see), **tags** (`post_tags`, kept from `#words` by a
  trigger; `popular_tags()`), and **search** (`search(q)`, security invoker, so it returns only what the caller may
  see; members, events, projects and resources need a sign-in).
- **Events:** `events.capacity`, `registration_required`, `registration_closes_at`; `event_rsvps` (going,
  interested, waitlist). A full event waitlists; a freed or added place moves the first person up and notifies
  them (`waitlist_spot`); a moved or cancelled event notifies everyone going (`event_update`). `event_attendance()`.
- **Actors & Crew:** `talent_listings` (Talent tier and up, never AI accounts; `private.can_be_listed()`),
  `find_talent(side, …)` (Filmmaker tier and up, the team, the Super Admin; actors and crew by role category;
  crew-only and actor-only fields shown on their own tab; location only when the member shows it),
  `contact_listing()` (through the site only, one a day per member, 20 a day), `talent_contacts`,
  `my_talent_access()`.
- **Polls and questions:** `posts.kind`, `title`, `closes_at`, `best_answer_id`; `poll_options`, `poll_votes`
  (`create_poll`, `vote_in_poll`, `poll_results`: results after voting, to the author or once closed);
  `answer_votes`, `ask_question`, `choose_best_answer`. Answers notify the asker once (`answer`).
- **Resource library:** `resource_categories`, `resources`, `resource_versions` (numbered in order), a private
  `resources` bucket; the team adds them; opening starts at Emerging Storyteller (`module_access` 'resources').
- **Discussions:** `discussion_categories` (the Space's moderators), the `discussions` Space module, posts of kind
  `discussion` with a title; `space_discussions()` lists threads by latest activity.
- **Discovery:** `discovery_settings` (`save_discovery_settings()`, Super Admin, up to 8 shown) and `members_near()`
  (the city a member shows, never device location).
- **Weekly summary:** `queue_weekly_digest()` (service role, once a week) queues a `weekly_digest` email for members
  whose Email summary is Weekly, with only posts and events they can see. `daily-upkeep` calls it on Mondays.
  Nothing is sent until Resend is connected.
- **Tests:** `tests/community.test.ts` (17).

### Milestone 9: community features II (`20261113130000_community_features_two.sql`)

- **Notifications:** new kinds (message, application, application_update, join_request, join_answer, film_feedback,
  film_review, film_award), `notifications.link` (a site path only), `account_settings.notify_messages`.
- **Direct messages:** `member_blocks`, `conversations` (one per pair), `conversation_members` (read point, archive),
  `direct_messages`. `private.can_message()` follows "Who can message me" (everyone, a shared Space other than the
  Lounge, nobody); a reply to someone who wrote first is always allowed; blocks work both ways; AI accounts can't be
  messaged. `send_direct_message()` (30 per 10 minutes, 20 new conversations a day, one notification per unread
  stretch), `mark_conversation_read()`, `archive_conversation()`, `my_conversations()`, `block_member()`.
- **Lounge chat:** `lounge_messages`, `post_lounge_message()` (10 a minute), `hide_lounge_message()` (moderators).
- **Chat reports:** `message_reports` keeps a copy of the reported message only; `chat_report_queue()` and
  `resolve_chat_report()` for community moderators.
- **Projects:** `project_members`, `project_requests`; `request_to_join()` (Emerging Storyteller and up),
  `answer_join_request()`, `withdraw_join_request()`, `leave_project()`.
- **Casting calls and jobs:** `casting_calls` (a paid role must say what it pays), `jobs` (rate required, unpaid
  wording refused), `save_casting_call()` and `save_job()` (Filmmaker and up), `applications`, `apply()` (casting:
  Talent and up with a YouTube or Vimeo reel; jobs: any member), `set_application_status()` (notifies the applicant).
- **Films:** `films` (Rough Cuts listed at once, Filmmaker and up; Screening room waits for a moderator; both consents
  required; embeds only), `film_feedback` (optional time code), `film_votes` (not your own), `film_awards` (Super Admin).
- **Deleted accounts:** `private.forget_community_two()` removes the person's messages, Lounge messages, notes, films,
  applications, requests, team places and blocks, and closes their calls and jobs.
- **Grants:** every new table: no rights for visitors, read for signed-in members (row-level security decides what),
  all for the server role; every write goes through a function.
- **Tests:** `tests/communityTwo.test.ts` (14).

### Milestone 9b: the AI Community Guide, guide emails and Live (`20261113140000_ai_guide_live.sql`)

- **The guide account:** one AI profile (handle `guide`, `profiles.is_ai`), in Supabase Auth with no email or password,
  so nobody signs in as it. It holds no role or Space memberships, can't be messaged, and is out of the directory.
  `guide_settings` (off by default; its own model setting, default `claude-haiku-5-5`, Joey's pick 2026-11-13; caps),
  `guide_spaces` (the Lounge to start), `guide_jobs` (one queue, deduplicated), `guide_log`, `guide_unsubscribes`.
- **Rules, not the AI, pick the work:** `guide_plan_jobs()` (welcomes, introductions, starters, nudges, milestones,
  welcome and check-in emails), triggers for @guide mentions, `guide_claim_jobs()` checks the switch, each
  behaviour, the daily and per-member caps, the shared monthly spend limit (`ai_usage.cost_usd`) and every member's
  switches. `guide_store_output()` checks the words again (site links only, only the @handles the rules picked) before
  anything is posted, sent or queued. The guide can't decide Lab applications, change tiers, roles, settings or
  modules, hide or trash anything, or read the Lab, private Spaces or anyone's messages.
- **Emails:** guide_welcome, guide_checkin and guide_note templates; every one has a one-click unsubscribe
  (`issue_guide_unsubscribe()`, `unsubscribe_guide_emails()`).
- **Live:** `live_sessions`, `live_session_links` (read only by members with Live's tier who can see the Space),
  `live_messages` (10 a minute), `start_live_session()` (a fixed list of sites; "Live now" notices),
  `end_live_session()` (the replay goes into the Space's Resource library; `resources.space_id`).
- **Camera Live:** `live_settings.camera_provider` is `cloudflare_stream` (default) or `agora` (Joey, 2026-11-13), and
  `camera_on` stays false until the Super Admin switches it on. `live_camera` (server only) keeps the Stream live
  input and the replay video. `live_pass_role()` decides host or viewer for the `live-pass` function; `live_replay()`
  and `private.can_play_video()` let only people who can watch the session play its replay. `camera_minutes` and the
  monthly ceiling refuse new camera sessions once used up.
- **Grants:** every new table: nothing for visitors, read for signed-in members where the rules allow (nothing on
  `live_camera`), all for the server role; every write goes through a function. AI accounts never watch or go live.
- **Tests:** `tests/aiGuideLive.test.ts` (20), `tests/grants.test.ts` (3).

### API keys (`20261113150000_api_keys.sql`)

- **Admin, API keys** (Super Admin only): the Claude API, Cloudflare Stream (five values), Agora, Zoom, Resend (key, sender,
  reply-to), OpenAI and Google Gemini (used when picked as the AI provider), and custom keys (UPPER_SNAKE_CASE, not a built-in, Supabase or Stripe name). Stripe stays in Admin, Billing.
- `api_keys` (name, service, Vault id, last 4 characters) and `integration_checks`; no reading rules, nothing granted to
  visitors or members. `save_api_key()`, `remove_api_key()` and `api_keys_status()` check the role inside; each change
  writes an audit line with the key's name and last 4 characters only. `api_key_values()` (service role only) reads
  values for the Edge Functions, which use a saved key first and their Supabase secret as the fallback
  (`functions/_shared/keys.ts`). `record_integration_check()` stores the result of `check-integration` (one harmless read
  per service; Agora and Zoom: the values' shape only).
- A restore leaves the keys out (Vault isn't in backups): enter them again after a restore.
- **AI provider** (Joey, 2026-11-13): `ai_settings` (one row, server only) picks Claude (default, `claude-haiku-5-5`),
  Google Gemini (`gemini-3.1-flash-lite`) or OpenAI (`gpt-5.4-mini`) for the guide and the support helper, each with its
  model (checked by pattern) and its price per million tokens (estimates from the price lists on 2026-11-13, editable).
  `private.price_ai_usage()` now prices every call at the picked provider's prices; `support_helper_context()` stops at
  the monthly spend limit too (`spend_limit`). `ai_settings_status()` and `save_ai_settings()` for the Super Admin,
  `ai_provider_config()` and `record_ai_usage()` for the server. The calls go through `functions/_shared/ai.ts` (Claude
  through the official SDK, OpenAI's Chat Completions, Gemini's generateContent); all three do tool calling for the
  support helper, and every reply goes through the same checks.
- **Tests:** `tests/apiKeys.test.ts` (7).

### Custom AI guides (`20261113160000_custom_guides.sql`)

- **Admin, Guides** (Super Admin only, `guides_admin()`, `save_guide()`): any number of guides, each its own AI account
  (`private.create_guide_account()`: no email, no password, is_ai, no memberships, closed to ordinary messages) with a
  name, bio, instructions (2,000 characters), a tone preset (friendly, mentor, hype, calm, witty, custom) and a
  personality (500 characters), its own on/off switch, behaviour switches, and an optional provider and model of its own.
  Wording that says the guide is a person is refused (`private.claims_to_be_human()`).
- **Scope** (`guides.scope`, `guide_assignments`, `private.guide_acts_in()`): `community` (welcomes, introductions,
  milestones, emails, plus its Spaces), `all_open` (every public and members-only Space, new ones too, plus private
  Spaces given to it), `spaces`, or `draft` (can't act). Never the Lab: assignments to it are refused by a trigger.
- The milestone 9b guide becomes the default community guide (its settings moved into its row; `guide_spaces` is
  replaced by `guide_assignments`). A second guide, the engagement guide, starts off: all open Spaces, conversation
  starters, replies to quiet posts (`quiet`), welcomes for new Space members (`space_welcome`).
- `guide_settings` keeps what every guide shares: the master switch, the daily caps, the per-member weekly limits, the
  email switch, the spend limit, plus `chat_daily_limit` (20) and `chat_retention_days` (365). Jobs and log lines carry
  `guide_id`; mentions and replies go to the guide mentioned (`private.mentioned_guides()`).
- **Profiles and chats:** `guide_profile()` (members only), `guide_chat_send()` (member-initiated; daily limit and spend
  limit; returns `off`, `limit`, `spend_limit` or `sent`), `guide_chat_status()`, `my_guide_chats()` (data export),
  `guide_claim_chat()` for the `guide-chat` Edge Function (only the member's own job, with that one conversation).
  `send_direct_message()` still refuses AI accounts. Chats are deleted with the account (`forget_guide_chats`) and after
  `chat_retention_days` (in `guide_plan_jobs()`).
- **Tests:** `tests/customGuides.test.ts` (11).

### Camera Live: Cloudflare Stream Live (default), Agora, Zoom or Other

`live-pass` answers 503 "Not connected yet" while the session's provider lacks its secrets. Cloudflare Stream Live
uses the Stream secrets listed above for `stream-video` (hosts broadcast from the browser over WHIP, viewers play a
signed WHEP address; the host's own recording uploads to Stream as the replay). Agora needs `AGORA_APP_ID` and
`AGORA_APP_CERTIFICATE` (in Admin, API keys, or as secrets) (short-lived RTC tokens: host publishes, viewers only subscribe; ask Agora to turn on co-host
authentication so that's enforced). Zoom needs `ZOOM_VIDEO_SDK_KEY` and `ZOOM_VIDEO_SDK_SECRET` (a Video SDK app):
`functions/_shared/zoom.ts` signs the session JWTs itself (host role 1, everyone else 0, 30 minutes, Zoom's shortest)
and never calls Zoom. Agora and Zoom play inside the page through their browser SDKs, loaded only when a session needs
one (`src/core/live/players.ts`; untested against the real services). Replays go to Cloudflare Stream for all three.
**Other** needs no keys: hosts paste any https link (`private.other_live_link()`): `.m3u8` streams and video files play
in the page, anything else gets "Join live" (the page never frames a site it doesn't know). With Joey's yes: enter the keys in Admin, API keys (or set them as secrets), deploy `live-pass`, then switch camera
Live on in Admin, Live.

### More Live providers and Meetings (`20261114100000_more_live_providers.sql`)

- `live_settings.camera_provider` takes `zoom` and `other`; `start_live_session()` takes kind `other` (or `camera` while
  Other is picked); `live_pass_role()` also gives `viewer` passes for a live Zoom meeting link (attendee signatures from
  the Meeting SDK keys, `ZOOM_MEETING_SDK_KEY` and `ZOOM_MEETING_SDK_SECRET`; the in-page meeting player isn't loaded
  because its package needs React 18). Zoom's four key rows join Admin, API keys (shape check only).
- **Meetings** (group video in a Space, Zoom Video SDK): `meetings` and `meeting_participants` (members who can see the
  Space read meetings; you read your own rows; no writes from the browser). `schedule_meeting()` (now or later),
  `start_meeting()`, `end_meeting()`, `meeting_join()` (who may join, and the cap: seats seen in the last 35 minutes),
  `meeting_leave()`, `meeting_access()`, `meeting_counts()`. Hosts are those who can go live in the Space; joiners need
  Live's tier (or to host or moderate). Off by default (`meetings_on`); `meeting_participant_cap` 10 (2 to 200).
  `live-pass` action `meeting-pass` hands out the Zoom token.
- **Tests:** `tests/moreLiveProviders.test.ts`; `functions/_shared/zoom.test.ts`.

### The AI support helper: needs Joey's Claude API key

The `support-helper` function answers from the help text with Claude (official `@anthropic-ai/sdk`), labelled AI
in every message. It reads the model and caps from Admin, Support; it can't see accounts, payments or Lab
applications. Until `ANTHROPIC_API_KEY` is saved in Admin, API keys or set as the function's secret (never in the repository or a
`VITE_` variable), it answers "Not connected yet" and the chat waits for a person. With Joey's yes: enter the key in Admin, API keys (or set the secret), deploy
`support-helper`, `invite-member`, `accept-invite` and `daily-upkeep`, schedule `daily-upkeep` once a day with
Supabase Cron, and turn the helper on in Admin, Support.

### Stripe: connected by the Super Admin in Admin, Billing (Joey's account)

1. In Joey's Stripe account (start in test mode): make one monthly price per paid tier (Products) and copy each
   price ID into Admin, Billing, Plans and trials. Make promotion codes for any discount codes and copy their IDs.
2. Admin, Billing, Stripe: paste the publishable key and the secret key (Developers, API keys; a restricted key
   with Checkout, Customers, Billing portal and Subscriptions write access is enough). Press Check connection.
3. Stripe, Developers, Webhooks: add `https://<project>.supabase.co/functions/v1/stripe-webhook` with the events the
   page lists, then paste the endpoint's signing secret into Admin, Billing.
4. Turn on Stripe's customer portal (Settings, Billing, Customer portal).
5. Deploy `stripe-webhook`, `create-checkout`, `billing-portal` and `stripe-status`, and schedule `refresh_tiers()`
   daily. No Stripe key goes in the repository, in `VITE_` variables or in function secrets: the functions read the
   vault.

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
- `stripe-webhook` (no Supabase sign-in; checks Stripe's signature instead), `create-checkout`, `billing-portal`
  and `stripe-status` (milestone 6): read the Stripe keys from the vault with the service role and answer 503 "Not
  connected yet: Stripe" until the Super Admin saves them. Plain parts in `_shared/stripe.ts` (`stripe.test.ts`).
- `invite-member`, `accept-invite` (no Supabase sign-in; checks the one-time code), `support-helper` and
  `daily-upkeep` (milestone 7): adding members by email invite, opening an invite link, the AI support helper
  (`_shared/support.ts`, `support.test.ts`) and the daily trash, retention and health check.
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
