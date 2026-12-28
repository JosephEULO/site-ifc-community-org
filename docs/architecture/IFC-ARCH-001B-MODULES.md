# IFC-ARCH — Universal Module Framework

Status: proposed detailed specification for independent review; approved baseline requirements are distinguished from implementation proposals. Implemented source is distinguished from live deployment; no live deployment asserted. Protocol: [DEV v2.0.0](https://github.com/JosephEULO/dev-ai-master-protocol/releases/tag/v2.0.0), commit `72da88dedade12978ba2e8698611b64ba0ee3199`. Source baseline: [Community architecture](IFC-COMMUNITY-ARCHITECTURE.md), [dependency registry](../registry/DEPENDENCY-REGISTRY.md), [feature registry](../registry/MASTER-FEATURE-REGISTRY.md), PR #1 at `d867956c5f4e6b9059b4f900c4f96d551288aa05`.

## Baseline requirements
Modules own domain behavior, records, routes, permissions, lifecycle and extension points. Shared modules are reused in chapter contexts; Core dependencies are mandatory where declared.
## Proposed manifest and lifecycle
Stable ID, component and manifest versions, owner, supported contexts, routes, capabilities, permissions, dependencies, migrations, extension points, tests and status. Module Manager validates graph and permissions before activation. States: proposed, installed, enabled, disabled, retired; state changes audited. Disable preserves records; retirement requires separate review. Required dependency cycles rejected; optional features degrade gracefully; conditional dependencies enforced when enabled.
## Domain catalog
Core services are defined in 001A. Shared modules include Lounge, discovery, Rooms, Events, Indie Crews, Projects, Job Board, Casting Calls, Screening Room, Rough Cuts, Challenges, Festivals and Chapters. Parent programs include Lab and Mentorship. Studio, Indie MDb and Member Card may be ecosystem providers, not automatically native modules. Actual ownership must be reconciled against source.
## Data and interfaces
Resolve immutable context before operations. Domain owner controls writes and schema; other modules use public contracts. SuperAdmin governs availability; delegated administrators narrow instance settings. Central approval required for official chapter projects and challenges.
## Acceptance
- Register and enable a compatible module without modifying unrelated modules.
- Reject incompatible versions, missing required providers and unauthorized context access.
- Disable and re-enable without losing records; dependent consumers identified before change.
- Demonstrate shared Events in two chapter contexts without duplicate records.
## Evidence and gaps
Architecture and example manifests exist; Module Manager implementation, registry IDs, source paths, migration behavior and runtime tests remain unverified.

## Source-pinned reconciliation (2026-12-09)
Implemented means present in source, not deployed or executed. Worker pin `49c29a533a55618716abb31c67064b1b402c9bd8`; UI pin `f81d92d3f97b79c0b136543a70380077cbf13fd6`. DEV v2.0.0 is referenced, not installed (independent review); installation is separate. Approved means owner-approved documentation/policy; Proposed requires implementation review; Unknown means evidence insufficient.
| Capability | Status | Evidence / owner |
|---|---|---|
| Community module switches | Implemented | [src/modules.js](https://github.com/JosephEULO/site-ifc-community-org/blob/49c29a533a55618716abb31c67064b1b402c9bd8/community-app/cloudflare/data/src/modules.js) / Community |
| Chapter module | Implemented | [src/modules/chapters.js](https://github.com/JosephEULO/site-ifc-community-org/blob/49c29a533a55618716abb31c67064b1b402c9bd8/community-app/cloudflare/data/src/modules/chapters.js) / Community |
| Events | Implemented | [src/modules/events.js](https://github.com/JosephEULO/site-ifc-community-org/blob/49c29a533a55618716abb31c67064b1b402c9bd8/community-app/cloudflare/data/src/modules/events.js) / Community |
| Universal Module Manager | Proposed | Community; manifest validation and lifecycle not verified |
| Other catalog modules | Unknown | individual source/ownership audit pending |

Module switch missing defaults vary: general on; comment reactions and chapters off. Proposed registry explicitly declares default per module, preserving existing behavior until approved migration. Module lifecycle states are proposed, not existing schema. Context and Approval contracts: 001A framework.context and framework.approval. Member Card record owner Community; Studio production records and Indie MDb credits proposed authoritative owners; actual cross-app ownership Unknown.

Cross-chapter Events: existing events.space_id is singular ([migrations/0006_full_schema.sql](https://github.com/JosephEULO/site-ifc-community-org/blob/49c29a533a55618716abb31c67064b1b402c9bd8/community-app/cloudflare/data/migrations/0006_full_schema.sql)); chapter Space unique ([migrations/0029_chapters.sql](https://github.com/JosephEULO/site-ifc-community-org/blob/49c29a533a55618716abb31c67064b1b402c9bd8/community-app/cloudflare/data/migrations/0029_chapters.sql)). Proposed additive event_chapter association with unique event/chapter pair, backfill from existing Space, retain original field, dual-read verification, owner approval before migration. Rollback disables association reads and retains new records/export; no destructive drop. MOD-01: one event row visible in two authorized chapters; MOD-02: missing required provider blocks activation; MOD-03: disable/re-enable preserves records; MOD-04: absent switch follows declared legacy default. Tests proposed, not executed.
