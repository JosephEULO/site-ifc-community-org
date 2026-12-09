# IFC-ARCH — Community Core

Status: proposed detailed specification for independent review; approved baseline requirements are distinguished from implementation proposals. No runtime implementation or deployment asserted. Protocol: [DEV v2.0.0](https://github.com/JosephEULO/dev-ai-master-protocol/releases/tag/v2.0.0), commit `72da88dedade12978ba2e8698611b64ba0ee3199`. Source baseline: [Community architecture](IFC-COMMUNITY-ARCHITECTURE.md), [dependency registry](../registry/DEPENDENCY-REGISTRY.md), [feature registry](../registry/MASTER-FEATURE-REGISTRY.md), PR #1 at `d867956c5f4e6b9059b4f900c4f96d551288aa05`.

## Baseline requirements
Community owns authentication, member identity, profiles, membership, global entitlements and scoped authorization. Community membership has no cost. Independent applications own their domain records. Chapters do not duplicate identities.
## Proposed service boundaries
| Service | Responsibility | Contract |
|---|---|---|
| Identity | Registration, recovery, sessions, SSO | Resolve immutable member ID; revoke sessions |
| Membership | Tiers, status, entitlements | Evaluate effective entitlement |
| Authorization | Global and scoped roles | Deny by default at resource boundary |
| Data/media | Integrity, storage, migrations | Owner-controlled access and retention |
| Communications | Messaging, notifications, email | Preference-aware delivery |
| Activity/scoring | Activity ledger, Spark Score | Versioned scoring and scoped reads |
| Search | Discovery | Filter visibility before returning records |
| Administration | Configuration, registries, audit | Privileged lifecycle operations |
| Platform | Domains, localization, design system, operations, AI | Shared contracts, scoped AI usage and limits |
## Data and security
Proposed logical records: member, session, entitlement, role assignment, context, audit event, activity and media reference. Names are not verified schema. Core services expose typed interfaces; no consumer writes private tables. Cross-domain SSO uses a reviewed secure exchange, not shared cookies across registered domains. Audit privileged changes without storing secrets. Separate development, staging and production before public cutover; preserve invitation pilot data.
## Acceptance
- One identity across chapters and approved ecosystem integrations; revocation and entitlement changes enforced server-side.
- Unauthorized cross-context access rejected, including search and media.
- Scoring is reproducible by version; notification preferences honored.
- Backup restore and migration rehearsal verified in disposable environment; no production cutover without approval.
## Evidence and gaps
Hosting and API relationships mapped in AUDIT-001; service-level source, schemas, SSO, role enforcement, restore proof and provider bindings require pinned verification.
