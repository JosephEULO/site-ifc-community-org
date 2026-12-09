# IFC-ARCH — Universal Connector Framework

Status: proposed detailed specification for independent review; approved baseline requirements are distinguished from implementation proposals. No runtime implementation or deployment asserted. Protocol: [DEV v2.0.0](https://github.com/JosephEULO/dev-ai-master-protocol/releases/tag/v2.0.0), commit `72da88dedade12978ba2e8698611b64ba0ee3199`. Source baseline: [Community architecture](IFC-COMMUNITY-ARCHITECTURE.md), [dependency registry](../registry/DEPENDENCY-REGISTRY.md), [feature registry](../registry/MASTER-FEATURE-REGISTRY.md), PR #1 at `d867956c5f4e6b9059b4f900c4f96d551288aa05`.

## Baseline requirements
Consumers use documented, versioned, permission-aware provider interfaces. Categories: Core, module, add-on, ecosystem and external. Providers retain authoritative records and credentials.
## Proposed contract
Declare connector ID/version, provider, allowed consumers, operations, payload schemas, owner, context types, scopes, events, dependencies, compatibility, failure behavior, audit, health and contract tests. In-process typed interfaces; authenticated APIs or signed webhooks across trust boundaries. External dependencies declare requiredness and fallback. Connector Manager checks compatibility and affected consumers before activation or removal.
## Security and reliability
Authenticate service and member context as appropriate; authorize each operation. Keep credentials server-side, redact logs, reject replayed or invalid signatures. Use idempotency keys for retried writes, bounded retry and auditable failure handling. No direct cross-provider table access.
## Worked integrations
Spark Score exposes scoped read to Chapters; Location Library exposes authorized search to Chapters and Studio; Events exposes scoped records; Indie MDb owns filmography, Studio owns production records, Community owns identity. Exact API endpoints and versions are proposals until source verified.
## Acceptance
- Contract tests cover valid/invalid scopes, context, payload and version.
- Duplicate event delivery does not duplicate records; unavailable optional provider does not break host.
- Required provider failure blocks affected operation with actionable error.
- No credentials or private records leak through responses or logs.
## Evidence and gaps
Existing JSON examples in dependency registry are design contracts, not deployed endpoints. Verify provider source, authentication, rate limits and event delivery before enabling.
