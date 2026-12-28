# Indie Film Collective community app (Phase 1 prototype)

A standalone React + TypeScript prototype of the Indie Film Collective community, independent of
WordPress multisite. Specs live in `../React-Indie Film Collective/`.

> **Demo only.** Everything runs in the browser on mock data with test accounts. There is no real
> backend, authentication, upload or storage. Simulated features carry a "Mock" label in the UI.

## Run it

```bash
cd community-app
pnpm install
pnpm dev            # http://localhost:5173
pnpm test           # permission, role-rule and screen tests
pnpm build          # production-style build in dist/
pnpm build:preview  # one self-contained HTML file in dist-preview/ for private review
```

Use the **Viewing as** menu (top right) to switch between demo accounts: Visitor, Collective member,
Lab applicant (pending), Lab member, Moderator and Super-admin.

## Structure

```
src/
  app/            shell, router, account switcher
  design-system/  tokens-driven components (Button, Card, Still, Avatar, badges)
  core/
    api/          index.ts (the one door screens use), mock API + seed data, and the Supabase adapter
    auth/         demo accounts and session
    permissions/  access rules every read goes through
    modules/      feature registry (navigation, future per-Space toggles)
    taxonomy/     Actor / Artist / Filmmaker categories, roles, portfolio sections, role rules
  features/       feed, spaces, lab, profiles, events, projects, admin
```

Module switches (adding a module, levels, nested switches, the Admin views and the CI tests that enforce them):
see [docs/modules/README.md](docs/modules/README.md).

Design tokens (colors, fonts, motion timing) are in `src/styles.css`. Motion respects the
operating system's reduced-motion setting.

## Rules this prototype protects

- Indie Film Lab is visible to everyone as a preview; its discussions are returned only to approved members.
- A Lab application never grants access by itself. Lab membership is added in one place only:
  `reviewApplication(..., 'approve')` in the mock API, run by the super-admin. `membershipStore.add()`
  refuses application-only Spaces.
- The mock API never trusts the viewer object a screen passes in. It rebuilds the viewer from the
  stores on every call, so a forged Space list or role reaches nothing (the Phase 2 server reads the session the same way).
- Switching a module off (Admin, Modules) hides it in the data layer and the navigation; nothing is
  deleted, and switching it back on restores everything. Indie Film Lab's visibility is locked to
  application only, and no other Space can be made application only.
- Retiring a role stops new members choosing it; members who already hold it keep it and can still save.
- Every super-admin change and every Lab application event lands in one audit log (`getAuditLog`).
- The Lab application questions and the re-apply policy in `core/lab/applicationSchema.ts` are DRAFTS
  awaiting Joseph's sign-off.
- Members have one profile with a required primary role and up to two more, distinct, from any category.
  Rules live in one shared schema (`core/taxonomy`) used by forms and the data layer.

## Phase 2: the real backend (in progress)

The database lives in `supabase/` (migrations with undo files, access rules, and their tests) and
the backups in `scripts/backup/`. The app still runs on mock data unless `.env.local` switches it
to Supabase (see `.env.example` and `supabase/README.md`). Checks:

```
pnpm typecheck && pnpm test                                    # the app
DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432 pnpm test:db   # the database
```

## Milestones

1. Shell and feed (done)
2. Profiles, onboarding and directory (done: join flow, role picker, portfolio editor, directory filters)
3. Sharing (done: composer, mock uploads with progress and retry, captions, thumbnails, comments, reactions)
4. Spaces (done: join and leave, four visibility types, Space tabs for activity, about, members and events)
5. The Lab application flow (done: draft-question form, status screen, resubmission, admin review queue with approve, decline and ask for info, decision log)
6. Super-admin tools (done: module switches community-wide and per Space, Space settings with moderators, role list editor, one audit log)
7. Polish, accessibility and performance pass (done: automated axe-core check on every screen and dialog, colour-contrast tests on the design tokens, page titles and focus on page change, reduced-motion fixes, on-demand loading for less-visited screens, deferred animation engine, smaller logo)

Phase 2, milestone 6 (memberships and payments): the Membership card in Settings (upgrade with a trial or a discount code, Manage billing, your referral link), Admin, Billing (connect Stripe by pasting keys, plans and trials, grace period and referral settings, discount codes, Ambassadors), hand-set tiers in Admin, Members, a tier a Space needs in Admin, Spaces, the Ambassador page and referral links (/r/…). In the preview, checkout and the billing portal are demos and nothing is charged; Stripe keys are never kept, only their last 4 characters.

