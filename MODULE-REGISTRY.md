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
- [2026-12-18T11:43:37-05:00 | Claude Code (cloud) | Claude | TEEN-001 | Proposed (plan only, nothing built): module `teen_membership` (rule function teenPolicy, table member_age) with features teen_age_gate, teen_guardian_consent, teen_jurisdiction_rules, teen_safe_messaging, teen_profile_privacy, teen_opportunity_limits, teen_event_safety, teen_data_minimization, young_filmmakers, youth_adult_vetting, safeguarding, teen_turns_18; all off; dependencies and touched modules in community-app/docs/teen-membership/README.md | tests: none yet (TEST-PLAN.md per module)]
