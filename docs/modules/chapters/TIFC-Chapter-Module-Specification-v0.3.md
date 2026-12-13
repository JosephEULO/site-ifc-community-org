# TIFC Chapter Module — Functional and Architectural Specification

Version: 0.3 | Date: 2026-12-07 | Status: proposed implementation baseline for review

## 1. Purpose and architecture
The Chapter Module is a native module of the main Indie Film Collective Community application (`community.theindiefilmcollective.org`), not a standalone application. The Community is the authoritative owner of authentication, global member accounts, profiles, membership tiers, member cards, global roles, connections and identity. Chapters are configurable, branded, geographically localized instances of shared functionality. One account and member ID serve all chapters. Separate ecosystem services may have their own deployments and authoritative domain records, but integrate with Community identity. No per-chapter codebase, authentication system, duplicate profile, subscription, database or deployment is required. Routine chapter creation must not require code changes.

## 2. Chapter registry and lifecycle
SuperAdmin creates, previews, edits, activates, deactivates, reactivates and archives chapters through a configurable wizard. Each chapter has an immutable ID, name, description, geography, timezone, language, designation, branding, domains, leadership, enabled modules and membership settings. Drafts are not public; active chapters accept members; inactive or archived chapters preserve records and prevent new joins. Renames preserve historical associations and redirect old URLs where feasible. Configuration duplication must not copy members or private records. Audit lifecycle changes. No destructive migration or deletion is authorized by this specification.

## 3. Seed instances and master directory
Only three initial configurable test instances: New York City (founding chapter, established 2010), Garden State (statewide New Jersey), London (international metro). Founding designation is configurable, not hardcoded. The remaining thirteen are provisioned through SuperAdmin after acceptance testing. The roster is intended configuration, not evidence of active deployments.

| Chapter | Canonical slug | Short identifier | Timezone |
|---|---|---|---|
| New York City | newyorkcity | nyc | America/New_York |
| Garden State | gardenstate | nj | America/New_York |
| London | london | london | Europe/London |
| Asheville | asheville | asheville | America/New_York |
| Austin | austin | austin | America/Chicago |
| Chicago | chicago | chicago | America/Chicago |
| Elizabeth | elizabeth | elizabeth | America/New_York |
| Indianapolis | indianapolis | indy | America/Indiana/Indianapolis |
| Las Vegas | lasvegas | vegas | America/Los_Angeles |
| Nashville | nashville | nashville | America/Chicago |
| Newark | newark | newark | America/New_York |
| Orlando | orlando | orlando | America/New_York |
| Philadelphia | philadelphia | philly | America/New_York |
| Bangkok | bangkok | bangkok | Asia/Bangkok |
| Dublin | dublin | dublin | Europe/Dublin |
| Paris | paris | paris | Europe/Paris |

## 4. Domains and branding
Canonical address: `{canonical-slug}.theindiefilmcollective.org`; short chapter address: `{short-id}.tifc.cc`; branded redirect: `tifc.link/{short-id}`. Both chapter hostnames serve the same chapter identity and content; the short link redirects. NYC uses `newyorkcity.theindiefilmcollective.org`, `nyc.tifc.cc`, `tifc.link/nyc`. Garden State uses `gardenstate.theindiefilmcollective.org`, `nj.tifc.cc`, `tifc.link/nj`. London uses `london.theindiefilmcollective.org`, `london.tifc.cc`, `tifc.link/london`. Domain manager supports independent identifiers, aliases, validation, DNS/TLS verification, canonical metadata and redirects. Use secure cross-domain SSO; do not assume cookies can be shared across registered domains. Actual DNS and domain availability remain unverified.

Each chapter has its own mandatory hero, logo, cover, favicon, local description, navigation, approved palette, typography, contact and social links. Parent identity: gold #FCC11A, black/white, red record dot, official clapper logo, Lights. Camera. Community. Hero editing is restricted to SuperAdmin, assigned Chapter Admins and assigned Chapter Moderators; enforce server-side. Proposed editor features: image/video, headline, tagline, overlay, CTA, mobile image, crop, responsive preview, draft/publish, version history and restore. SuperAdmin brand locks are proposed. Default hero is generated from chapter configuration.

