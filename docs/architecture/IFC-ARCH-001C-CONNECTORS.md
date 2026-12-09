# IFC-ARCH — Universal Connector Framework

Status: proposed detailed specification for independent review; approved baseline requirements are distinguished from implementation proposals. Implemented source is distinguished from live deployment; no live deployment asserted. Protocol: [DEV v2.0.0](https://github.com/JosephEULO/dev-ai-master-protocol/releases/tag/v2.0.0), commit `72da88dedade12978ba2e8698611b64ba0ee3199`. Source baseline: [Community architecture](IFC-COMMUNITY-ARCHITECTURE.md), [dependency registry](../registry/DEPENDENCY-REGISTRY.md), [feature registry](../registry/MASTER-FEATURE-REGISTRY.md), PR #1 at `d867956c5f4e6b9059b4f900c4f96d551288aa05`.

## Baseline requirements
Consumers use documented, versioned, permission-aware provider interfaces. Categories: Core, module, add-on, ecosystem and external. Providers retain authoritative records and credentials.
## Proposed contract
Declare connector ID/version, provider, allowed consumers, operations, payload schemas, owner, context types, scopes, events, dependencies, compatibility, failure behavior, audit, health and contract tests. In-process typed interfaces; authenticated APIs or signed webhooks across trust boundaries. External dependencies declare requiredness and fallback. Connector Manager checks compatibility and affected consumers before activation or removal.
## Security and reliability
Authenticate service and member context as appropriate; authorize each operation. Keep credentials server-side, redact logs, reject replayed or invalid signatures. Use idempotency keys for retried writes, bounded retry and auditable failure handling. No direct cross-provider table access.
## Worked integrations
Proposed chapter Spark Score exposes conditional scoped read to Chapters; Location Library exposes authorized search to Chapters and Studio; Events exposes scoped records; Indie MDb owns filmography, Studio owns production records, Community owns identity. Exact API endpoints and versions are proposals until source verified.
## Acceptance
- Contract tests cover valid/invalid scopes, context, payload and version.
- Duplicate event delivery does not duplicate records; unavailable optional provider does not break host.
- Required provider failure blocks affected operation with actionable error.
- No credentials or private records leak through responses or logs.
## Evidence and gaps
Existing JSON examples in dependency registry are design contracts, not deployed endpoints. Verify provider source, authentication, rate limits and event delivery before enabling.

## Source-pinned reconciliation (2026-12-09)
Implemented means present in source, not deployed or executed. Worker pin `49c29a533a55618716abb31c67064b1b402c9bd8`; UI pin `f81d92d3f97b79c0b136543a70380077cbf13fd6`. DEV v2.0.0 is referenced, not installed (independent review); installation is separate. Approved means owner-approved documentation/policy; Proposed requires implementation review; Unknown means evidence insufficient.
| Capability | Status | Evidence / owner |
|---|---|---|
| Member score | Implemented | [src/modules/extras.js](https://github.com/JosephEULO/site-ifc-community-org/blob/49c29a533a55618716abb31c67064b1b402c9bd8/community-app/cloudflare/data/src/modules/extras.js) / Community |
| Stripe integration | Implemented | [src/modules/billing.js](https://github.com/JosephEULO/site-ifc-community-org/blob/49c29a533a55618716abb31c67064b1b402c9bd8/community-app/cloudflare/data/src/modules/billing.js) / Community billing; Stripe external, conditional on enabled billing and configured secrets |
| Chapter score connector | Proposed | Community; conditional, not activation prerequisite |
| Location Library connector | Proposed | provider ownership pending |
| Events scoped interface | Implemented source | [src/modules/events.js](https://github.com/JosephEULO/site-ifc-community-org/blob/49c29a533a55618716abb31c67064b1b402c9bd8/community-app/cloudflare/data/src/modules/events.js) / Community; universal connector contract Proposed |
| Connector Manager, ecosystem API versions | Unknown | no verified implementation |

Member score is private and 90-day; do not expose it as chapter score. Chapter score requires separate model/version, consent and scoped aggregate contract. Chapters activates without it. Community owns member cards/identity; Studio production records and Indie MDb credits proposed owners; no duplicate authoritative records. CON-01: absent optional score does not block Chapters; CON-02: invalid scope/version denied; CON-03: duplicate delivery idempotent; CON-04: Stripe unavailable returns controlled error, no secrets. Tests proposed.
