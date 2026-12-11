# IFC-ARCH — Community Core

Status: proposed detailed specification for independent review; approved baseline requirements are distinguished from implementation proposals. Implemented source is distinguished from live deployment; no live deployment asserted. Protocol: [DEV v2.0.0](https://github.com/JosephEULO/dev-ai-master-protocol/releases/tag/v2.0.0), commit `72da88dedade12978ba2e8698611b64ba0ee3199`. Source baseline: [Community architecture](IFC-COMMUNITY-ARCHITECTURE.md), [dependency registry](../registry/DEPENDENCY-REGISTRY.md), [feature registry](../registry/MASTER-FEATURE-REGISTRY.md), PR #1 at `d867956c5f4e6b9059b4f900c4f96d551288aa05`.

## Baseline requirements
Community owns authentication, member identity, profiles, membership, global entitlements and scoped authorization. The Community tier has no membership charge; paid tiers are separate. Independent applications own their domain records. Chapters do not duplicate identities.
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

## Source-pinned reconciliation (2026-12-09)
Implemented means present in source, not deployed or executed. Worker pin `49c29a533a55618716abb31c67064b1b402c9bd8`; UI pin `f81d92d3f97b79c0b136543a70380077cbf13fd6`. DEV v2.0.0 is referenced, not installed (independent review); installation is separate. Approved means owner-approved documentation/policy; Proposed requires implementation review; Unknown means evidence insufficient.
| Capability | Status | Evidence / owner |
|---|---|---|
| Identity/session | Implemented | [src/actor.js](https://github.com/JosephEULO/site-ifc-community-org/blob/49c29a533a55618716abb31c67064b1b402c9bd8/community-app/cloudflare/data/src/actor.js) / Community |
| Roles, audit, switches | Implemented | [migrations/0001_core.sql](https://github.com/JosephEULO/site-ifc-community-org/blob/49c29a533a55618716abb31c67064b1b402c9bd8/community-app/cloudflare/data/migrations/0001_core.sql) / Community |
| Membership and Stripe integration | Implemented | [src/modules/billing.js](https://github.com/JosephEULO/site-ifc-community-org/blob/49c29a533a55618716abb31c67064b1b402c9bd8/community-app/cloudflare/data/src/modules/billing.js); [migrations/0006_full_schema.sql](https://github.com/JosephEULO/site-ifc-community-org/blob/49c29a533a55618716abb31c67064b1b402c9bd8/community-app/cloudflare/data/migrations/0006_full_schema.sql) / Community; connection and live plans Unknown |
| Member SparkScore | Implemented | [src/modules/extras.js](https://github.com/JosephEULO/site-ifc-community-org/blob/49c29a533a55618716abb31c67064b1b402c9bd8/community-app/cloudflare/data/src/modules/extras.js) / Community; private 90-day score |
| Chapter scoring | Proposed | Community; no chapter model verified |
| Security and governance | Approved | Core owns authorization, audit, retention, incident response; runtime completeness Unknown |
| Integration infrastructure | Approved | Core owns connector registration, credential boundaries, delivery and health; runtime completeness Unknown |
| Member Card | Approved ownership target | Community owns member card identity/record; external card app is consumer; implementation ownership Unknown |
| Data/media, communications, search, administration, platform | Approved | Community; detailed source coverage Unknown pending audit |

Community tier has no membership charge; paid tiers and Stripe integration exist in source, not necessarily enabled. Production records belong to Studio, credits to Indie MDb as proposed authoritative ownership; Community owns identity and member cards. Existing Studio UI does not establish production record ownership.

### framework.context (Proposed)
Typed immutable IDs: community, chapter, space, project, crew; context reference is {type,id}. Resolve trusted host alias or explicit route to authoritative ID, validate parent association, then authenticated actor and resource scope; conflicting host/route fails closed. Preview selection is not authorization. Operations resolve(ref), authorize(actor,action,resource,context), listAssociations(resource); return typed not-found/forbidden/conflict without leaking private data. Community owns context registry; domain owners own records and associations. Audit privileged changes with actor, context, resource, decision, timestamp. CTX-01: conflicting host/route denies; CTX-02: unrelated member cannot read private chapter resource; CTX-03: rename preserves ID.

### framework.approval (Proposed)
Community governance owns approval requests, domain owner owns resource. Request {id,resourceType,resourceId,context,revision,submitter,state}; submit, requestChanges, approve, reject, publish, withdraw. Draft → chapter review → submitted → changes requested or approved/rejected → published or withdrawn. Only SuperAdmin approves official chapter projects/challenges; material revision invalidates prior approval; publication atomically checks approved revision and authorization. Append actor, time, reason, revision and transition; notify submitter. Existing event approval is not proof of universal framework. APR-01: unapproved publication denied; APR-02: non-SuperAdmin approval denied; APR-03: material revision requires reapproval.

Acceptance CORE-01: valid session resolves member; revoked token denied. CORE-02: cross-context search/media denied. CORE-03: disabled Stripe returns unavailable without exposing secrets. CORE-04: disposable restore preserves records; not run.

### Required capability index (proposed contracts)
core.authentication and core.identity → Identity; core.membership → Membership; core.permissions → Authorization; core.data → Data/media; core.configuration → Administration; framework.modules → 001B manifest/lifecycle; framework.connectors → 001C contract; framework.addons → 001D lifecycle; framework.context and framework.approval → named sections above. core.spark-score is conditional (001C). Existing switch-based Chapters is not dependent on unimplemented managers; this manifest describes target architecture only.

## Round 3 source authority and environment isolation — 2026-12-10
Independent Claude report 14:55Z, owner supplied: Worker backend/schema authority run/d1-staging-deploy @ 49c29a533a55618716abb31c67064b1b402c9bd8; UI and chapter host routing authority feature/rough-cuts-insight @ f81d92d3f97b79c0b136543a70380077cbf13fd6; main @ e96911702cac18c3e7de1a71417f758e9b070a51 is documentation only. No single branch contains integrated system. UI-only migration 0009_film_synopsis.sql; Worker-only 0011 and 0015–0033 per reviewer. IFC-INFRA-004 must reconcile migration identities, schema and runtime integration in isolated copies before consolidation; no live migration authorized. All architecture source claims inherit component-specific pins, not a unified deployment claim.

Live pilot isolation gap: staging Worker permits community, www, studio, card, festivals origins and previews ifc-staging.pages.dev, cloud-save-test.ifc-member-card.pages.dev, signin-preview.ifc-festivals.pages.dev against same pilot DB. Reviewer reports dev D1 has 14 migration rows, 18 behind pilot, no chapters. Before cutover: establish separate bindings and credentials, reconcile dev schema in disposable environment, prevent previews from accessing live pilot data, validate origin and authorization boundaries, prove backup/restore and rollback, test chapters outside pilot. No provider changes authorized. Source membership tier identifiers at Worker actor.js: community, storyteller, talent, filmmaker, studio (VIEW_AS_TIERS); actual enabled plans not verified. Builder has not independently queried live provider.
