# Error log template (append only)
Created/updated: 2026-12-05 | ChatGPT | GPT-6.2 | initial draft

- [timestamp | platform | agent | error ID | task ID] Severity; affected files; reproduction; expected/actual behavior; evidence; status; proposed fix.
- [timestamp | platform | agent | error ID] Resolution; regression tests; independent verification; remaining risks.

## Operating instructions
Read open defects before work; append on discovery, attempted fix, regression or resolution. Assign stable error ID and linked task; record severity, environment, affected files, reproduction, expected/actual result, sanitized evidence, impact, owner and next action. Keep unresolved defects visible. Append resolution with fix reference, regression evidence and independent verification; never erase original failure.
Example (illustrative): ERR-004 | P2-004 | high | search returns unauthorized records | open | block release pending access-control fix.
- [2026-12-18T18:20:28-05:00 | Claude Code (cloud) | Claude | model not recorded | FRONT-DOOR-003 | ERR-FD3-001 | FRONT-DOOR-003] Low; community-app/cloudflare/data/test/invitation-card.test.mjs, src/modules/onboarding.js; reproduction: `node --test test/invitation-card.test.mjs`; expected the archive, resend, bulk-invite and no-migration tests to pass with admin_card_v2 on; actual 404 module_off, because the test database has Onboarding off (catalog default) and the routes check the gate, while the list's in-query flag did not (so the list and routes could disagree with Onboarding off). Status: fixed in c38ca119 (test turns Onboarding on; list flag multiplied by the onboarding row; new assertion that Onboarding off gives 404 and no v2 fields).
- [2026-12-18T18:20:28-05:00 | Claude Code (cloud) | Claude | model not recorded | FRONT-DOOR-003 | ERR-FD3-001] Resolution: c38ca119. Regression: invitation-card.test.mjs 10/10 alone; cloudflare/data full suite 989/989. Independent verification pending. Separately observed, not fixed here (files not changed by this branch): under the full vitest run, modulesViews.ui.test.tsx, pictures.test.tsx and reportBug.ui.test.tsx can time out or miss an element; each passes alone.
