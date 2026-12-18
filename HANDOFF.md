# Handoff template
Created/updated: 2026-12-05 | ChatGPT | GPT-6.2 | initial draft

Current branch/commit or PR: [actual]
Active task and owner: [actual]
Last checkpoint: [actual]
Completed/unverified work: [actual]
Open errors/blockers: [actual]
Next authorized task: [actual]
Environment and test instructions: [actual]

## Revision history
- [timestamp | platform | agent | summary]

## Modular architecture handoff
Template revision: 2026-12-06 | ChatGPT | GPT-6.2 | MAES-001 | v2.0.0 template
Affected module IDs and registry status: [actual]
Interface/dependency/data changes and approvals: [actual]
Architecture verification completed/pending: [evidence]
Open architecture debt, exceptions and next steps: [actual]

## Operating instructions
Read before resuming work; update at each checkpoint, interruption and ownership transfer. Keep current summary accurate and append dated revision history. Record exact remote branch and last confirmed commit/PR, active task, owner, completed versus unverified work, dirty local state if known, blockers, dependencies, setup/test commands, next authorized action and approval needed. Never include secrets. Receiving agent verifies remote state and obtains authorized ownership before editing.
Example (illustrative): P2-004 | branch [actual] | tests pending | next agent must run integration tests; do not merge.

## Protocol installation 2026-12-16T11:30:32-05:00
- [2026-12-16T11:30:32-05:00 | Claude Code (cloud) | Claude | model not recorded | PROTOCOL-INSTALL-001 | Done] Seeded DEV AI Master Protocol v2.0.0 records from JosephEULO/dev-ai-master-protocol@8de6737848197aa4c1cbb7e9d2f377f2cecdb181, master-only sections removed. Added: AGENTS.md MODULAR-ARCHITECTURE-STANDARD.md ARCHITECTURE.md MODULE-REGISTRY.md BUILD-PLAN.md BUILD-LOG.md ERROR-LOG.md VERIFICATION-LOG.md HANDOFF.md CHANGELOG.md PARKING-LOT.md FEATURE-WISHLIST.md PROTOCOL-VERSION. Preserved unchanged: none. Documentation only; no application code changed; no build or tests run (none apply to this change). Branch agent/claude-code/protocol-v2-install from main@3ccf888746a2bc46785aeb0ee22f122c37d3e16e. Next: populate ARCHITECTURE.md, MODULE-REGISTRY.md and BUILD-PLAN.md from the actual code; independent review; owner merge approval.

## Founding Member badge 2026-12-17T15:55:14-05:00
- [2026-12-17T15:55:14-05:00 | Claude Code (cloud) | Claude | FOUNDING-MEMBER-BADGE-001] Branch agent/claude-code/founding-member-badge (from main@a4515e4), PR opened against main, not merged. Completed: switch founding_member_badge (off), migration 0052 (not applied anywhere), worker route POST /admin/founding-member (Super Admin, audited), badge UI on profile and member cards, Staff-menu grant/revoke, docs and tests. Unverified: independent review; real-browser check of the badge layout on phone widths. Blockers: none. Deferred: Studio-level benefits for Founding Members. Next authorized action: independent reviewer verifies; owner approves merge; apply migration 0052 at deploy; owner turns the switch on in either Super Admin area. Tests: cd community-app/cloudflare/data && npm test; cd community-app && npx -y pnpm@9 test / typecheck / check:i18n / build / build:superadmin.

## Code of Conduct agreement 2026-12-17T17:08:44-05:00
- [2026-12-17T17:08:44-05:00 | Claude Code (cloud) | Claude | CODE-OF-CONDUCT-001] Branch agent/claude-code/code-of-conduct (from main@3adccf0), PR opened against main, not merged. First of a stacked series (B profile_required, C bug_report_v2 + feature_suggestions, D beta_builder_scorecard, E guided_tour + link_hints); merge in order. Completed: switch code_of_conduct (off), migration 0053 (not applied anywhere), worker routes, agreement gate, public page, footer/Help links, Super Admin Welcome flow tab (counts only), docs and tests. Unverified: independent review; real-browser check at phone widths; owner approval of the Code's wording. Blockers: none. Deferred: server-side refusal of writes for members who haven't agreed. Next authorized action: reviewer verifies; owner approves wording and merge; apply migration 0053 at deploy; owner turns the switch on. Tests: cd community-app/cloudflare/data && npm test; cd community-app && npx -y pnpm@9 test / typecheck / check:i18n / build / build:superadmin.

