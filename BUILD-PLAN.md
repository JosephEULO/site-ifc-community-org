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

- TEEN-001 | Teen (13-17) Membership Workflow: plan only (Phase 1) | depends: none (build PRs later depend on #89 Code of Conduct and #98 invite-only join landing first, or are rebased onto them) | owner: Claude Code (cloud), coordinated by the IFC AI DEV Primary Coordinator | branch agent/claude-code/teen-001-membership-plan | acceptance: community-app/docs/teen-membership/ holds README.md (overview, text workflow diagram, module list, build order, touched modules, redundancies), LEGAL-REVIEW.md, and 13 module folders each with BUILD-PLAN.md and TEST-PLAN.md; no application code changed; beta stays 18+ | status: Completed (awaiting independent review) | evidence: BUILD-LOG.md entry 2026-12-18T11:43:37-05:00
  - Architectural impact assessment (2026-12-18T11:43:37-05:00 | Claude Code (cloud) | Claude): affected modules (later build PRs, not this one): auth/accounts.js sign-up, onboarding, invite-only join (PR #98), chat.js messages and Lounge, spaces, events, listings/projects/agreements, profiles/members/search/front site, notify/email/senders/outreach, guides, moderation/audit, scheduler, Admin › Modules. This PR: documentation only, no interface, dependency, data or security change. Proposed design: new module `teen_membership` (off) with 12 child features (off); one shared rule function `teenPolicy` so no module re-implements teen rules (avoids duplicated business rules, MAES §2); fail-closed teen limits and a switch interlock so a toggle can never loosen a teen's limits (MAES §3); new tables member_age, guardian_requests, consent_records, teen_place_rules, event_guardian_confirmations, youth_vetting, safeguarding_cases/notes, teen_launch_checklist (owned by the teen module). Significant architecture change: yes for the later build (new cross-module contract `teenPolicy`, new data ownership); covered by the coordinator brief's standing build authorization, every PR still needs independent review and owner-approved merge; turning any switch on needs the owner and, for `teen_membership`, a lawyer's sign-off. Regression/rollback: docs only now; each build PR is additive behind an off switch and rolls back by leaving it off.
  - Owner decisions (2026-12-18T19:26:43-05:00 | Claude Code (cloud) | Claude, asked one at a time): program name Filmmaker Incubator; DOB for new members only; no parent dashboard at launch; Collective+ same as adults, guardian pays (pending LEGAL-REVIEW F5); safeguarding lead = owner for now, deputy needed; background checks status-only, provider later. Owner also approved starting Phase 2 build now.
