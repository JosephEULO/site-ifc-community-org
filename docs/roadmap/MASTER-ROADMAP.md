# IFC Master Development Roadmap

This roadmap sequences the approved scope. The [feature registry](../registry/MASTER-FEATURE-REGISTRY.md) records the evidence needed to decide what to reuse, extend or build. Dates and release versions depend on verified readiness.

| Phase | Scope | Exit evidence |
| --- | --- | --- |
| 00 | Discovery, protocol coordination and source audit | Map capabilities to exact repo/ref/path, separate main from deployed pilot, identify owners, reuse and gaps, and capture permissions and dependencies. |
| 01 | Community Core | Verify identity, SSO, roles, record isolation, media, localization and shared operations. Establish authoritative provider contracts and approved backup/restore evidence. |
| 02A | Universal Module Framework | Register a module with versioned capabilities, scoped configuration, permissions and auditable lifecycle. |
| 02B | Universal Connector Framework | Resolve a Core provider through a tested contract. Verify version, availability, scope and errors. |
| 02C | Universal Add-on Framework | Validate dependencies and configuration inheritance. Enable and disable an add-on without losing data. |
| 02D | Context and Approval Frameworks | Verify scoped resource access and a centrally approved, auditable publish flow. |
| 03 | Chapter Module | Accept NYC, Garden State and London and provision a fourth without code or redeploy. Verify branding, domains, membership, governance and shared modules. Verify chapter activation without scoring; optional scoring integration only if a verified chapter-scope provider exists. |
| 04 | Engagement | When a verified chapter-scope provider exists, validate the Chapter Spark Score connector, model, trends and fairness; not a Chapter activation gate. Add matchmaking, recognition, Creative Coffee and ambassadors where gaps are confirmed. |
| 05 | Production | Prove one Location Library in a chapter and another module. Reuse its records. Expand to gear, booking, resources and production workflows. |
| 06 | Education | Reuse Lab and mentorship. Audit learning pathways, credentials and skill exchange. |
| 07 | Opportunities | Integrate partnerships, member benefits, funding and industry calendar with central approval and financial controls. |
| 08 | Operations | Support volunteers, newsletters, surveys, leadership, moderation and impact reporting. |
| 09 | Member experience | Connect the Passport and achievements to Member Card, Indie MDb and Core scoring under scoped permissions. |
| 10 | Intelligence | Validate permission-aware concierge and optional advanced reporting. |
| 11 | Expansion | Rehearse environment cutover and rollback before public launch. Validate accessibility, localization, performance and additional chapter provisioning before expansion. |

~~~mermaid
flowchart LR
  Audit["00 Audit and registry"] --> Core["01 Community Core"]
  Core --> Modules["02A Modules"]
  Core --> Connections["02B Connectors"]
  Modules --> Addons["02C Add-ons"]
  Connections --> Addons
  Core --> Context["02D Context and approvals"]
  Addons --> Chapters["03 Chapters"]
  Context --> Chapters
  Chapters --> Evidence["04–10 Capability delivery"]
  Evidence --> Rollout["11 Expansion"]
~~~

## DEV Master Protocol and rollout coordination

Reuse the existing [DEV release and pilot work](https://github.com/JosephEULO/dev-ai-master-protocol/pull/2), reconcile the [template expansion](https://github.com/JosephEULO/dev-ai-master-protocol/pull/1) and align modular IFC requirements with the [MAES proposal](https://github.com/JosephEULO/dev-ai-master-protocol/pull/3). Use the [repository map and hosting audit](https://github.com/JosephEULO/dev-ai-master-protocol/pull/4) for source and environment evidence. Treat the [ClockBlocks draft pilot](https://github.com/JosephEULO/app-clock-blocks/pull/1) as DEV rollout evidence. Verify the final protocol pin, test results, independent review and owner authorization before distribution.

IFC's invitation pilot already serves real users on staging-named infrastructure. Protect its app/API branches, data and media bindings. Verify separate development, staging and public-production boundaries, then rehearse backup restore, identity and media parity, partner integrations and rollback in isolation. Review that evidence before cutover or broad invitations. Plan read-only discovery and the architecture review while these gates are pending.

## Beta program and public launch

The owner-approved plan is in [docs/beta](../beta/README.md). Founding Members (sign up before Jan 1, 2027) and invited Beta Testers test the site in four phases; public launch targets Mon Apr 19, 2027.

| Dates (target) | Phase | Ready before it starts |
| --- | --- | --- |
| by Dec 31, 2026 | Build | Beta points, steps and effort bonus; Beta HQ with To test and Leaderboard; `/beta` and `/changelog`; Founding emails 1–7 approved |
| Jan 1 – Jan 31 | 1 Desktop | Beta Tester waitlist and emails B0–B1; phase-start email |
| Feb 1 – Mar 14 | 2 Mobile | Mobile To test items; multipliers switched to Mobile |
| Mar 15 – Apr 4 | 3 Tablet | Tablet To test items |
| Apr 5 – Apr 18 | 4 Release candidate | No serious bug open for 2 weeks; rewards granted; End Credits list |
| Apr 19 | Public launch | Launch email; beta switches retired or kept as the public changelog |

A phase moves on only when no serious bug has been open for 2 weeks.
