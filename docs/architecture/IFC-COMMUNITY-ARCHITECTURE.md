# IFC Community architecture

Architecture baseline approved for documentation on December 7, 2026. Implementation and provider bindings are tracked separately in the [feature registry](../registry/MASTER-FEATURE-REGISTRY.md) and [roadmap](../roadmap/MASTER-ROADMAP.md).

The Community owns authentication, member identity, membership and global entitlements. Membership in the Community stays free. Chapters are instances of a native Community module. They reuse authoritative records and shared capabilities without duplicating accounts, subscriptions, codebases or deployments. The parent organization retains program governance and central approval authority. Independent ecosystem applications retain ownership of their domain records.

~~~mermaid
flowchart TD
  Core["Community Core: authoritative services"]
  Frameworks["Module, add-on, context and approval frameworks"]
  Connectors["Universal Connector Framework"]
  Chapters["Chapter Module"]
  Instances["NYC, Garden State, London"]
  Addons["Reusable add-ons"]
  Shared["Shared modules and parent programs"]
  Apps["Ecosystem apps and external providers"]
  Core --> Frameworks
  Chapters --> Frameworks
  Chapters --> Instances
  Connectors --> Core
  Chapters --> Connectors
  Shared --> Connectors
  Addons --> Connectors
  Apps --> Connectors
~~~

## Community Core

| Capability | Responsibility |
| --- | --- |
| Authentication and identity | Registration, SSO, recovery, sessions, unique member IDs and authoritative profiles |
| Membership and authorization | Membership status, entitlements, global and scoped roles, server-side enforcement |
| Data and media | Data access, schema migrations, integrity, backups, storage and media permissions |
| Communication | Messaging, notifications, email and delivery preferences |
| Activity and Spark Score | Shared activity records, versioned scoring models, calculations and history |
| Search | Shared discovery with visibility enforced at query time |
| Administration and configuration | SuperAdmin controls, settings, registries and lifecycle audit |
| Security and governance | Privacy, consent, moderation, audit trails and policy enforcement |
| Domains and localization | Hostname routing, secure cross-domain sign-in, time zones, languages and regional settings |
| Integration infrastructure | Typed interfaces, authenticated APIs, webhooks and event delivery |
| Design system | Accessible shared UI, brand components and typography |
| Operations | Monitoring, error handling, logging, backup restore and recovery |
| AI infrastructure | Approved providers, scoped permissions, usage limits and shared AI services |

A **Core module** owns an essential functional domain such as Membership. A **Core service** exposes reusable behavior such as authentication. A **dependency** describes what another component relies on. For example, Chapters requires the Identity capability through its public contract, regardless of whether Identity is supplied by a module, service, library or infrastructure component.

## Universal frameworks

| Framework | Contract and ownership |
| --- | --- |
| Module | A module owns its domain, scoped settings, routes, record associations, permissions, lifecycle and documented extension points. Register its stable ID, version, supported contexts and capabilities in the Module Manager. |
| Add-on | An independently maintained, optional capability registers supported module types, context IDs, extension points, dependencies, permissions, configuration, migrations and lifecycle. The Community Add-on Manager governs approved module integrations. Chapters consume the same framework as crews, projects, festivals and programs. |
| Connector | A documented, versioned, permission-aware interface exposes approved provider capabilities. Use typed interfaces in-process. Use authenticated APIs, signed webhooks or asynchronous events across trust boundaries as appropriate. |
| Context | Resolve immutable, typed member, chapter, crew, project, festival and program IDs before reads, writes or event routing. Enforce membership, record visibility and delegated authority at the resource boundary. |
| Approval | A shared approval workflow records submission, review, decision, publication and withdrawal. Official chapter projects and challenges require SuperAdmin approval before activation. Material changes go back through approval. |

SuperAdmin controls platform availability, compatibility and module integration. A module can narrow availability to specific instances. Authorized local administrators can change delegated settings within those restrictions. Validate permissions, versions and dependencies before enabling or upgrading. Disable optional capabilities without deleting data. Prevent removal of a provider required by an active component and identify the impacted consumers. Audit lifecycle operations and preserve records through upgrade and rollback.

## Universal Connector Framework

| Category | Example |
| --- | --- |
| Core | Chapters requires Identity and Authorization; chapter-scoped Spark Score is conditional on provider capability |
| Module | Chapters displays scoped Events records from their owner |
| Add-on | Chapters and Studio consume the same Location Library |
| Ecosystem | Community integrates Studio, Indie MDb or Member Card through an approved interface |
| External | An approved third-party delivery provider serves a Community capability |

Publish connector ID, version, provider, authorized consumers, operations and payloads, record owner, supported contexts, permission scopes, events, dependencies, compatibility, failure modes, auditing, health checks and automated contract tests. Consumers must use the public interface. Keep private tables, internal logic and credentials within the provider boundary. Design retries and event replay to preserve consistency. The SuperAdmin Connector Manager surfaces compatibility and dependency blockers before changes.

~~~mermaid
flowchart LR
  Challenge["Chapter drafts official challenge"] --> Approval["Central approval"]
  Approval -->|Approved| Publish["Challenges publishes scoped activity"]
  Publish --> Events["Core activity engine"]
  Events --> Spark["Core Spark Score engine"]
  Spark -. conditional chapter scope .-> Contract["Spark Score connector"]
  Contract --> Dashboard["Authorized chapter dashboard"]
~~~

See the [dependency registry and manifest examples](../registry/DEPENDENCY-REGISTRY.md) and [Chapter Module specification](../modules/chapters/TIFC-Chapter-Module-Specification-v0.3.md).


Revision 2026-12-10T07:23:54.138Z | ChatGPT GPT-6.2 | IFC-ARCH-001 M3 | align conditional chapter score with chapters.example.json; original standard score remains a proposed target, not activation gate. Independent review pending.
