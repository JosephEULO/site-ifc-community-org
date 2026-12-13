# IFC-ARCH — Chapter Module

Status: proposed detailed specification for independent review; approved baseline requirements are distinguished from implementation proposals. Implemented source is distinguished from live deployment; no live deployment asserted. Protocol: [DEV v2.0.0](https://github.com/JosephEULO/dev-ai-master-protocol/releases/tag/v2.0.0), commit `72da88dedade12978ba2e8698611b64ba0ee3199`. Source baseline: [Community architecture](IFC-COMMUNITY-ARCHITECTURE.md), [dependency registry](../registry/DEPENDENCY-REGISTRY.md), [feature registry](../registry/MASTER-FEATURE-REGISTRY.md), PR #1 at `d867956c5f4e6b9059b4f900c4f96d551288aa05`.

## Baseline requirements
Native Community module, one identity, configurable chapter Spaces, shared modules and parent programs. Full functional baseline: [Chapter specification v0.3](../modules/chapters/TIFC-Chapter-Module-Specification-v0.3.md), retained with the conditional scoring edits recorded in its revision history. Sixteen designated chapters; NYC, Garden State and London are seed examples, not proof of active deployments.
## Proposed integration contract
Requires Core identity, membership, authorization, context, approval, data/media and conditional scoring contracts. Uses Module Manager and optional add-ons through approved connectors. Chapter ID immutable; associations reference authoritative records. SuperAdmin governs lifecycle, domains and official project/challenge approvals; assigned Chapter Admins and Moderators may edit hero within scope.
## Lifecycle and domains
Draft, active, inactive and archived; preserve memberships and history, block joins when inactive/archived. Canonical hostname, short hostname and branded redirect are configurable; DNS/TLS and cross-domain SSO require verification. NYC: newyorkcity.theindiefilmcollective.org, nyc.tifc.cc, tifc.link/nyc. Garden State and London mappings remain as v0.3. No per-chapter deployment.
## Shared experience
Events, Rooms, Crews, Projects, Challenges, Job Board, Screening Room, Rough Cuts, Festivals, Indie MDb, Studio, Member Card, Lab and Mentorship reuse parent capabilities. Lab is parent-owned. Chapter Spark Score optionally consumes the shared scoring contract when a verified chapter-scope provider is available; activation never depends on it. Official projects/challenges require SuperAdmin approval before activation.
## Acceptance
- Create fourth chapter through UI without code changes; all domain aliases resolve correct context.
- One eligible or invited member joins multiple chapters; scoped hero editing and private records enforced server-side.
- Official projects/challenges cannot activate before approval; audit decisions.
- Archive/restore preserves membership and linked Space; no destructive cleanup.
## Evidence and gaps
PR #3 archive API merged into run/d1-staging-deploy, not main; PR #2 archive UI remains draft at inspected snapshot. Live pilot migration evidence is recorded below from the independent Round 3 report. Existing screenshot evidence and roster discrepancies retained in v0.3. Verify source/schema, DNS, SSO, scoped shared modules and deployment before acceptance.

## Source-pinned reconciliation (2026-12-09)
Implemented means present in source, not deployed or executed. Worker pin `49c29a533a55618716abb31c67064b1b402c9bd8`; UI pin `f81d92d3f97b79c0b136543a70380077cbf13fd6`. DEV v2.0.0 is referenced, not installed (independent review); installation is separate. Approved means owner-approved documentation/policy; Proposed requires implementation review; Unknown means evidence insufficient.
| Capability | Status | Evidence / owner |
|---|---|---|
| Registry, membership, area, invites/holds, coordinators, guest preview, page switches | Implemented | [migrations/0029_chapters.sql](https://github.com/JosephEULO/site-ifc-community-org/blob/49c29a533a55618716abb31c67064b1b402c9bd8/community-app/cloudflare/data/migrations/0029_chapters.sql); [src/modules/chapters.js](https://github.com/JosephEULO/site-ifc-community-org/blob/49c29a533a55618716abb31c67064b1b402c9bd8/community-app/cloudflare/data/src/modules/chapters.js) / Community |
| Archive/restore | Implemented source | [migrations/0033_chapter_archive.sql](https://github.com/JosephEULO/site-ifc-community-org/blob/49c29a533a55618716abb31c67064b1b402c9bd8/community-app/cloudflare/data/migrations/0033_chapter_archive.sql); [src/modules/chapters.js](https://github.com/JosephEULO/site-ifc-community-org/blob/49c29a533a55618716abb31c67064b1b402c9bd8/community-app/cloudflare/data/src/modules/chapters.js) / Community |
| Host routing | Implemented UI source | [site.ts](https://github.com/JosephEULO/site-ifc-community-org/blob/f81d92d3f97b79c0b136543a70380077cbf13fd6/community-app/src/core/chapters/site.ts) / Community |
| Events area enforcement | Implemented | [src/modules/events.js](https://github.com/JosephEULO/site-ifc-community-org/blob/49c29a533a55618716abb31c67064b1b402c9bd8/community-app/cloudflare/data/src/modules/events.js) / Community |
| Alias domains, expanded hero roles, chapter score, universal approval | Proposed | Community; implementation Unknown |
| Live DNS, SSO, deployment, actual provisioned records | Unknown | DNS/SSO remain unverified; live chapter registry sampled by independent reviewer, see below |

### Roster reconciliation
Seed IDs below use prefix c4a7e000-0000-4000-8000-0000000000 plus two-digit suffix. Seed values are historical; live registry was sampled by Claude on 2026-12-10. Hostnames derived from slugs are not verified DNS. proposed hosts = canonical slug.theindiefilmcollective.org, short ID.tifc.cc, tifc.link/short ID. No alias table or old-host redirect verified. Owner must approve domain transition, DNS/TLS and redirect migration; preserve IDs and old host.

| Designation | Seed ID suffix / observed slug | Proposed canonical / short | Decision |
|---|---|---|---|
| NYC | 01 / newyorkcity (seed: nyc) | newyorkcity / nyc | Joseph: confirm archived state and slug; approve aliases |
| Garden State | 02 / newjersey | gardenstate / nj | Joseph: approve rename, preserve ID |
| Chicago | 03 / chicago | chicago / chicago | Joseph: approve alias mapping |
| Philadelphia | 04 / philly | philadelphia / philly | Joseph: approve alias mapping |
| Orlando | 05 / orlando | orlando / orlando | Joseph: approve alias mapping |
| Las Vegas | 06 / vegas | lasvegas / vegas | Joseph: approve alias mapping |
| London | 07 / london | london / london | Joseph: approve alias mapping |
| Paris | 08 / paris | paris / paris | Joseph: approve alias mapping |
| Bangkok | 09 / bangkok | bangkok / bangkok | Joseph: approve alias mapping |
| Brazil | 10 / brazil | outside roster | Joseph: preserve; decide designation |
| Asheville | not provisioned by seed | asheville / asheville | Joseph: approve provisioning |
| Austin | not provisioned by seed | austin / austin | Joseph: approve provisioning |
| Elizabeth | not provisioned by seed | elizabeth / elizabeth | Joseph: approve provisioning |
| Indianapolis | not provisioned by seed | indianapolis / indy | Joseph: approve provisioning |
| Nashville | not provisioned by seed | nashville / nashville | Joseph: approve provisioning |
| Newark | not provisioned by seed | newark / newark | Joseph: approve provisioning |
| Dublin | not provisioned by seed | dublin / dublin | Joseph: approve provisioning |

Three examples are acceptance fixtures, not replacement seeds. All ten seeds start closed. Area policy approved Nov 20: outsiders visit only unless invited; SuperAdmin/coordinators may participate, then explicit access overrides geography for ordinary members; holds block ordinary members. Join and Space/event writes checked server-side. Multiple chapter membership only where eligible/invited. Guest preview and global/per-chapter switches apply. Missing chapter switch off.

| Lifecycle | Existing mapping | Proposed |
|---|---|---|
| Draft | closed, not archived | distinct state |
| Active | open, not archived | active |
| Inactive | closed, not archived | distinct state |
| Archived | archived_at set, regardless of is_open (0 or 1); archive takes precedence | preserve records; deny joins and Space writes |

Add explicit lifecycle field only after approved additive migration/backfill; closed ambiguity requires owner decision; rollback retains original flags. Global roles member/moderator/super_admin; local coordinator can edit description/cover, not full hero settings; global/Space moderator alone cannot edit chapter. Proposed Chapter Admin/Moderator are new scoped permissions, not automatic aliases. SuperAdmin controls slug, lifecycle and holds. Full shared list: v0.3 §6 including Lounge/discovery, Casting Calls, Catalyst/Fiscal Sponsorship. Context and Approval: 001A; chapter score conditional. Archive API PR #3 merged into run/d1-staging-deploy, not main; branch workflow can deploy/apply staging migrations, Round 3 reviewer reports Workers Builds at pinned SHA and applied live pilot migration 0033; UI on feature branch.

CH-01: outside-area ordinary member denied join; invited allowed; held denied; overlapping eligible member joins both. CH-02: observed NYC slug resolves the original immutable seed ID when routing is verified; proposed aliases and old-slug redirect resolve same ID after approved migration. CH-03: 17 reconciliation rows match seed IDs and roster. CH-04: coordinator description/cover allowed, slug denied; unrelated moderator denied; SuperAdmin allowed; proposed hero permissions tested separately. CH-05: draft/inactive deny join, active eligible allows, archived denies; restore preserves membership/Space. CH-06: unapproved official project/challenge cannot publish. CH-07: chapter score absent does not block activation. Tests proposed, not run.

## Round 3 live-state reconciliation — 2026-12-10
Owner-supplied independent Claude report at 14:55Z sampled live pilot D1 registry only: 0029 applied 2026-12-02 20:03:36 UTC; 0033 applied 2026-12-08 09:07:08 UTC; Worker modified 09:07:14 UTC and Workers Builds check at 49c29a5. Chapter 01 slug newyorkcity, is_open=1, archived_at set; other nine seeds unchanged and closed. Archived state takes precedence; owner must confirm whether archive and slug are intended. Do not restore or rename without approval. No DNS or alias routing proven. Builder did not query live DB. Worker branch is backend authority at 49c29a533a55618716abb31c67064b1b402c9bd8; UI host routing authority at f81d92d3f97b79c0b136543a70380077cbf13fd6; main contains neither integrated runtime. See 001A reconciliation gate.

## 2026-12-10T15:37:48.386Z — CH-AUD-02 live client compatibility (owner-relayed independent audit)
At Worker 49c29a5, legacy POST /chapters/:id/remove archives rather than deletes; UI f81d92d still labels this Remove chapter and lacks Restore. Audit records archive at 2026-12-08T18:49:50Z by SuperAdmin account; route/client and intent unproven. Preserve newyorkcity and membership. Recommend pause removal actions pending owner decision; proposed UI Archive/Restore controls, confirmation and archived-state display require isolated tests and separate deployment approval. No live change.