## 5. Membership and authorization
Global accounts join multiple chapters without additional membership cost; primary chapter, affiliations, following, notifications and leaving a chapter must not alter global identity or membership. Chapter admins cannot change global account status or tier. SuperAdmin controls lifecycle and domains; assigned local leadership manages authorized chapter content. Chapter roles are scoped by immutable chapter ID and checked server-side. Independent crew leadership is separate from chapter leadership. Proposed visibility scopes: global, chapter, selected cross-chapter and private; enforce record-level privacy and authorization, not merely UI filtering.

## 6. Shared modules and programs
All following capabilities originate in the parent ecosystem and are integrated or localized, not independently rebuilt. Preserve authoritative records and use chapter associations rather than copies.

| Capability | Chapter integration |
|---|---|
| Lounge and member discovery | Local discussions and chapter-filtered global profiles |
| Rooms | Local creative/discussion rooms |
| Events | Local calendar, event creation, registration, RSVPs, categories, featured events and cross-chapter participation |
| Indie Crews | Independent teams associated with one or multiple chapters |
| Projects | Local proposals and official productions, mandatory SuperAdmin approval before activation |
| Job Board and Casting Calls | Local and global opportunities |
| Screening Room | Chapter-associated collections and screenings; central route https://community.theindiefilmcollective.org/screening |
| Rough Cuts | Local feedback sessions integrated with shared festival functionality |
| Challenges | Local challenges with mandatory SuperAdmin approval before launch |
| Festivals | Participation in and approved hosting of centrally managed festival activities |
| Indie MDb | Shared filmography, films, cast/crew credits and chapter-associated showcases |
| Indie Film Studio and production tools | Shared production workflows, schedules, call sheets and production records |
| Member Card | Global card and identity, shared to chapters; no duplicate cards required |
| Indie Film Lab (The Lab) | Parent-owned educational program; chapters promote and host approved local activities, not separate curricula or program administration |
| Mentorship | Centrally managed program with local participation |
| Indie Film Catalyst and Fiscal Sponsorship | Central funding and sponsorship services, subject to organizational eligibility and approval |

## 7. Chapter-specific experience
Extend the existing chapter page into the chapter homepage and Space. Include hero, local welcome, members, leadership, upcoming events, projects, challenges, announcements and links to enabled shared modules. Chapter-specific settings include geographic service area, local communications, module visibility, local partnerships, analytics and administration. The Community feature registry tracks location library, gear exchange, local resources, volunteer opportunities, community suggestions, spotlight and chapter news. Audit source before classifying their implementation status. SuperAdmin can configure enabled features; disabling preserves records and blocks unauthorized access. Shared module updates propagate without chapter deployments.

## 8. Approval and governance
Official chapter projects and challenges must be approved by SuperAdmin before activation/publication. Proposed workflow: draft, chapter review, submitted, changes requested, approved/rejected, published, withdrawn; audit decisions and notify submitters. Material changes to approved scope, budget or obligations should trigger reapproval. Ordinary local events may be published by authorized chapter leadership; financial commitments, contracts, sponsorships and official festival/program commitments require central authorization (proposed governance detail). Chapter proposals must not be confused with independent member productions. The centralized approval center lists requests across chapters. Lab and mentorship program policy remains with the parent organization.

## 9. Integration and data requirements
Use existing shared APIs and authoritative records. Proposed logical entities: chapters, chapter_settings, chapter_domains, chapter_branding, chapter_memberships, chapter_roles, chapter_social_links, chapter_partnerships, chapter_announcements, chapter_module_settings and approval records. These are conceptual, not verified schema names. Shared records use chapter associations, including many-to-many where necessary. Ensure authorization, tenant isolation, cross-chapter access, privacy, audit trails and idempotent provisioning. Do not duplicate film credits, profiles, production records or event registrations. Call sheets remain shared scheduling records; issued revisions must be versioned and redistributed as appropriate.

## 10. Existing UI evidence and migration constraints
Screenshots show a chapter directory, chapter page, cover/edit controls, member count, coordinators, geographic participation, invites, open/closed status, admin/site/preview links. NYC Space says coming soon; events await a Space; Rough Cuts and Challenges link to festival site. Events UI shows categories, calendar, registration controls, search, filters and create/feature controls. Navigation exposes shared modules; backend completeness is unverified. Apparent repeated navigation and London/Paris/Bangkok cards may be screenshot stitching, rendering or duplicate records; investigate before changing. Existing New Jersey designation should be reconciled with Garden State; Brazil is outside the agreed roster and must be preserved pending decision. No destructive cleanup or production deployment is authorized.

