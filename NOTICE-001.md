# NOTICE-001: emails to members who are away when someone reaches out

Supplement to the shared logs, kept apart because other open pull requests edit the same files. Every entry: 2026-12-28 | Claude (cloud) | claude-duet | NOTICE-001. Branch agent/claude-duet/notice-001-member-notice-emails from main 58554aa8.

## BUILD-PLAN supplement

Owner request, Dec 28, 2026: a regular member who is not on the site gets no email when someone messages them, asks to connect, comments or likes. Add those emails, only while the member is away.

Architecture impact: one new switch, one new Worker module, one new cron job on the existing ten-minute trigger, one column, two tables and two indexes on notifications. It reads notifications, messages, connections and reactions as they are; no code that writes them changes. Nothing in this branch is applied to a database, released or switched on.

- One email gathers everything a member has not seen. Reason: a post that takes off must never become a pile of emails.
- First email after 15 minutes unseen; at least four hours between two; at most three in 24 hours; likes alone at most once a day. Reason: a message is worth a prompt email, a like can wait.
- Away means: unseen, and no page of the site open (the presence object). A page left open stops holding it after three hours.
- Everything is checked again in the minute an email is sent. Read, blocked, taken down or switched off since: cancelled.
- Only real people, on both sides. Never an AI guide, demo, deleted, hibernated or suspended account, and never across a block.
- Names and fixed words only. Never the text of a message or of another member's comment. A short piece of the member's own post may appear.
- It pauses while 100 or fewer of the day's emails are left, so sign-in codes always have room.
- Left out: accepted connection requests, room posts, @everyone and events. They were not asked for.

## MODULE-REGISTRY supplement

- member_notice_emails "Emails when someone reaches out": feature, everyday group, under core_profiles, no gate. Starts off; a missing row reads off. Seeded by 0079_member_notice_emails.sql. In both Super Admin areas. Member setting: account_settings.email_notices (all, no_likes, off; starts at all, or off for members who had turned the weekly summary off). Files: cloudflare/data/src/modules/noticeEmails.js and noticeEmailWords.js; hooks in senders.js, presence.js, members.js, modules.js, moduleGate.js, admin.js, memberLinks.js; app: SettingsPage, NoticeUnsubscribePage, settingsStore, outreach API.
- senders (existing): new job notice-emails on the ten-minute trigger; new template member_notices on the updates sender.
- presence (existing): an internal question, who has a page open. Never answered to a page or a visitor.

## BUILD-LOG supplement

- main 0aad28dc (pull request 169) merged in without conflicts; recovery point ea9b3f16.
- Built: migration, Worker module, words in en, es, fr and pt, Settings choice, stop page, tests.
- The switch catalog copy (moduleCatalog.js) was edited by hand to match, because the app's packages were not installed. catalog.sync.test.ts checks it.

## ERROR-LOG supplement

A fresh reviewing agent, started by the building session, read 328e27f2 and asked for changes. Fixed, each with a test:

- A member who never opened an old message got no email when the same person wrote again, because the site makes one notification for each unread stretch. Messages are now read from the conversations. The same person writing again, still unread, makes an email at most once a day.
- A display name such as "ht*tps://..." could become a live link. Names are now cleaned before and after addresses are taken out, and bare addresses are broken up.
- A deleted newest notification gives its number to the next one, which then counted as told. Both the number and the time must now match.
- Saving any setting from an old tab could undo an unsubscribe. The choice is sent only when the member just picked it.
- Also: at most 20 emails queued in a run (was 50); the day's room counts every email Brevo took and those waiting; the four hours count from the sending; an email that can't be made no longer stops the others; film feedback taken down since is left out; an index for the job's query.

A second fresh agent read b9ede112, confirmed three of the four and found smaller gaps. Fixed, each with a test: nested marks could still rebuild an address in a name; private notes on a rough cut no longer made an email; somebody's first message could count as a repeat; a message marked read in the bell, archived or deleted for oneself still made one; the day's room left the newsletter out; an email that can't be made is tried again after four hours, not every ten minutes; news younger than five seconds waits for the next look, so nothing half saved is missed.

Known and left: two overlapping send-emails runs can send the same row twice. That is older than this branch and affects every email; it needs its own task. Each retry of an email adds one unsubscribe token, so that a link in any copy that did arrive works; they go after 400 days.

## VERIFICATION-LOG supplement

- Worker tests, run against a stand-in for D1 (node:sqlite): 17 of 18 in member-notice-emails.test.mjs pass. The other needs the real Durable Object runtime, which the stand-in lacks.
- Neighbouring Worker tests on the same stand-in (senders, members, founder-feedback, member-erase, pre-migration-switches, module-catalog, people, chat, content, admin): the same passes and failures as main. The failures are the stand-in's limits, on both.
- Not run here: Miniflare, vitest, types, build, browser. GitHub's full run does those.
- GitHub full run 52340256770 on 5ea845ac. First attempt: 2,882 app tests passed and 1 failed (legal.ui.test.tsx, Join and the Terms box; the intermittent failure in ERR-STACK002-16), so the later steps did not run. Second attempt: types, all 2,883 app tests, the build and the Worker bundle passed; Worker tests 1,320 passed and 1 failed.
- That failure was right: email-signature-area.test.mjs lists every member email so each is checked for the shared signature area, and member_notices was missing from it. Added, both looks and all languages, with its unsubscribe link. All of that file passes.
- GitHub full run 52346081343 on 328e27f2: types, 2,883 app tests, the build and 1,321 Worker tests passed.
- After both reviews' fixes, on the stand-in: 23 of 24 in member-notice-emails.test.mjs pass (the other needs the real runtime), neighbours as before. Each commit after 328e27f2 needs its own full run and review; the results are in the pull request's checks.
- es, fr and pt words: not yet read by a native speaker.

## HANDOFF supplement

Before switching on, in this order: another agent's review of the exact commit; merge; migration 0079 on production; release; then the switch. The Worker is safe to release before the migration (a missing row reads off). Applying all waiting migrations would also apply 0091_founder_feedback.sql. Each step needs the owner's yes.

If main gains more languages first, the new words need them too: settings, outreach and admin locale files, and noticeEmailWords.js.

Blockers: none.

## CHANGELOG supplement

- Added, off: emails to members who are away when someone reaches out, with a choice in Settings and an unsubscribe link in every email.
