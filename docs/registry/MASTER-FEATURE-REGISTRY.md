# IFC Master Feature Registry

Use this catalog to locate existing capabilities before planning new development. The groups below represent capability families. Phase 00 assigns a stable feature ID, owning service or module, source repo/ref/path, connector and version, dependencies, permission scopes, acceptance criteria and verified implementation status to each individual capability.

**Evidence labels.** UI observed means the Chapter specification records screenshot evidence. Provider mapped means the DEV audit identified a hosting or source relationship. Catalogued means implementation status still needs source verification. Rollout proposals and mockups provide design input.

| Family | Capabilities | Owner or boundary to verify | Evidence | Phase |
| --- | --- | --- | --- | --- |
| Core | Identity, authentication, membership, roles, permissions, data, media, configuration, search, communications, activity, scoring, governance, security, design system, localization, operations and AI infrastructure | Community Core | Community hosting and data API provider mapped. Audit each service. | 01 |
| Frameworks | Module Manager, Connector Manager, Add-on Manager, capability/dependency registry, scoped configuration, context resolution and approvals | Community Core and shared frameworks | Catalogued | 02A–D |
| Chapters | Registry, directory, provisioning, Space, local branding, domains, leadership, roles, affiliations, visibility and approval workflows | Chapter Module and common frameworks | Directory, page, cover controls and leadership UI observed. Space and backend completeness pending. | 03 |
| Shared community | Lounge, discovery, Rooms, Events, Indie Crews, Projects, Job Board, Casting Calls and Screening Room | Owning shared modules | Navigation and Events UI observed. Verify scoped operations and existing records. | 03 |
| Festivals and productions | Rough Cuts, Challenges, Festivals, showcases, credits and production tooling | Festivals, Indie MDb and Studio | Festival links observed. Providers mapped for Festivals, Indie MDb and production tooling. | 03–05 |
| Engagement | Chapter Spark Score, collaborator matchmaking, member spotlights, recognition, Creative Coffee and ambassadors | Core Spark Score and scoped community modules | Catalogued | 04 |
| Production resources | Location Library, Gear Exchange, Resource Directory, availability and booking, scripts and production resources | Reusable add-ons and Studio | Catalogued. Prove Location Library across two consumers. | 05 |
| Learning | Indie Film Lab, learning pathways, mentorship, credentials and skill exchange | Parent programs and approved integrations | Lab hosting identified. Verify program and data ownership. | 06 |
| Opportunities | Partnerships, member benefits, funding, fiscal sponsorship, donations, fundraising and industry calendar | Partnerships add-on, Indie Film Catalyst and central governance | Catalogued | 07 |
| Operations | Volunteer Management, volunteer recognition, Newsletter, polls and voting, suggestions and feature requests, confidential incident reporting, moderation and appeals, surveys, Leadership Hub and impact reporting | Reusable add-ons and central governance | Catalogued | 08 |
| Member experience | Community Passport, chapter stamps, creative achievements, Member Card and Indie Film Mojo | Community Identity, Member Card, Indie MDb and ecosystem owners | Member Card provider mapped. Exact source attribution and remaining features need verification. | 09 |
| Intelligence | AI Community Concierge and Advanced Analytics | Scoped AI infrastructure and reusable analytics | Catalogued | 10 |
| Expansion | Accessibility and inclusion, multilingual support, performance, interoperability and more chapters or add-ons | Core, modules and ecosystem owners | Catalogued | 11 |

Use the [Chapter specification](../modules/chapters/TIFC-Chapter-Module-Specification-v0.3.md) for module UI and domain evidence. Use [DEV audit hosting evidence](https://github.com/JosephEULO/dev-ai-master-protocol/blob/ad862a30572d53b81b6c9b8d099b7a14a52ff0ad/registry/HOSTING_EVIDENCE.md) for deployment and backend source references. Record gaps, overlap and reuse decisions at a pinned source ref.
