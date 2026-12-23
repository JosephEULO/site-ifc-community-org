# Support Guide (`support_guide`)

## What it is

The first guide on the ifc member support team. It answers help questions about the collective and the community site
from a knowledge base the owner approves, says so when it has no answer, and hands anything serious to a person. Every
question and everything it did goes into its log. For now only the Super Admin can open it, even with the switch on.

## Switch and level

- Switch: `support_guide`, in Admin › Modules and the Super Admin site. Starts **off**; a missing row reads off, and then
  the routes are closed to everyone.
- With the switch off, the app shows its "switched off" page to everyone, the Super Admin included. To test it in the app
  the owner turns it on; every other member is then still refused by the data service and told it isn't open yet.
- Parent: none. Member level: `module.json` `level`.

## How it answers

1. `worker/crisis.js`, before anything else and with no AI: when someone may be thinking of ending their life, or is in
   serious distress, the guide always says the same fixed words. They refer to 988 (US and Canada), findahelpline.com
   (everywhere else) and local emergency services. No advice. Direct words are
   patterns; hints get a score from small fixed word weights (`worker/crisisWeights.js`, learned by `crisis/train.mjs`
   from example messages an AI wrote). When it isn't sure, the lines go under the normal reply, and the "I don't have an
   answer" reply always has them. The file is made for every guide to share. Check the lines at their sites once a year.
   When it is shown, `worker/routes.js` alerts every Super Admin (the owner, Dec 23, 2026: "Alert me"): a notification that
   opens the log, a push for whoever turned push on, and an email to each one's own address (30 a day at most; the
   notification always comes). The alert never holds what was written. The reply then says the community director was
   alerted, only once the alert is saved. If saving fails, the person still gets the crisis words, without that line. Two
   within two minutes make one push, and two notifications.
2. `worker/handoff.js`: fixed rules. Safety, complaints about a person, legal, money, and "I want a person" get fixed words and go to the log as waiting for a person.
3. `worker/match.js`: keyword search over the answers. No close match means it says it doesn't know.
4. `worker/reply.js`: the saved answer goes out word for word, or in warmer words from Cloudflare Workers AI when the keys
   are set (`cloudflare/data/src/guideAi.js`, 100 a day at most). The AI's words are checked; if a check fails, or the AI
   fails, the saved answer goes out instead.

| Part | Where |
|---|---|
| Pages | `ui/` (Try it, Answers, Log) |
| Calls | `client/` → `worker/routes.js`, all under `/m/support-guide/`, Super Admin only |
| Tables | `migrations/0370_support_guide.sql`: `support_guide_answers`, `support_guide_log` |
| First answers | `answers/en.json` (32 drafts, each with the public page it came from). `node modules/support_guide/answers/make-migration.mjs` writes them into the migration |
| Words | `i18n/` (es, fr, pt are drafts; the guide itself reads English only) |
| Crisis examples | `crisis/`: what the check learned from, and the exam it never learns from. No member's words, ever |
| Tests | `tests/worker`, `tests/e2e` (data service), `tests/ui`, `tests/unit` (Vitest) |

A module uses the app only through `@/core/public` and the data service only through `cloudflare/data/src/public.js`.

## With everything off

Before the migration runs and while the switch is off, nothing new is queried and nothing changes for anyone.

## Before members can use it

None of this is built. The routes stay Super Admin only until all of it is.

- The answers are approved, and members' questions read approved answers only (today drafts are used too, so they can be tested).
- The other hand-offs (safety, complaints and so on) really alert a person. Today only the crisis reply does; the rest go to
  the top of the log.
- A person who works in crisis support reviews the crisis words and the check. Every example it was tested on was written by
  an AI, in English; in other languages it knows only a few direct phrases (es, fr, pt), and the words themselves are English.
- Members are told that chats are saved, who reads them and for how long, before they write; the log knows who asked,
  or the owner is alerted and can't tell who needs help; and account deletion
  covers it (`MEMBER_LINKS`).
- The guide remembers the message before. Today each question stands alone.
- A decision on languages other than English.

To use AI at all, the owner sets `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_AI_TOKEN` on the data Worker himself.

## Protocol

DEV Master Protocol v2.0.0, task GUIDE-001: impact assessment in BUILD-PLAN.md; BUILD-LOG, CHANGELOG, HANDOFF,
VERIFICATION-LOG and MODULE-REGISTRY entries; independent review before merge.
