# Pilot emails (`beta_emails`)

Made with `pnpm new:module` for BETA-EMAILS-001 (docs/beta/BETA-PROGRAM.md build step 9; owner Dec 30, 2026: "Start
building"). The site says "Pilot" wherever people read it (PILOT-001); ids keep "beta".

## What it is

Admin › Pilot emails (`/admin/beta-emails`), for the Super Admin only: every email of the pilot program as a **draft**
to read, change and approve. 21 emails, each with proposed words written from the email plan:

| Group | Emails |
|---|---|
| Founding Members | 2 Your front door · 3 Find your people · 4 How to earn Collective+ · 5 Show us your work · 6 A note from Joseph · 7 The pilot begins (Jan 1) |
| When something happens (both groups) | A You earned points · B You reached a new step · C We miss you · D You reached a new community level |
| Pilot Members (sign up from Jan 1) | B0 You're on the waitlist · B1 Your invite · B2 Welcome · B3 How testing works · B4 First To test items · B5 How to earn Collective+ · B6 A note from Joseph · B7 Phase results |
| Phase starts (everyone) | P2 Mobile (Feb 1) · P3 Tablet (Mar 15) · P4 Release candidate (Apr 5) |

Email 0 (the website's sign-up confirmation) and email 1 (the invite, with its own wording editor and the WhatsApp link)
are not here and are not changed. The plan's email B ("new level") is split in two, as the plan asked: B is a Pilot
points step (a month of Collective+), D is a community level (recognition only).

**Nothing here sends an email.** There is no send route, approving words only records that they are approved, and no
job reads them. Sending is a later step; it must use `approvedBetaWording()` so an email with no approved version never
goes.

## Switch and level

- Switch: `beta_emails`, a feature under Onboarding, in Admin › Modules and the Super Admin site. Starts **off**; a
  missing row reads off. Every route answers 404 while it or Onboarding is off, the Super Admin included (read strictly
  in the handlers, as moduleGate lets the team through switched-off modules).
- Level: `community` in module.json, but the routes refuse anyone who isn't the Super Admin (403) and the page shows
  Not found to them.

## How it is built

| Part | Where |
|---|---|
| Page | `ui/Screen.tsx` (path `admin/beta-emails`): the list by group, each email's preview in a sandboxed frame, plain text, Approve, Save as draft, history with Show and Restore |
| Calls | `client/api.ts` → `/m/beta-emails`, `/email`, `/preview`, `/save`, `/approve`, `/restore` in `worker/routes.js` |
| Words | `worker/words.js`: the proposed words, groups, placeholders, footer reasons, sample values |
| Storage | No tables of its own and no migration: versions are rows of the site's `email_wording_versions` (migration 0073, already on production), under the template name `beta:<id>`, so they never mix with the invite's (`1`) or the onboarding series ids |
| Layout | The branded email layout, signature and footer, through `cloudflare/data/src/public.js` (`brandedEmail`, `emailSignature`, `signatureAreaOptions`, drawing only) |
| Screen words | `i18n/{en,es,fr,pt}.json` (namespace `mod_beta_emails`); es, fr and pt are drafts for a native speaker's review. The emails themselves are in English, like the site's other emails |
| Tests | `tests/unit`, `tests/ui` (Vitest), `tests/worker`, `tests/e2e` (the real Worker) |

## The words

Same editable parts and checks as the invite's wording editor: subject, heading (a `*word*` is gold), greeting (keeps
`{{first_name}}`), body (`1.` steps, `-` bullets, a `*line*` heading), button words, small print. No links can be
typed; the WhatsApp and Kindness Code links are placeholders whose addresses come from the Worker settings
`WHATSAPP_FOUNDING_URL` and `WHATSAPP_BETA_URL` (never the code or the database). The screen warns when a used link isn't
set. Each email's button goes to a fixed page (B1's to the join link made at send time). Every save, approval and
restore is audited with ids, versions and field names, never the words.

## With everything off

Nothing: every route answers 404, the page isn't mounted, no table is read, and nothing is ever sent.

## Protocol

DEV Master Protocol 3.2.0. BUILD-LOG.md and CURRENT-STATUS.md are kept by the build log keeper; this PR records its
plan in BUILD-PLAN.md and its handoff in HANDOFF.md.