Phase 2, milestone 7 (admin and operations): the Support chat in a pop-up messenger window on every page (the AI helper, labelled AI, answers from the help text; a person can step in), the Help page with Report a bug, the Support inbox for community moderators (/support), Admin, Trash (30 days, restore or delete for good), Admin, Health (errors from members' browsers, backups, the daily upkeep and how long data is kept), Admin, Support (bug reports, the helper's settings and the help text), "Move to trash" for the Super Admin, invite status on Members, before and after in the Audit Log, and the invite link page (/accept-invite). In the preview the helper is a scripted demo and no email is sent.

Phase 2, milestone 8 (community features I): Search (posts, members, Spaces, events, projects, resources and #tags, only what you may see), Saved posts, Actors & Crew (one page with Actors and Crew tabs; Talent and up can be listed, Filmmaker and up can search and get in touch), event RSVPs with places, a waitlist, workshop sign-ups and add-to-calendar links, polls and questions in posts, Space discussions with categories, the Resource library, the Discover page (arranged by the Super Admin), online dots with a "Show when I'm online" switch, and the weekly summary email. In the preview the listings, resources and online dots are sample data and no email is sent.

Phase 2, milestone 9 (community features II): Messages (direct messages kept by each member's "Who can message me", with archive, block and report; a Message button on profiles), the chat dock with Lounge, Messages and Support tabs, project pages with a team and "Ask to join", a separate Challenges page with entries, Casting calls (Filmmaker and up post, Talent and up apply with a reel), the Job board (every job shows its pay; any member applies), Rough Cuts (Filmmaker and up; notes at a time code) and the Screening room (any member submits, a moderator lists it, members vote, the Super Admin gives awards), reported chat messages in the moderation queue, and pictures on Discover (members near you with photo, roles and city; images on open calls, top posts and new Spaces). Films play from YouTube or Vimeo only. In the preview the messages, calls, jobs and films are sample data.

Phase 2, milestone 9b (the AI Community Guide and Live): the guide, an AI member labelled AI everywhere, that welcomes newcomers, introduces members, starts conversations, nudges unanswered questions and sends welcome and check-in emails, only by rules the Super Admin sets in Admin, AI guide (off by default, Claude Haiku, daily and per-member caps, a monthly spend limit) and only as each member allows in Settings; Live in Spaces (a YouTube, Facebook, Twitch, Vimeo or StreamYard player, or a Zoom, Riverside or Google Meet join link, with chat, questions and a "Live now" bar) with replays in the Space's library; and camera Live on Cloudflare Stream Live, with Agora, Zoom or Other (any https link) as alternatives, switched on in Admin, Live. Everything plays inside the page where the provider allows it; links to sites the community doesn't know get a "Join live" button instead of being framed. Meetings add group video in a Space (Zoom's Video SDK), off by default, with a cap on people per meeting. In the preview the guide's work and the sample session are demos, no camera opens, and nothing is sent.

Admin, API keys (Super Admin only): enter the keys for the Claude API, Cloudflare Stream, Agora, Zoom, Resend, OpenAI and Google Gemini and any other tool, kept encrypted on the server and shown only by their last 4 characters, with a Check connection button for each service; Stripe stays in Admin, Billing. In Admin, AI guide the Super Admin picks the AI provider the guide and the support helper share: Claude (default), Google Gemini or OpenAI, with its model and prices under one monthly spend limit. In the preview no key is kept and no AI writes.

Admin, Guides (Super Admin only): make any number of AI guides, each with its own name, bio, instructions, personality (a tone preset plus your words), Spaces (the whole community, all open Spaces, chosen Spaces, or a draft; never the Lab) and switches. The first guide is the default community guide; a second, the engagement guide, starts off. Members visit a guide's profile and chat with it in Messages, within a daily limit and the shared monthly spend limit. In the preview a chat gets a fixed answer and no AI writes.

Roles are also grouped by crew department (Directing, Producing, Writing, Camera, Lighting and grip, Sound, Post, and Art, costume and makeup) for the role picker and directory filters.

## Accessibility and speed checks

- `src/test/a11y.test.tsx` runs axe-core (WCAG 2.2 A/AA and best-practice rules) on every screen, as each kind of account, and on the open dialogs and error states.
- `src/test/contrast.test.ts` checks every text colour against every background in the design tokens (jsdom can't measure contrast), and blocks faded text below the checked level.
- Under the OS "reduce motion" setting, movement is off and looping animations stop.
- First load: about 226 kB of compressed script (down from about 268 kB). The admin, Lab application, profile editor, join flow, events and projects screens load when opened.
