# Module registry template

Created/updated: 2026-12-06 | ChatGPT | GPT-6.2 | MAES-001 | v2.0.0 template

Project: site-ifc-community-org
Baseline reviewed commit: 3ccf888746a2bc46785aeb0ee22f122c37d3e16e (registry not yet populated from code)

Populate from code inspection; proposed entries must be labeled Proposed. Status: Proposed / Implemented / Deprecated / Unknown. Verification status is recorded separately with evidence; never infer tests passed.

| Stable ID | Module / responsibility | Source path | Owner | Public interfaces | Dependencies | Data ownership / access | Status | Tests / evidence | Known gaps |
|---|---|---|---|---|---|---|---|---|---|
| [ID] | [purpose] | [path] | [owner] | [contract] | [IDs] | [owned data and access rules] | [status] | [paths/results] | [gaps] |

## Dependency and integration notes
- [module ID -> module ID | interface | reason | compatibility requirements]

## Revisions
- [ISO 8601 timestamp with timezone | platform | agent | task | change | evidence]
- [2026-12-17T15:55:14-05:00 | Claude Code (cloud) | Claude | FOUNDING-MEMBER-BADGE-001 | Proposed: feature switch founding_member_badge under core_profiles (no gate); source community-app/cloudflare/data/src/modules/foundingMember.js, community-app/src/core/foundingMember/, community-app/src/features/badges/FoundingMemberBadge.tsx; owns table founding_member_overrides; interface POST /admin/founding-member (Super Admin) and optional founding_member field on full profiles and member cards | tests: cloudflare/data/test/founding-member-badge.test.mjs, src/core/foundingMember/foundingMember.test.ts, src/features/badges/foundingMember.ui.test.tsx]
- [2026-12-17T17:08:44-05:00 | Claude Code (cloud) | Claude | CODE-OF-CONDUCT-001 | Proposed: module switch code_of_conduct (group signin, no gate); source community-app/cloudflare/data/src/modules/conduct.js, community-app/src/core/conduct/, community-app/src/features/conduct/, community-app/src/features/welcome/; owns table conduct_agreements; interface GET /conduct/status, POST /conduct/agree (member), GET /admin/welcome-funnel (Super Admin, counts only) | tests: cloudflare/data/test/code-of-conduct.test.mjs, src/core/modules/welcomeModules.test.ts, src/features/conduct/conduct.ui.test.tsx]
- [2026-12-17T17:24:24-05:00 | Claude Code (cloud) | Claude | PROFILE-REQUIRED-001 | Proposed: feature switch profile_required under core_profiles (group you, no gate); source community-app/cloudflare/data/src/modules/profileRequired.js, community-app/src/core/profileRequired/; no table; interface: POST /onboarding/step refuses skip of required steps while on | tests: cloudflare/data/test/profile-required.test.mjs, src/core/modules/welcomeModules.test.ts, src/features/welcome/profileRequired.ui.test.tsx]
- [2026-12-17T18:04:51-05:00 | Claude Code (cloud) | Claude | FEEDBACK-FORMS-001 | Proposed: feature switch bug_report_v2 under report_bug (group you) and module switch feature_suggestions (group you, no gate); source community-app/cloudflare/data/src/modules/feedback.js, community-app/src/core/feedback/, community-app/src/features/feedback/; owns tables feature_suggestions, feature_votes, feedback_files and the bug_reports triage columns; interface POST/GET /feedback/bugs, POST /feedback/bugs/:id/triage, GET/POST /suggestions, POST /suggestions/:id/vote|status|triage | tests: cloudflare/data/test/feedback-forms.test.mjs, cloudflare/media/test/dataMode.test.ts, src/core/modules/welcomeModules.test.ts, src/features/feedback/feedback.ui.test.tsx]
- [2026-12-17T18:28:15-05:00 | Claude Code (cloud) | Claude | BETA-BUILDER-001 | Proposed: module switch beta_builder_scorecard (group you, no gate); source community-app/cloudflare/data/src/modules/builder.js, community-app/src/core/builder/, community-app/src/features/builder/; owns tables builder_points, builder_rewards, builder_prefs; writes member_badges (beta_tester, beta_builder, founding_builder); interface GET /builder/me, PUT /builder/me/prefs, GET /builder/top, GET /admin/builder, POST /admin/builder/adjust, POST /admin/builder/entries/:id/reverse, GET /admin/builder/:profileId/entries, POST /admin/builder/rewards/:id | tests: cloudflare/data/test/beta-builder.test.mjs, src/core/builder/builderRules.test.ts, src/core/modules/welcomeModules.test.ts, src/features/builder/builder.ui.test.tsx]
