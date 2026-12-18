# Collective+ modules: build plan

**Membership is always free.** Collective+ adds tools for each creative journey: **Emerging, Talent, Creator, and Talent & Creator**. Testers earn free months of it in the beta.

This folder plans every Collective+ feature that still needs building. Each module has its own folder with a **BUILD-PLAN.md** and a **TEST-PLAN.md**. Nothing here is built yet; each module becomes its own pull request, behind its own switch, off by default (R-001).

## Redundant or merged items
The request listed 23 items. They become **21 modules**:

| Item in the request | What happens |
|---|---|
| Mentorship (listed twice) | One module: [06 Mentorship](modules/06-mentorship/BUILD-PLAN.md) |
| The levels themselves | **Already built** (Emerging Storyteller, Talent, Filmmaker, Studio, with features locked by level). Folded into module 01 |
| Renaming the levels + the combined Talent & Creator option | Both are module [01 Collective+ levels](modules/01-collective-plus-levels/BUILD-PLAN.md) |
| Enhanced IndieMDb profile + IndieMDb project pages | Both need the same connection first: [03 IndieMDb connector](modules/03-indiemdb-connector/BUILD-PLAN.md), then 15 and 21 |

**Built as features of something that already exists, not new systems:**
- **Masterclasses:** an event kind in Events.
- **Table reads:** an event kind in Events, with roles to sign up for.
- **Project spaces:** a private Room per project, reusing Rooms.
- **Beginner-friendly matching:** a flag and suggestions in Projects.
- **Catalyst resources:** a collection in the Resource Library.
- **Availability calendar:** extends the availability status members already have.
- **Limited Studio access** and **Challenge benefits:** mostly settings in module 01, plus small limits.

## Build order
| Phase | Module | Switch | Collective+ option | Size | Needs |
|---|---|---|---|---|---|
| 0 | [Collective+ levels](modules/01-collective-plus-levels/BUILD-PLAN.md) | `collective_plus` | All | M | — |
| 0 | [Collective+ rewards engine (beta step 2)](modules/02-collective-plus-rewards/BUILD-PLAN.md) | `beta_rewards` | All | M | 01, beta_points (PR #96) |
| 0 | [IndieMDb connector](modules/03-indiemdb-connector/BUILD-PLAN.md) | `indiemdb_connector` | Foundation (no member-facing option) | M | — |
| 2 | [Guided learning paths](modules/04-guided-learning-paths/BUILD-PLAN.md) | `learning_paths` | Emerging | L | 01 |
| 2 | [Masterclasses](modules/05-masterclasses/BUILD-PLAN.md) | `masterclasses` | Emerging (some open to all) | S | 01 |
| 2 | [Mentorship](modules/06-mentorship/BUILD-PLAN.md) | `mentorship` | Emerging and Talent (listed twice in the request; it is one module) | L | 01 |
| 3 | [Beginner-friendly collaboration matching](modules/07-collaboration-matching/BUILD-PLAN.md) | `collab_matching` | Emerging | M | 01 |
| 4 | [Indie Film Catalyst resources](modules/08-catalyst-resources/BUILD-PLAN.md) | `catalyst_resources` | Creator | S | 01 |
| 1 | [Casting alerts](modules/09-casting-alerts/BUILD-PLAN.md) | `casting_alerts` | Talent | M | 01 |
| 1 | [Self-tape uploads with an application](modules/10-self-tape-uploads/BUILD-PLAN.md) | `self_tape_uploads` | Talent | M | 01 |
| 1 | [Audition tracking](modules/11-audition-tracking/BUILD-PLAN.md) | `audition_tracking` | Talent (and the poster side for Creator) | M | 01, 10 |
| 3 | [Table reads](modules/12-table-reads/BUILD-PLAN.md) | `table_reads` | Talent and Creator | S | 01 |
| 3 | [Résumé builder](modules/13-resume-builder/BUILD-PLAN.md) | `resume_builder` | Talent (Creator gets a crew version) | M | 01 |
| 3 | [Availability calendar](modules/14-availability-calendar/BUILD-PLAN.md) | `availability_calendar` | Talent and Creator | M | 01 |
| 4 | [Enhanced IndieMDb profile](modules/15-indiemdb-talent-profile/BUILD-PLAN.md) | `indiemdb_profiles` | Talent (and Creator) | M | 01, 03 |
| 4 | [Limited Studio access for Creator](modules/16-studio-creator-access/BUILD-PLAN.md) | `studio_creator_access` | Creator | S | 01 |
| 3 | [Project spaces](modules/17-project-spaces/BUILD-PLAN.md) | `project_spaces` | Creator | S | 01 |
| 4 | [Advanced Rough Cuts tools](modules/18-rough-cuts-advanced/BUILD-PLAN.md) | `rough_cuts_advanced` | Creator | M | 01 |
| 4 | [Challenge benefits](modules/19-challenge-benefits/BUILD-PLAN.md) | `challenge_benefits` | Creator (and Talent & Creator) | S | 01 |
| 4 | [Marketing tools](modules/20-marketing-tools/BUILD-PLAN.md) | `marketing_tools` | Creator | M | 01 |
| 4 | [IndieMDb project pages](modules/21-indiemdb-project-pages/BUILD-PLAN.md) | `indiemdb_projects` | Creator | M | 01, 03 |

Sizes: S about a day, M a few days, L a week or more, including tests.

**Phase 0 comes first:** levels (01) and the rewards engine (02) are what the beta needs by **January 1, 2027**. After that, the casting set (09–11) gives Talent the most value soonest.

## Needs a decision before building
- **Indie Film Catalyst** (08): what it is.
- **Marketing tools** (20), **Challenge benefits** (19), **Advanced Rough Cuts** (18), **Studio for Creator** (16): which parts matter most.
- **Mentors** (06): anyone, or approved by the team.
- **Reward months** (02): do they start at launch or when approved.
