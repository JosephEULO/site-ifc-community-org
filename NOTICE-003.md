# NOTICE-003: one email that can't be made never stops the others

Supplement to the shared logs (they are being edited on other branches, #179 among them). Follows NOTICE-002 (pull request #178, merged as 20920145 on the owner's yes after an independent review of 12cb4953). Dec 28, 2026. Agent claude-duet, branch `agent/claude-duet/notice-003-queue-keeps-moving`, base 20920145. Works to DEV protocol 3.0.0.

## BUILD-PLAN supplement
Finding 3 of the independent review of NOTICE-002, older than both: in `runEmailOutbox`, an email whose content could not be made (for example a weekly summary with broken data) ended the whole run. It was the oldest again a minute later, so every email behind it waited for as long as it stayed broken. The owner asked for this fix before the member notice emails go live.

Architecture impact: one function in the `senders` module of the data Worker. No new module, switch, dependency, setting or public contract, and no database change. A repair of the outbox every email already uses, so it has no switch of its own.

## What changed
`cloudflare/data/src/modules/senders.js`, `runEmailOutbox`:
- An email that can't be made no longer ends the run. The ones behind it go out in the same run.
- It is tried again every 15 minutes and is not in the way in between (it stays taken, the way NOTICE-002 made).
- It is marked failed only when it is over 12 hours old and could not be made the last time either. Site health already counts failed emails and tells the Super Admin.
- Why not failed at once: the same step reads the database, which can fail to answer for a moment, and a mistake of ours could break many emails at once. Neither should lose anybody's invite.
- Emails about who reached out keep their own rule: dropped at once, and their news can make a new email four hours later.

## What this does not change
- When the email company itself says to wait (it is down, its day is full, the key is wrong), the run still stops and everything waits. That is on purpose.
- An email that waits because the database did not answer now waits up to 15 minutes, not one.
- Still open from the review of NOTICE-002, all low: the database failing right after the email company accepts can repeat one email; letting an email go does not check that this run still holds it; with presence down, a notice email still goes.

## VERIFICATION-LOG supplement
- `test/email-outbox-once.test.mjs`, five more tests: a broken email in front of good ones, more broken ones than a run takes, one that is repaired, when one is given up, and the database not answering for one email. All five fail on 20920145.
- Run locally on a stand-in for the runtime, which can't run the tests that catch outgoing mail; those run on GitHub. The full suites run there on the exact commit; results are in the pull request.

## HANDOFF supplement
Waits for: an independent review of the exact commit, then the owner's yes to merge. The database change (0079), the release and the switch `member_notice_emails` are each a separate yes. Nothing here changes the live site, so CURRENT-STATUS.md is not touched. #166 and #151 also edit `senders.js`, in other places.

## CHANGELOG supplement
- Fixed: one email that could not be made stopped every email behind it.

## Update, Dec 29, 2026
2026-12-29T22:00:00Z | Claude Duet | claude-duet | branch `agent/claude-duet/notice-003-queue-keeps-moving` | NOTICE-003. The owner said yes to finishing this fix before January 1 (member_notice_emails went on today).
- Brought up to date with main (783a419, DEV protocol 3.2.0) by a merge; no conflicts, `senders.js` had not changed on main.
- Finished: the address lookup is a database read too, and it ran outside the guarded step, so a moment's database trouble there still ended the run. It now sits inside it: that one email waits 15 minutes like one that can't be made, and the rest go.
- One more test in `test/email-outbox-once.test.mjs`: the database not answering while one address is looked up. It fails without this change and passes with it. All 11 tests in that file pass locally (Miniflare), and the full data Worker suite was run locally; results are in the pull request.
- Not done here: no BUILD-LOG, plan or handoff edits beyond this supplement (other branches edit them), no memory sync (no vault reachable from this session). Still waits for an independent review of the exact commit and the owner's yes to merge. Nothing is released and CURRENT-STATUS.md is not touched.
