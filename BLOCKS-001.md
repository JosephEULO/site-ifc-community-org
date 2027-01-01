# BLOCKS-001: members by id can leave out blocked members

Records for this task, kept in one file because other open pull requests edit the shared logs (as BANNER-001 does).
Owner's ask, Dec 31, 2026: build the change the audition app asked for. His yes covers the build and a pull
request. Merge and release each need their own yes.

## BUILD-PLAN supplement: scope and impact

- [2026-12-31T20:47:38-05:00 | Claude Duet | Anthropic cloud session | model not recorded | BLOCKS-001 | Completed, awaiting independent review] Branch agent/claude-duet/blocks-001-hide-blocked-lookup-7r19it from main bb860402.
- **What it does.** POST /members/by-ids takes an optional `hide_blocked: true`. The answer then leaves out every member who has a block with the signed-in member, whoever made it. Nothing in the answer mentions blocks: a member left out looks the same as an id that doesn't exist.
- **Without the field** (or with any value but `true`) the query and the answer are what they were.
- **Nobody signed in.** With the field, a visitor gets 401 `sign_in_needed` and an ended session gets 401 `session_expired`, the words every members-only route uses. There is no member whose blocks could be checked, and the whole list would be the wrong answer to this question. Without the field visitors read the cards as before.
- **No switch of its own.** No page of this app sends the field, so nothing a member sees changes when this is released. The feature that uses it has its own switch in the audition app. A second switch here could only disagree with that one.
- Not in scope: sending the field from this app, GET /blocks, the member list (/members/find), rate limits.
- Affected: `membersByIds` in community-app/cloudflare/data/src/modules/members.js. The block check is the both-directions rule `blockedBetween` uses (chat.js, people.js), put inside the query so a list of 500 still takes the same number of reads; both halves use the table's primary key.
- No migration, dependency, setting or new wording. Rollback: revert the commit.
- Other open work: pull requests 240 and 233 also change members.js, in other functions (`profilePage`; the import list and `exportData`).

## MODULE-REGISTRY supplement

- [2026-12-31T20:47:38-05:00 | Claude Duet | Anthropic cloud session | BLOCKS-001 | Proposed] accounts: POST /members/by-ids gains the optional request field `hide_blocked` (boolean, `true` only). Response shape unchanged. Reads member_blocks. Consumer: the audition app's service, with the member's own session.

## BUILD-LOG supplement

- [2026-12-31T20:47:38-05:00 | Claude Duet | Anthropic cloud session | model not recorded | BLOCKS-001 | Completed] The field and two tests in test/members.test.mjs: a block in each direction, no block, somebody else's block, the field left out or not `true`, a block and an unknown id answered alike, a visitor, an ended session, a block taken back, and a list longer than one batch of 90.
- Run in the building session, without installing anything: the real Worker code and all migrations on Node's built-in SQLite in place of Miniflare. members.test.mjs 19 of 19; view-as, chat, people, security, account-hibernation and test-list-complete all pass. Five deliberate breaks of the new lines each made a new test fail. member-actions and maintenance can't run fully that way (they fail the same without this change). This is not Cloudflare's runtime: GitHub's checks on the pull request are the real run.

## HANDOFF supplement

- [2026-12-31T20:47:38-05:00 | Claude Duet | Anthropic cloud session | BLOCKS-001 | Ready for independent review] Next: another agent reviews the exact commit, then the owner's yes to merge and his yes to release. After the release, the audition app can rely on the field. Blockers: none.
