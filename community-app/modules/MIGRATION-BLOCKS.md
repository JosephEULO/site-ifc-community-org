# Migration blocks (append-only)

Every module gets its own block of ten migration numbers, so two engineers building two modules at the same time can
never pick the same number. The module kit's checker (`pnpm check:modules`, also run by `pnpm build`) fails the build when

- a module's migration is outside the block reserved for it here,
- a module's `module.json` names a different block than this file,
- two migrations anywhere use the same number, or
- a module's migration touches a table that isn't in its own `tables` list (another module's, or the existing site's).

**Rules**

1. Append only. Never change or remove a row, even when a module is dropped: its numbers stay used.
2. New modules start at 0100. Numbers 0001–0099 belong to the site as it was before the kit (the last one used is 0063;
   Wave 0's `beta_rewards` and `plus_dual_checkout` changes, which extend existing site tables, keep using that range).
3. A module that needs more than ten numbers appends a second row with its id and a new block at the end.
4. 9900–9999 are for tests only. They are never copied into `cloudflare/data/migrations/` and never reach a database
   outside the tests.

Blocks reserved on Dec 18, 2026 for every Wave 1–3 module, in the order of the approved plan
(`ecosystem-module-plan.md`, final switch list #4–#29). The next block is the ten numbers after the highest block below 9900 (today: 0390–0399; 0360–0369 and 0370–0379 are reserved on open branches FRES-001 and GUIDE-001). Add new rows at the end. Not a kit block: the `member_actions` switch is an existing-site change and uses site number 0069 (`0069_member_actions.sql`, rule 2).

| Module | Block | Plan # | Reserved by | Date |
|---|---|---|---|---|
| `member_activity_timeline` | 0100–0109 | #4 | KIT-001 | 2026-12-18 |
| `location_library` | 0110–0119 | #5 | KIT-001 | 2026-12-18 |
| `gear_exchange` | 0120–0129 | #6 | KIT-001 | 2026-12-18 |
| `availability_calendar` | 0130–0139 | #7 | KIT-001 | 2026-12-18 |
| `resource_booking` | 0140–0149 | #8 | KIT-001 | 2026-12-18 |
| `collab_matching` | 0150–0159 | #9 | KIT-001 | 2026-12-18 |
| `beginner_matching` | 0160–0169 | #10 | KIT-001 | 2026-12-18 |
| `creative_coffee` | 0170–0179 | #11 | KIT-001 | 2026-12-18 |
| `member_spotlights` | 0180–0189 | #12 | KIT-001 | 2026-12-18 |
| `masterclasses` | 0190–0199 | #13 | KIT-001 | 2026-12-18 |
| `learning_paths` | 0200–0209 | #14 | KIT-001 | 2026-12-18 |
| `mentorship` | 0210–0219 | #15 | KIT-001 | 2026-12-18 |
| `casting_auditions` | 0220–0229 | #16 | KIT-001 | 2026-12-18 |
| `self_tape_upload` | 0230–0239 | #17 | KIT-001 | 2026-12-18 |
| `audition_tracker` | 0240–0249 | #18 | KIT-001 | 2026-12-18 |
| `casting_alerts` | 0250–0259 | #19 | KIT-001 | 2026-12-18 |
| `table_reads` | 0260–0269 | #20 | KIT-001 | 2026-12-18 |
| `resume_builder` | 0270–0279 | #21 | KIT-001 | 2026-12-18 |
| `rough_cuts_advanced` | 0280–0289 | #22 | KIT-001 | 2026-12-18 |
| `project_spaces` | 0290–0299 | #23 | KIT-001 | 2026-12-18 |
| `marketing_kit` | 0300–0309 | #24 | KIT-001 | 2026-12-18 |
| `challenge_benefits` | 0310–0319 | #25 | KIT-001 | 2026-12-18 |
| `catalyst_resources` | 0320–0329 | #26 | KIT-001 | 2026-12-18 |
| `studio_access` | 0330–0339 | #27 | KIT-001 | 2026-12-18 |
| `indiemdb_profile` | 0340–0349 | #28 | KIT-001 | 2026-12-18 |
| `indiemdb_projects` | 0350–0359 | #29 | KIT-001 | 2026-12-18 |
| `example_hello` | 9900–9909 | test-only sample | KIT-001 | 2026-12-18 |
| `beta_to_test` | 0380–0389 | owner request, Dec 29, 2026 (Pilot HQ To test) | PILOT-HQ-001 | 2026-12-29 |
| `beta_admin` | 0390–0399 | build step 8, Pilot desk (Tester of the Phase); block assigned by the integration lead, Dec 30, 2026 | REWARDS-001 | 2026-12-30 |
| `beta_leaderboard_cheers` | 0400–0409 | owner request, Dec 30, 2026 (Pilot HQ Leaderboard cheers; 0390–0399 left for work running at the same time) | PILOT-LB-001 | 2026-12-30 |
| `changelog` | 0410–0419 | owner request, Dec 30, 2026 (public /changelog) | PILOT-CL-001 | 2026-12-30 |
| `changelog_comments` | 0420–0429 | owner request, Dec 30, 2026 (/changelog comments, 👏, Works for me) | PILOT-CL-001 | 2026-12-30 |
| `profile_banner_blend` | 0470–0479 | owner request, Dec 31, 2026 (blended member banner); 0400 to 0469 are used or claimed on open branches | BANNER-001 | 2026-12-31 |