## Required profile 2026-12-17T17:24:24-05:00
- [2026-12-17T17:24:24-05:00 | Claude Code (cloud) | Claude | PROFILE-REQUIRED-001] Branch agent/claude-code/profile-required, stacked on agent/claude-code/code-of-conduct; PR against main, not merged; merge after the Code of Conduct PR. Completed: switch profile_required (off), migration 0054 (not applied), server-side skip refusal for required steps, gate to /welcome for missing parts, setup page without Skip for required steps, docs and tests. Unverified: independent review; real-browser check at phone widths. Deferred: refusing other writes for incomplete profiles on the server. Next authorized action: reviewer verifies; owner approves merge; apply migration 0054 at deploy; owner turns the switch on.

## Report a bug upgrade and Suggest a feature 2026-12-17T18:04:51-05:00
- [2026-12-17T18:04:51-05:00 | Claude Code (cloud) | Claude | FEEDBACK-FORMS-001] Branch agent/claude-code/feedback-forms, stacked on agent/claude-code/profile-required; PR against main, not merged; merge after #89 and #90. Completed: switches bug_report_v2 and feature_suggestions (off), migration 0055 (not applied), worker routes, media feedback-files bucket, upgraded form, ideas board, staff triage page, notifications, docs and tests. Unverified: independent review; real-browser check at phone widths; real uploads against the media service (tests use the local worker). Deploy note: feedback-files is a folder in the existing media R2 bucket (no new binding) and, like the other private file buckets, is open only when the media service runs with MEDIA_AUTH=data. Next authorized action: reviewer verifies; owner approves merge; apply migration 0055 at deploy; owner turns the switches on.

## Beta Builder scorecard 2026-12-17T18:28:15-05:00
- [2026-12-17T18:28:15-05:00 | Claude Code (cloud) | Claude | BETA-BUILDER-001] Branch agent/claude-code/beta-builder, stacked on agent/claude-code/feedback-forms; PR against main, not merged; merge after #89, #90, #91. Completed: switch beta_builder_scorecard (off), migration 0056 (not applied), ledger and rules, levels and rewards, member scorecard, Top Builders, Super Admin panel, docs and tests. Unverified: independent review; real-browser check at phone widths; the owner hasn't confirmed the perk names or the reward lengths (1, 3 and 8 months are placeholders in LEVELS; the member chooses the reward path: Emerging, Talent, Creator or Talent + Creator, never Studio; how each path maps to a billing tier when time is applied by hand is the owner's call), nor the participation points and daily caps (PARTICIPATION). Deferred: applying approved free time (manual by design); adjusting points for a member who has none yet (the panel lists members with entries). Next authorized action: reviewer verifies; owner confirms the reward table and merge; apply migration 0056 at deploy; owner turns the switch on.
- [2026-12-18T02:34:59-05:00 | Claude Code (cloud) | Claude | BETA-POINTS-001] Branch claude/beta-points-ledger, stacked on agent/claude-code/account-hibernation (#95); PR against main, not merged; merge after #89–#95. Completed: switch beta_points (off), migration 0059 (not applied anywhere), rules, multipliers, phases and bug bashes (API only), tests and docs. Unverified: independent review; the To test, checked-fix and finished-phase points are defined but only earn once To test (step 4) and the changelog (step 6) exist; the Super Admin page for phases and bug bashes comes in step 8.

## Guided tour and link descriptions 2026-12-18T00:55:00-05:00
- [2026-12-18T00:55:00-05:00 | Claude Code (cloud) | Claude | GUIDED-TOUR-001] Branch agent/claude-code/guided-tour, stacked on agent/claude-code/beta-builder; PR against main, not merged; merge after #89, #90, #91, #92. Completed: switches guided_tour and link_hints (off), migration 0057 (not applied), tour, link descriptions, Settings toggles, Replay on Help, docs and tests. Unverified: independent review; real-browser check at phone widths (spotlight placement, press-and-hold on touch). Next authorized action: reviewer verifies; owner reviews the tour wording and merge; apply migration 0057 at deploy; owner turns the switches on.

## Account hibernation 2026-12-18T01:20:00-05:00
- [2026-12-18T01:20:00-05:00 | Claude Code (cloud) | Claude | ACCOUNT-HIBERNATION-001] Branch agent/claude-code/account-hibernation, stacked on agent/claude-code/guided-tour; PR against main, not merged; merge after #89 to the guided tour PR. Completed: switch account_hibernation (off), migration 0058 (not applied), activity recording, warn-then-hibernate job, hiding in directory/search/profile pages/Top Builders/event attendee faces, wake on sign-in, Super Admin panel (exempt, wake; audited), email and notification in 4 languages, docs and tests. Unverified: independent review; real-browser check; the email's look in mail clients. Owner to confirm: 60 days and 7 days. Not hidden yet: names on existing posts and comments, messages, Rooms member lists and other places that list people. Next authorized action: reviewer verifies; apply migration 0058 at deploy before or with the worker (actor.js reads seen_on only once the column exists); owner turns the switch on.
