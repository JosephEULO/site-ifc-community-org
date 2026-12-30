# Mentorship (`mentorship`)

Collective+ module 06 (docs/collective-plus/modules/06-mentorship), built as LEARN-003 on Dec 30, 2026. The request
listed mentorship twice (Emerging and Talent); it is one module serving both.

## What it is

Experienced members offer mentoring with their topics, roles and how many mentees they take. **The team approves each new
mentor** before they are listed (the plan's open question; this is the safer default and can be relaxed). A mentee
browses mentors with room, sends a short request, and the mentor accepts or declines. Accepted pairs get a shared
thread (the request note is its first message) and a check-in date that moves on each time they mark "We checked in".
Either side can end the pairing or report it. Moderators see every pairing (names and dates, not messages) and every
report; they can end a pairing and close a report. They can read a pairing's messages only while a report about it is
open, and every such read is in the Audit log ("Read a reported mentorship thread").

## Switch and level

- Switch: `mentorship`, its own **module** (no parent). Starts **off**; a missing row reads off, for the team too.
- Member level: `{ "min": "emerging" }` (Collective+ Emerging and up, so Talent too); below it the page is locked.
- Moderators and the Super Admin manage it, and open pairings, whatever their own level, once the switch row exists.

## Rules it keeps

- Hidden, removed, deleted, AI and hibernated members never appear as mentors, and requests to them are refused.
- A block either way hides the mentor, refuses the request (as "not found", so the block isn't revealed) and stops the
  pair's thread.
- A mentor whose "Who can message me" is "Nobody" gets no requests. Opting in as a mentor counts as accepting requests
  otherwise ("People I share a space with" is not narrowed further).
- A mentee can have three requests waiting at once; a mentor is never paired past the number they take.
- Every team action is in the Audit log (area `mentorship`).

## How it is built

| Part | Where |
|---|---|
| Pages | `/learn/mentors` (`MentorsScreen`), `/learn/mentors/me` (`MyMentoringScreen`, with Be a mentor), `/learn/mentors/pairs/:id` (`PairScreen`), `/learn/mentors/manage` (`ManageScreen`) |
| Calls | `client/api.ts` → `worker/routes.js`, all under `/m/mentorship/` |
| Tables | `mentor_profiles`, `mentorship_requests`, `mentorships`, `mentorship_messages`, `mentorship_reports` (`migrations/0210_mentorship.sql`, block 0210–0219) |
| Words | `i18n/{en,es,fr,pt}.json` (namespace `mod_mentorship`) |
| Tests | `tests/unit`, `tests/ui`, `tests/worker`, `tests/e2e` |

## With everything off

Before its migration runs and while the switch has no row, every route answers 404 `module_off`, for the team too.
Switched off, members get 404 and the data stays.

## Not in this module (needs the integration lead or a decision)

- Reports go to this module's own Manage page, not yet into the site's Moderation queue (moderation.js is shared).
- Check-in reminders are a date on the pairing; a notification or email when it comes due needs the scheduler and
  notifications (shared).
- A "Be a mentor" entry in Settings and a "Mentors" entry in the Level-Up menu group (lead-owned).
- Owner question from the plan: can any member be a mentor, or only ones the team approves. Built as "the team approves".
