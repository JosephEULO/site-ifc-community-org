# NOTICE-002: each email once, and one more look before sending

Supplement to the shared logs (they are being edited on other branches). Follows NOTICE-001 (pull request #177, merged as ade599b5). Dec 28, 2026. Agent claude-duet, branch `agent/claude-duet/notice-002-send-once`, base ade599b5.

## BUILD-PLAN supplement
Two findings of the independent review of NOTICE-001:
1. (medium, older than NOTICE-001, every outbox email) two overlapping `send-emails` runs could send the same email twice.
2. (low, member notice emails only) whether the member has the site open was asked when the email was queued, not when it was sent.

Not a new module and no new switch: a repair of the outbox every email already uses, and of a job whose switch (`member_notice_emails`) is off. No database change.

## What changed
- `cloudflare/data/src/modules/senders.js`, `runEmailOutbox`: a run takes an email before it makes anything for it (`takeEmail`, one conditional update that only one run can win). The time is written in `email_outbox.sent_at`, which a waiting email did not use, so there is no migration and `status` keeps its four values: every count, cancel and delete that looks for `queued` works as before. An email that has to wait is let go at once. A failed or cancelled email has no `sent_at`. An email whose run died is free after 15 minutes, as in the newsletter and push queues.
- `cloudflare/data/src/modules/noticeEmails.js`, `prepareNoticeEmail`: asks presence again. A member who is on the site now gets no email; the news stays news and can make one after they leave. A tab left open for three hours still counts as away, as when it is queued.

## What this does not promise
If a run dies in the moment between Brevo taking an email and the row being marked, that one email goes out again after 15 minutes. Before, it went out again a minute later. Avoiding it would need Brevo to refuse a repeat.

## VERIFICATION-LOG supplement
- `test/email-outbox-once.test.mjs` (5 tests): overlapping runs, two runs at the same moment, a held email and a dead run, an email that waits, one cancelled on its way. The first four fail on ade599b5.
- `test/member-notice-emails.test.mjs`: one more test, for the site being opened while the email waits. Fails on ade599b5.
- Run locally on a stand-in for the runtime. The full suites run on GitHub, on the exact commit; results are in the pull request.

## ERROR-LOG supplement
- First full run (52359746404, c37f706d): 2,884 app tests, types and build passed; 1,327 of 1,328 Worker tests. The one failure was the guard "every test/*.test.mjs file is listed in scripts.test": the new test file was not in `cloudflare/data/package.json`. Added, so its five tests now run on GitHub too.

## HANDOFF supplement
Waits for: an independent review of the exact commit, then the owner's yes to merge. Release is a separate yes. Goes before the owner turns `member_notice_emails` on. Left for later from the review: findings 2, 4, 5, 6 and 7 (all low).

## CHANGELOG supplement
- Fixed: an email could be sent twice when two sending runs overlapped.
- Changed (switched off): no email about who reached out to a member who has just opened the site.
