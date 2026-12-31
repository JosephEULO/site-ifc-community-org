# ACTORS-APP-001: the Actors Studio as a connected app, switched off

Supplement to the shared logs. BUILD-LOG.md and CURRENT-STATUS.md have one editor during the Dec 30 builds (LOGKEEP-001), so this task keeps its records here. Agent claude-duet, branch `agent/claude-duet/actors-studio-sign-in-o1desl`, base 160aa287. Works to DEV protocol 3.2.0.

## BUILD-PLAN supplement
- [2026-12-30T12:12:11-05:00 | Claude Duet | Anthropic cloud session | ACTORS-APP-001 | In review] Members sign in to Line Learner, the first tool of the Actors Studio, with their community account. Owner's request, Dec 30, 2026: prepare the change; nothing goes live until he says so.
- Architecture impact: one more entry in the existing satellite app list, one more switch in the module catalog. No new module, route, dependency, setting or database change. The community stays the one home of accounts; the Actors Studio is a separate app in its own repository.
- Rollback: switch off, or revert the pull request. Nothing is stored except the switch's own row, once someone flips it.

- [2026-12-30T22:57:18-05:00 | Claude Duet | Anthropic cloud session | ACTORS-APP-001 | In review] The owner chose the web address, Dec 30, 2026: `actorsstudio.theindiefilmcollective.org`. Added on this branch after merging main (d15de252). The choice covers the address only.

## Update, Dec 30, 2026, evening: the web address is in
- Added in the same change to the app's `origins`, production's `ALLOWED_ORIGINS`, `REAL_SITES` in the origins test, and both `RESERVED_SUBDOMAINS` lists. Staging does not get it. The switch's description names the address, in the four languages.
- `ALLOWED_ORIGINS` is a setting, not a switch: it reaches the live service with the next release after a merge, even while the app is off. While the app is off, every call from the address is refused with `app_off`.
- The address itself is not made by this change. Creating it in Cloudflare and publishing the app there are separate steps, each with its own yes.
- The database's own rule for chapter names (migration 0029) keeps its older list, so the name is blocked by the app and the data service, not by the table. Changing that would need a migration.
- Tests: refused with no saved setting, answered once on, refused again off, a test copy's address still gets nothing, and no chapter can take the name.
- Merging main had one conflict, in `MODULES_OFF_BY_DEFAULT`: both `app_actors_studio` and main's `beta_rewards` are kept.
- Checked locally with no packages installed: `test/origins-config.test.mjs`, 8 of 8 passed; the module kit check, 0 problems; the generated catalog compared with the app's words. The rest runs on GitHub; the results for the exact commit are in the pull request.

The sections below were written before the address was chosen. Where they say no address is added, this update replaces them.

## What changed
- `cloudflare/data/src/apps.js`: the app `app_actors_studio` (key `actors_studio`). Its server and phone apps name themselves with `X-IFC-App: actors_studio`.
- It really starts off. The four older apps read as on when they have no saved setting, and the data service used that rule for every app. An app now reads its catalog default (`appSwitchOn` in `modules.js`), so the older four behave as before.
- The first time it is switched on is recorded in the changes list. Without this, that first change would have counted as no change and left no record (`modules/admin.js`).
- The switch is in Admin > Modules and in the Super Admin site's catalog, in the four languages, named "Actors Studio app". Its description says it is not the Studio site and not the Actors' Studio Room.
- Tests: off with no saved setting, on, off again, who may switch it, the record, and that an app's web address and production's list always change together.

## What this does not do
- **No web address is added.** Sign-in from the web version can't work until the owner chooses one. The phone apps and the app's own server need only the switch.
- An address in production's `ALLOWED_ORIGINS` may call the whole data service as whoever is signed in there, be a return address after Google, Facebook or Apple, connect to who's online, upload through the media service, and count as a known site for the "I'm human" check. It does not get passkeys (`PASSKEY_ORIGINS`), and it can't read another site's session. That is why only real addresses go in and a test copy's stays out (audit M1; two tests enforce it).
- To add the address: `origins` in `apps.js`, production's `ALLOWED_ORIGINS` in `wrangler.jsonc`, `REAL_SITES` in `test/origins-config.test.mjs`, and the name in both `RESERVED_SUBDOMAINS` lists so no chapter can take it.

## VERIFICATION-LOG supplement
- Run locally on Node's own test runner, with no packages installed: `test/origins-config.test.mjs`, 8 of 8 passed; the module kit check, 0 problems; the switch read for all five apps with no row, on and off; the generated catalog compared with the app's words.
- Not run locally: everything that needs the app's packages. Those run on GitHub; the results for the exact commit are in the pull request.
- Not done: independent review; a look at the switch in a browser; a native speaker's read of the Spanish, French and Portuguese lines.

## HANDOFF supplement
- Waits for: the owner's choice of a web address, an independent review of the exact commit, then his yes to merge. After that the release and switching it on are each a separate yes. No migration.
- Overlap: other open pull requests also add lines to the generated `moduleCatalog.js`, and some to `adminStore.ts`, `groups.ts`, `hierarchy.ts` and the admin words. Whichever merges second keeps both sides and runs `pnpm gen:modules`. #166 (15 languages) will need this switch's two lines in its new languages.
- No memory sync or vault read was done in this session. The plan and log comparison found nothing in this task's scope.

## CHANGELOG supplement
- Added: the Actors Studio as a connected app, with its own switch, off.

## Merge record, Dec 31, 2026
- Merged to main at `7267a23d` (07:17 UTC, 2:17 AM ET) from the reviewed commit `35cf09fd`, on the owner's yes to the merge only. The merged content is identical to the reviewer's trial merge with `df1ca502`.
- Separate review: passed. Whole data worker suite 1,414 of 1,414 on `35cf09fd` and 1,422 of 1,422 on the trial merge (reported by the reviewer thread).
- GitHub on `7267a23d`, [run 52922277091](https://github.com/JosephEULO/site-ifc-community-org/actions/runs/52922277091): types pass, 3,003 app tests pass, 239 browser tests pass, 5 fail. The same 5 failed on main before this change: member-levels-editor at 390 px, pilot-hq To test on computer and phone, kindness-cards-split and kindness-code-v2 on a phone. The run stops there, so the build, the bundle and the data worker suite did not run in it. CodeQL passes.
- Live service, read at 07:38 UTC: still the deployment of `df1ca502`. No deploy ran after the merge. The switch has no saved setting, so it is off. No DNS record exists for the address.
- Not done: a look at the switch in a browser; a native speaker's read of the Spanish, French and Portuguese lines.

### Handoff
- Next, each with the owner's own yes: the production release, switching the app on, creating the address in Cloudflare, and the Actors Studio's own server and publishing. No migration.
- The address is not to be created or published at before the coordinator confirms that the community side is ready for it.
- The switch lets in every member. There is no list for a few chosen members.
- The 5 failing browser tests need their own fix; until then every full run stops before the data worker suite.
