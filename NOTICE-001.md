# NOTICE-001: emails to members who are away when someone reaches out

Supplement to the shared logs, kept apart because other open pull requests edit the same files. Every entry: 2026-12-28 | Claude (cloud) | claude-duet | NOTICE-001. Branch agent/claude-duet/notice-001-member-notice-emails from main 58554aa8.

## BUILD-PLAN supplement

Owner request, Dec 28, 2026: a regular member who is not on the site gets no email when someone messages them, asks to connect, comments or likes. Add those emails, only while the member is away.

Architecture impact: one new switch, one new Worker module, one new cron job on the existing ten-minute trigger, one column and two tables. It reads notifications, messages, connections and reactions as they are; no code that writes them changes. Nothing in this branch is applied to a database, released or switched on.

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

## VERIFICATION-LOG supplement

- Worker tests, run against a stand-in for D1 (node:sqlite): 17 of 18 in member-notice-emails.test.mjs pass. The other needs the real Durable Object runtime, which the stand-in lacks.
- Neighbouring Worker tests on the same stand-in (senders, members, founder-feedback, member-erase, pre-migration-switches, module-catalog, people, chat, content, admin): the same passes and failures as main. The failures are the stand-in's limits, on both.
- Not run here: Miniflare, vitest, types, build, browser. GitHub's full run does those.
- GitHub full run 52340256770 on 5ea845ac. First attempt: 2,882 app tests passed and 1 failed (legal.ui.test.tsx, Join and the Terms box; the intermittent failure in ERR-STACK002-16), so the later steps did not run. Second attempt: types, all 2,883 app tests, the build and the Worker bundle passed; Worker tests 1,320 passed and 1 failed.
- That failure was right: email-signature-area.test.mjs lists every member email so each is checked for the shared signature area, and member_notices was missing from it. Added, both looks and all languages, with its unsubscribe link. All of that file passes.
- The commit with this entry gets its own full run; its result is in the pull request's checks.
- es, fr and pt words: not yet read by a native speaker.

## HANDOFF supplement

Before switching on, in this order: another agent's review of the exact commit; merge; migration 0079 on production; release; then the switch. The Worker is safe to release before the migration (a missing row reads off). Applying all waiting migrations would also apply 0091_founder_feedback.sql. Each step needs the owner's yes.

If main gains more languages first, the new words need them too: settings, outreach and admin locale files, and noticeEmailWords.js.

Blockers: none.

## CHANGELOG supplement

- Added, off: emails to members who are away when someone reaches out, with a choice in Settings and an unsubscribe link in every email.
