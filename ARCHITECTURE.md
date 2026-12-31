# Architecture template
Created/updated: 2026-12-05 | ChatGPT | GPT-6.2 | initial draft

Project: [name]
Stack, modules, data model, authentication, integrations, deployment, environments, security, build/test commands: [inspect and document]

## Decisions and revisions
- [timestamp | platform | agent | decision | rationale]

- [2026-12-18T22:55:00-05:00 | Claude Code (cloud) | Claude | model not recorded | STACK-002 | A switch seeded off by its own migration (0053–0063) reads a missing row as off everywhere, and moduleGate closes that module's routes to everyone while the row is missing | The Worker can deploy before its migration runs; this keeps it from reading tables or columns that do not exist yet (never a 500), and changes nothing once the migration has run. Older switches keep moduleOn's missing-row-means-on rule.]

## Modular architecture (MAES)
Last revision: 2026-12-06 | ChatGPT | GPT-6.2 | MAES-001 | v2.0.0 template
- Architecture style and rationale: [actual]
- Module boundaries and dependency direction: [link MODULE-REGISTRY.md]
- Public interfaces, integration contracts and data ownership: [actual]
- Shared services, provider adapters, security boundaries and feature flags: [actual or N/A]
- Architecture checks and known debt: [evidence, prioritized tasks]
- Approved exceptions: [scope, rationale, risk, owner approval reference, review date/remediation task]

## Operating instructions
Read before every task; update when verified architecture changes or new evidence corrects it. Inspect manifests, configuration and source; distinguish observed facts from proposed designs. Never record secret values.
## Required sections
- Purpose, scope, owner, repository and protocol source version/commit.
- Stack and versions; entry points and directory map; module boundaries and data flows.
- Data stores, schema and migrations; authentication and authorization; privacy and security boundaries.
- External integrations, environment variable names (not values), environments, hosting and deployment dependencies.
- Actual setup/build/lint/test commands, CI and operational constraints; evidence paths and unresolved questions.
Append dated decision records with alternatives, rationale, impact and owner approval where required.
Example (illustrative): Database: unknown pending manifest inspection; proposed migration requires owner approval.

- [2026-12-18T19:08:21-05:00 | Claude Code (cloud) | Claude | KIT-001 decision: every new module lives in community-app/modules/<id>/ with module.json (validated against manifest.schema.json), its own ui/client/worker/migrations/i18n/tests, and reaches the app only through src/core/public.ts and cloudflare/data/src/public.js; generated files (*.generated.*) are the only code outside a module that imports it; migrations use reserved 10-number blocks (modules/MIGRATION-BLOCKS.md) | rationale: modules built independently by separate engineers without touching shared files or colliding on migration numbers; alternatives (hand-edited registries, one shared migration sequence) rejected because they make parallel module work conflict]

- 2026-12-28T09:20:56-05:00 | Codex desktop | OpenAI Codex | ROLL-210 | DEV protocol 2.1.0 from owner-controlled private protocol source, revision bf2063cf2c9f9dda3e1016834d2cbff44211990f. Authorized agents read six procedures, six checklists and four forms at this pin via authenticated Git. No runtime architecture changes.
- 2026-12-29T03:15:00Z | Claude Duet | Anthropic cloud session | ROLL-300 | DEV protocol 3.0.0 from https://github.com/JosephEULO/dev-ai-master-protocol/tree/966cd98dfe56a1eeae1b34350840e04f8aaac3b9 (merged PR #39; no release tag yet). No runtime architecture changes.
- 2026-12-29T00:14:07-05:00 | Claude Duet | Anthropic cloud session | ROLL-320 | DEV protocol 3.2.0 from https://github.com/JosephEULO/dev-ai-master-protocol/tree/9c3daca4553fb25f9d8695731c9c2980e7369349 (merged PR #43; no release tag yet), upgraded from 3.0.0 through 3.1.0. Install date: December 29, 2026 (Eastern Time). This is now the pinned source. No runtime architecture changes.
