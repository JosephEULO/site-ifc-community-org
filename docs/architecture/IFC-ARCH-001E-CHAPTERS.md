# IFC-ARCH — Chapter Module

Status: proposed detailed specification for independent review; approved baseline requirements are distinguished from implementation proposals. No runtime implementation or deployment asserted. Protocol: [DEV v2.0.0](https://github.com/JosephEULO/dev-ai-master-protocol/releases/tag/v2.0.0), commit `72da88dedade12978ba2e8698611b64ba0ee3199`. Source baseline: [Community architecture](IFC-COMMUNITY-ARCHITECTURE.md), [dependency registry](../registry/DEPENDENCY-REGISTRY.md), [feature registry](../registry/MASTER-FEATURE-REGISTRY.md), PR #1 at `d867956c5f4e6b9059b4f900c4f96d551288aa05`.

## Baseline requirements
Native Community module, one identity, configurable chapter Spaces, shared modules and parent programs. Full functional baseline: [Chapter specification v0.3](../modules/chapters/TIFC-Chapter-Module-Specification-v0.3.md), retained intact. Sixteen designated chapters; NYC, Garden State and London are seed examples, not proof of active deployments.
## Proposed integration contract
Requires Core identity, membership, authorization, context, approval, data/media and scoring contracts. Uses Module Manager and optional add-ons through approved connectors. Chapter ID immutable; associations reference authoritative records. SuperAdmin governs lifecycle, domains and official project/challenge approvals; assigned Chapter Admins and Moderators may edit hero within scope.
## Lifecycle and domains
Draft, active, inactive and archived; preserve memberships and history, block joins when inactive/archived. Canonical hostname, short hostname and branded redirect are configurable; DNS/TLS and cross-domain SSO require verification. NYC: newyorkcity.theindiefilmcollective.org, nyc.tifc.cc, tifc.link/nyc. Garden State and London mappings remain as v0.3. No per-chapter deployment.
## Shared experience
Events, Rooms, Crews, Projects, Challenges, Job Board, Screening Room, Rough Cuts, Festivals, Indie MDb, Studio, Member Card, Lab and Mentorship reuse parent capabilities. Lab is parent-owned. Chapter Spark Score consumes shared scoring contract. Official projects/challenges require SuperAdmin approval before activation.
## Acceptance
- Create fourth chapter through UI without code changes; all domain aliases resolve correct context.
- One member joins multiple chapters; scoped hero editing and private records enforced server-side.
- Official projects/challenges cannot activate before approval; audit decisions.
- Archive/restore preserves membership and linked Space; no destructive cleanup.
## Evidence and gaps
PR #3 archive API merged; PR #2 archive UI remains draft at inspected snapshot. This does not prove live migration or deployment. Existing screenshot evidence and roster discrepancies retained in v0.3. Verify source/schema, DNS, SSO, scoped shared modules and deployment before acceptance.
