# Audrey, Support Guide (`support_guide`)

## What it is

The first guide on the tifc member support team, named Audrey by the owner (Dec 31, 2026). It answers help questions about the collective and the community site
from a knowledge base the owner approves, says so when it has no answer, and hands anything serious to a person. Every
question and everything it did goes into its log. For now only the Super Admin can open it, even with the switch on.

## Switch and level

- Switch: `support_guide`, in Admin › Modules and the Super Admin site. Starts **off**; a missing row reads off, and then
  the routes are closed to everyone.
- Once the row exists, the Super Admin's own calls to the data service work with the switch off too, as in every kit module;
  every member gets 404.
- With the switch off, the app shows its "switched off" page to everyone, the Super Admin included. To test it in the app
  the owner turns it on; every other member is then still refused by the data service and told it isn't open yet.
- Parent: none. Member level: `module.json` `level`.

## How it answers

1. `worker/crisis.js`, before anything else and with no AI: when someone may be thinking of ending their life, or is in
   serious distress, the guide always says the same fixed words. They refer to 988 (US and Canada), findahelpline.com
   (everywhere else) and local emergency services. No advice. Direct words are
   patterns; hints get a score from small fixed word weights (`worker/crisisWeights.js`, learned by `crisis/train.mjs`
   from example messages an AI wrote). When it isn't sure, the lines go under the normal reply, and the "I don't have an
   answer" reply always has them. A message that may hint at a crisis also waits in the log for a person. The file is made for every guide to share. Check the lines at their sites once a year.
   When it is shown, `worker/routes.js` alerts every Super Admin (the owner, Dec 23, 2026: "Alert me"): a notification that
   opens the log, a push for whoever turned push on, and an email to each one's own address (30 a day at most; the
   notification always comes). The alert never holds what was written. The reply then says an alert was sent,
   only once it is saved. The log shows whether the email went (it is tried twice). The same words again within two minutes
   alert once. If saving fails, or the message is too long, the person still gets the crisis words. If the whole site's data
   service is down, the page itself shows the lines under the error.
2. `worker/handoff.js`: fixed rules. When someone may be hurt or in danger now (an accident, a threat, a weapon), the emergency number comes first. Safety, complaints about a person, legal, money, and "I want a person" get fixed words and go to the log as waiting for a person.
3. `worker/match.js`: keyword search over the answers. No close match means it says it doesn't know.
4. `worker/reply.js`: the saved answer goes out word for word, or in warmer words from Cloudflare Workers AI when the keys
   are set (`cloudflare/data/src/guideAi.js`, 100 a day at most). The AI must say which answer it used, and its words are checked against
   that one (numbers, links, addresses, and that most of its words come from it); if a check fails, or the AI fails or takes
   longer than 8 seconds, the saved answer goes out instead.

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
- The AI's wording stays off for members until a person has read a good number of its replies. The checks stop made-up
  links, numbers, names and claims, but an unkind or wrong sentence made of the answer's own words can still pass.
  Until then members get the saved answers word for word.
- A repeat alert is judged for each member, not only by the words.
- The guide remembers the message before. Today each question stands alone.
- A decision on languages other than English.
- Migration 0370 runs before the switch goes on; without its tables the answers and the log fail.
- "Who are you?" beside something else, last gaps (VERIFICATION-LOG.md, Dec 31, 2026): a reply that couldn't be saved doesn't say
  she is an AI; "my friend got shot are you a real person", with no comma, gets the safety words, not the emergency ones; and
  after "are you a bot or a human?" the words "or a human?" stay in what is read, so about a quarter of the crisis hints get
  the 988 lines and wait in the log but don't alert anyone. In other languages the question isn't recognised.

To use AI at all, the owner sets `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_AI_TOKEN` on the data Worker himself.

## Protocol

DEV Master Protocol v2.0.0, task GUIDE-001: impact assessment in BUILD-PLAN.md; BUILD-LOG, CHANGELOG, HANDOFF,
VERIFICATION-LOG and MODULE-REGISTRY entries; independent review before merge.
