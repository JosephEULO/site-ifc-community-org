# IFC-ARCH — Universal Module Framework

Status: proposed detailed specification for independent review; approved baseline requirements are distinguished from implementation proposals. No runtime implementation or deployment asserted. Protocol: [DEV v2.0.0](https://github.com/JosephEULO/dev-ai-master-protocol/releases/tag/v2.0.0), commit `72da88dedade12978ba2e8698611b64ba0ee3199`. Source baseline: [Community architecture](IFC-COMMUNITY-ARCHITECTURE.md), [dependency registry](../registry/DEPENDENCY-REGISTRY.md), [feature registry](../registry/MASTER-FEATURE-REGISTRY.md), PR #1 at `d867956c5f4e6b9059b4f900c4f96d551288aa05`.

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
