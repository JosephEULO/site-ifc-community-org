# IFC-ARCH — Universal Add-on Framework

Status: proposed detailed specification for independent review; approved baseline requirements are distinguished from implementation proposals. Implemented source is distinguished from live deployment; no live deployment asserted. Protocol: [DEV v2.0.0](https://github.com/JosephEULO/dev-ai-master-protocol/releases/tag/v2.0.0), commit `72da88dedade12978ba2e8698611b64ba0ee3199`. Source baseline: [Community architecture](IFC-COMMUNITY-ARCHITECTURE.md), [dependency registry](../registry/DEPENDENCY-REGISTRY.md), [feature registry](../registry/MASTER-FEATURE-REGISTRY.md), PR #1 at `d867956c5f4e6b9059b4f900c4f96d551288aa05`.

## Baseline requirements
Add-ons are independently maintained optional capabilities reusable across supported module contexts. Community Add-on Manager governs approved integration; disabling preserves records.
## Proposed lifecycle and manifest
Stable ID, version, owner, supported host/context types, extension points, permissions, dependencies, configuration schema, migrations, lifecycle hooks and tests. SuperAdmin approves compatibility and platform availability; local administrators configure permitted instances. Install, enable, configure, disable, upgrade and retire are audited. Required dependencies block activation; optional failure leaves host functional.
## Candidate catalog
Location Library, Gear Exchange, Local Partnerships, Volunteer Management, Advanced Analytics, Resource Directory and Chapter Newsletter. Future add-ons use the same contract. Resource Library already exists; other candidates remain proposed.
## Data and extension boundaries
Add-on owns its domain records; host associations use immutable context IDs. Reuse identity and authorization; expose provider operations via connector. Host UI extension points include navigation, cards, scoped content and settings. No arbitrary host code injection or direct private-table access.
## Acceptance
- Location Library operates in Chapters and Studio using one provider and context-specific permissions.
- Disable in one context without affecting other consumers or deleting records.
- Reject unsupported host, incompatible dependency and unauthorized configuration.
- Upgrade and rollback preserve data; audit all lifecycle transitions.
## Evidence and gaps
Location Library example manifests exist. Add-on Manager, persistence, extension runtime and cross-context tests require implementation evidence.

## Source-pinned reconciliation (2026-12-09)
Implemented means present in source, not deployed or executed. Worker pin `49c29a533a55618716abb31c67064b1b402c9bd8`; UI pin `f81d92d3f97b79c0b136543a70380077cbf13fd6`. DEV v2.0.0 is referenced, not installed (independent review); installation is separate. Approved means owner-approved documentation/policy; Proposed requires implementation review; Unknown means evidence insufficient.
| Capability | Status | Evidence / owner |
|---|---|---|
| Resource Library | Implemented | [src/modules/resources.js](https://github.com/JosephEULO/site-ifc-community-org/blob/49c29a533a55618716abb31c67064b1b402c9bd8/community-app/cloudflare/data/src/modules/resources.js); [src/modules/chapters.js](https://github.com/JosephEULO/site-ifc-community-org/blob/49c29a533a55618716abb31c67064b1b402c9bd8/community-app/cloudflare/data/src/modules/chapters.js) / Community |
| Resource Directory extension | Proposed | reuse existing Resource Library; classification as optional add-on requires owner approval |
| Location Library, Gear Exchange, Local Partnerships, Volunteer Management, Advanced Analytics, Chapter Newsletter | Proposed | owner/implementation Unknown pending review |
| Add-on Manager | Proposed | Community; implementation Unknown |

Existing Resource Library is a native shared module, not a missing feature. Do not duplicate its records; proposed directory extension uses its public interface. ADD-01: disabling extension preserves library records; ADD-02: unsupported host denied; ADD-03: context-scoped location search denies unrelated user; ADD-04: rollback preserves data. Tests proposed.