## 11. Acceptance criteria
- SuperAdmin configures the three seed chapters and creates a fourth entirely through UI, including branding, domains, roles and activation, without code changes or redeployment.
- Both chapter hostnames resolve the same authorized content; short link redirects; secure SSO works across domains.
- Global member account, profile and card remain authoritative; joining/leaving multiple chapters does not duplicate or delete identity.
- Assigned chapter administrators/moderators can edit their hero; unrelated members and leadership cannot.
- Local events and other shared records appear in correct chapter scopes; private records cannot leak; cross-chapter sharing works when authorized.
- Official projects and challenges cannot activate without SuperAdmin approval; approval history is auditable.
- Shared modules remain centrally maintained; disabling a feature preserves data; archived chapters preserve historical records.
- Existing records and deployments are preserved; reconcile migration only after review and verification.

## 12. Delivery and open decisions
Follow the [Master Roadmap](../../roadmap/MASTER-ROADMAP.md), with Community Core and frameworks preceding chapter implementation. Within the Chapter Module, deliver registry, lifecycle, domains, branding, permissions and membership first, then scoped shared modules and events, approvals and ecosystem integrations, and optional resources and analytics. Before implementation, inspect actual application source, schema, admin screens, deployment configuration and DEV protocol; map existing functionality to requirements. Proposed details in this document require review. No implementation or live deployment is asserted.

## 13. Community frameworks and chapter extension points

Chapters consume the [Community architecture and frameworks](../../architecture/IFC-COMMUNITY-ARCHITECTURE.md) and declare their [dependencies](../../registry/manifests/chapters.example.json). Provide extension points for chapter navigation, cards, shared content views and local settings. SuperAdmin approves each add-on for the module and controls instance availability. Delegated chapter admins manage settings within policy. An optional add-on can be disabled while the main chapter Space and historical records remain available.

~~~mermaid
flowchart TD
  Community["Community app: one identity and membership"]
  Chapters["Native Chapter Module"]
  Space["Chapter Space: brand, domains and local leadership"]
  Shared["Shared Events, Rooms, Projects and programs"]
  Addons["Universal add-ons by approved context"]
  Score["Conditional chapter Spark Score through its connector"]
  Community --> Chapters
  Chapters --> Space
  Space --> Shared
  Space --> Addons
  Space --> Score
~~~

## 14. Chapter Spark Score

A standard chapter-scoped Spark Score is proposed, calculated by the Core engine through the Spark Score Connector only when a verified chapter-scope provider is available. Chapter activation and ordinary use must not depend on this capability; hide the chapter score when unavailable. Existing member scoring is not evidence of chapter scoring. The score describes chapter health and creative participation. Authorized chapter leadership can review the current score, breakdown, trend and improvement opportunities. Optional Advanced Analytics can extend reporting. SuperAdmin owns versioned rules, weights and measurement periods.

| Dimension | Proposed starting weight |
| --- | ---: |
| Member engagement | 20% |
| Creative collaboration | 20% |
| Events and participation | 15% |
| Film production and completed projects | 15% |
| Community contributions | 15% |
| Education and mentorship | 15% |

Measure meaningful participation and account for chapter size and age. Exclude membership payments. Define establishment periods, minimum evidence, event eligibility, cross-chapter attribution and deduplication before scoring live activity. Eligible activity can include volunteering, approved challenges, Rough Cuts feedback, verified Indie MDb credits and equipment sharing. Record the model version and calculation window in score history. Keep private contributions protected when aggregating and enforce authorization for breakdowns. Thresholds, normalization and public display rules require validation against the existing engine and eligible data.

When a verified chapter-scope scoring provider is available, scoring acceptance includes independent scores for all three test chapters, deterministic historical calculations from versioned rules, and replayed activity counted once per eligible context. Test cross-chapter attribution, size fairness, insufficient data for new chapters, unavailable sources and unauthorized access. When the scoring provider is available, scoring remains available with optional analytics disabled. Without a provider, chapter activation and ordinary use pass with score hidden.


Revision 2026-12-10T07:23:56.855Z | ChatGPT GPT-6.2 | IFC-ARCH-001 M3 | align conditional chapter score with chapters.example.json; original standard score remains a proposed target, not activation gate. Independent review pending.
