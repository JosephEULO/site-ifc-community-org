# Build plan template
Created/updated: 2026-12-05 | ChatGPT | GPT-6.2 | initial draft

Status: Pending / In Progress / Completed / Verified / Blocked / Reopened.

## Phase 1 — Foundation
- P1-001: [scope, dependencies, acceptance criteria, owner, status]
## Phase 2 — Core features
- P2-001: [scope, dependencies, acceptance criteria, owner, status]
## Phase 3 — Integration and QA
- P3-001: [scope, dependencies, acceptance criteria, owner, status]
## Phase 4 — Release and maintenance
- P4-001: [scope, dependencies, acceptance criteria, owner, status]

## Revision history
- [timestamp | platform | agent | task | change | reason]

## Architectural impact assessment (per task)
Last revision: 2026-12-06 | ChatGPT | GPT-6.2 | MAES-001 | v2.0.0 template
- Task / affected module IDs / existing functionality to reuse: [actual]
- Interfaces, dependencies, ownership and security changes: [actual or N/A with reason]
- Regression, migration and rollback risks: [actual]
- Tests, documentation and registry updates: [planned]
- Significant change / owner approval reference: [actual or N/A]
- MAES acceptance criteria and exceptions: [specific and testable]

## Operating instructions
Read before selecting work. Add or revise tasks only within approved scope; update at every checkpoint, verification failure and merge. Preserve revision history.
Each task needs unique ID, objective, dependencies, owner, branch, acceptance criteria, test plan, status, evidence links and next action. Pending means unstarted; In Progress means assigned work underway; Completed means builder criteria satisfied; Verified means independent evidence passes; Blocked means a prerequisite is unavailable; Reopened means prior completion failed. Record merge separately; verification does not authorize merge.
Example (illustrative): P2-004 | searchable directory | depends P1-001 | acceptance: filter returns matching records | Pending | owner unassigned.

- FOUNDING-MEMBER-BADGE-001 | Founding Member badge (badge only; Studio-level benefits deferred by owner) | depends: none | owner: Claude Code (cloud) | branch agent/claude-code/founding-member-badge | impact: additive; new switch off by default, new table, new Super Admin route, optional response field; no existing switch default changed | acceptance: badge shows only with the switch on for members created before 2027-01-01T05:00:00Z; hidden when off and for later members; Super Admin grant/revoke audited; switch in both Super Admin areas | status: Completed (awaiting independent verification) | evidence: BUILD-LOG.md entry 2026-12-17T15:55:14-05:00
- CODE-OF-CONDUCT-001 | Community Code of Conduct agreement gate + Super Admin welcome funnel (counts only) | depends: none | owner: Claude Code (cloud) | branch agent/claude-code/code-of-conduct | impact: additive; new switch code_of_conduct off by default, new table conduct_agreements, new member routes and one Super Admin read route; app shell wraps pages in WelcomeGate (no effect while off); no existing switch default changed | acceptance: off changes nothing; on, every signed-in member without an agreement to the current version is sent to read and agree, then returned; version bump asks again; Super Admin sees counts per version and the funnel; switch in both Super Admin areas | status: Completed (awaiting independent verification) | evidence: BUILD-LOG.md entry 2026-12-17T17:08:44-05:00
- PROFILE-REQUIRED-001 | Required profile completion (photo, name and place, roles, bio; cover optional) | depends: CODE-OF-CONDUCT-001 (stacked branch) | owner: Claude Code (cloud) | branch agent/claude-code/profile-required | impact: additive; new switch profile_required off by default, no new table; POST /onboarding/step refuses skip of required steps only while on; WelcomeGate sends members missing a required part to /welcome; funnel's completed-profile count now uses profile fields | acceptance: off changes nothing; on, required steps can't be skipped (server and preview), cover can; existing members missing a part are sent to finish it after the Code of Conduct; switch in both Super Admin areas | status: Completed (awaiting independent verification) | evidence: BUILD-LOG.md entry 2026-12-17T17:24:24-05:00
- FEEDBACK-FORMS-001 | Report a bug upgrade (categories, severity, files) + Suggest a feature board + staff triage | depends: PROFILE-REQUIRED-001 (stacked branch) | owner: Claude Code (cloud) | branch agent/claude-code/feedback-forms | impact: additive; new switches bug_report_v2 (under report_bug) and feature_suggestions, both off; new columns on bug_reports, new tables feature_suggestions, feature_votes, feedback_files; new private media bucket feedback-files; Fixed status change now notifies the reporter while bug_report_v2 is on | acceptance: off changes nothing; on, members file categorized bugs with up to 5 screenshots/files, post and upvote ideas (not their own); team triages both, each audited; reporters/authors notified when fixed/planned/done; switches in both Super Admin areas | status: Completed (awaiting independent verification) | evidence: BUILD-LOG.md entry 2026-12-17T18:04:51-05:00
- BETA-BUILDER-001 | Beta Builder scorecard: points ledger for reviewed feedback, levels, rewards (badge, perks, N months on the member-chosen reward path (Emerging, Talent, Creator, Talent + Creator; no Studio) pending Super Admin approval, 12 months at most), participation points (posts, helping others, best answers, RSVPs, check-ins; daily caps), Top Builders, Super Admin leaderboard/adjust | depends: FEEDBACK-FORMS-001 (stacked branch) | owner: Claude Code (cloud) | branch agent/claude-code/beta-builder | impact: additive; new switch beta_builder_scorecard off by default; new tables builder_points, builder_rewards, builder_prefs; three new badge ids; feedback.js calls the scorecard hooks (no effect while off); no billing code touched | acceptance: off records nothing; on, points only after staff review per the owner's rules with daily cap and per-idea upvote cap; reversals keep history; adjust and reverse need a reason and are audited; free time stays pending until the Super Admin decides (audited) and never changes billing; members can leave Top Builders; switch in both Super Admin areas | status: Completed (awaiting independent verification) | evidence: BUILD-LOG.md entry 2026-12-17T18:28:15-05:00
- GUIDED-TOUR-001 | Guided tour (section by section, incl. Report a bug / Suggest a feature and Beta Builder points) + link descriptions on hover/focus/press-and-hold, member toggles in Settings | depends: BETA-BUILDER-001 (stacked branch) | owner: Claude Code (cloud) | branch agent/claude-code/guided-tour | impact: additive; new switches guided_tour and link_hints off by default; new table member_tour; menu items get data-tour and aria-describedby only while link_hints is on | acceptance: off shows nothing; on, the tour starts once after the welcome gate, resumes, can be skipped, replayed from Help and turned off in Settings; keyboard and screen reader usable; link descriptions on hover, focus and press-and-hold, off in Settings; switches in both Super Admin areas | status: Completed (awaiting independent verification) | evidence: BUILD-LOG.md entry 2026-12-18T00:55:00-05:00
