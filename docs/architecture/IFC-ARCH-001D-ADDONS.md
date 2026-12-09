# IFC-ARCH — Universal Add-on Framework

Status: proposed detailed specification for independent review; approved baseline requirements are distinguished from implementation proposals. No runtime implementation or deployment asserted. Protocol: [DEV v2.0.0](https://github.com/JosephEULO/dev-ai-master-protocol/releases/tag/v2.0.0), commit `72da88dedade12978ba2e8698611b64ba0ee3199`. Source baseline: [Community architecture](IFC-COMMUNITY-ARCHITECTURE.md), [dependency registry](../registry/DEPENDENCY-REGISTRY.md), [feature registry](../registry/MASTER-FEATURE-REGISTRY.md), PR #1 at `d867956c5f4e6b9059b4f900c4f96d551288aa05`.

## Baseline requirements
Add-ons are independently maintained optional capabilities reusable across supported module contexts. Community Add-on Manager governs approved integration; disabling preserves records.
## Proposed lifecycle and manifest
Stable ID, version, owner, supported host/context types, extension points, permissions, dependencies, configuration schema, migrations, lifecycle hooks and tests. SuperAdmin approves compatibility and platform availability; local administrators configure permitted instances. Install, enable, configure, disable, upgrade and retire are audited. Required dependencies block activation; optional failure leaves host functional.
## Candidate catalog
Location Library, Gear Exchange, Local Partnerships, Volunteer Management, Advanced Analytics, Resource Directory and Chapter Newsletter. Future add-ons use the same contract. No candidate is asserted implemented.
## Data and extension boundaries
Add-on owns its domain records; host associations use immutable context IDs. Reuse identity and authorization; expose provider operations via connector. Host UI extension points include navigation, cards, scoped content and settings. No arbitrary host code injection or direct private-table access.
## Acceptance
- Location Library operates in Chapters and Studio using one provider and context-specific permissions.
- Disable in one context without affecting other consumers or deleting records.
- Reject unsupported host, incompatible dependency and unauthorized configuration.
- Upgrade and rollback preserve data; audit all lifecycle transitions.
## Evidence and gaps
Location Library example manifests exist. Add-on Manager, persistence, extension runtime and cross-context tests require implementation evidence.
