# Teen (13-17) Membership Workflow

**Status:** planned, not built. **Beta launch stays 18+, exactly as built today.** Everything here ships behind switches that start **off** (R-001), and turning the main switch on is the owner's decision after a youth-safety lawyer signs off ([LEGAL-REVIEW.md](LEGAL-REVIEW.md)).

> **A lawyer must review this before launch.** Nothing in these documents is legal advice. Every age, state and country rule is a setting that a lawyer fills in, marked "needs legal review" until they do. The code holds no legal conclusions.

Task: TEEN-001. Plan written 2026-12-18 by Claude Code (cloud). Branch `agent/claude-code/teen-001-membership-plan`.

## Today (what does not change while the switch is off)
- The Join page makes an account after the person ticks the Terms box. It never asks for a date of birth.
- The Terms of Service (section on eligibility) and the Privacy Policy (section 10, Children's privacy) say the community is for people **18 and older**, and that a youth program needs its own safeguarding, guardian consent and youth privacy notice first.
- So the teen workflow is a **new front door and a new set of limits**, not a change to how adults join. While `teen_membership` is off, no screen, route or table from this plan is visible or reachable, and the adult flow is byte-for-byte the same.

## The workflow
```
Join page (switch teen_membership on)
  │
  ├─ "Date of birth" (day / month / year, not a checkbox)
  │     + "Where do you live?" (country, and US state)  → jurisdiction rules (module 04)
  │
  ├─ Under 13 ─────────► "Sorry, you need to be 13 or older." Nothing is stored:
  │                       no account, no email, no birth date, no log line with the date.
  │
  ├─ Blocked place ────► "We can't offer teen accounts where you live yet." Nothing stored.
  │   (a state/country set to "blocked" or "needs legal review" in module 04)
  │
  ├─ 18 or older ──────► the adult Join flow, unchanged (Terms box, Code of Conduct, profile).
  │
  └─ 13-17 ────────────► teen account created LOCKED (status pending_guardian)
        │                 stores only: birth date (restricted table), place, guardian email
        │
        ├─ Guardian gets a consent link (queued in the email outbox; the owner turns sending on)
        │     Guardian page: "I am this person's parent or legal guardian" + reads and agrees to
        │     the teen terms (version N) + the teen privacy notice
        │
        ├─ No answer in X days (setting) ─► pending account and its data are deleted
        ├─ Guardian says no ──────────────► account and data deleted, guardian told
        │
        └─ Guardian agrees ─► consent record (who, when, terms version, how verified)
              │
              ▼
        Teen account UNLOCKED with teen limits (modules 05-09) always on:
          • messages: teen-to-teen only; no adult private messages either way
          • profile: hidden from search, no city, birthday or contact details
          • no casting calls, jobs, paid work, Sweat Equity or Actor's Bill of Rights
          • events: online, or in person with a parent / approved adult; never alcohol
          • no ads, no tracking, no marketing email, minimum data
        Home: Young Filmmakers Lab (module 10), mentors vetted (module 11)
        Safety: report a concern → safeguarding lead (module 12)
              │
              ▼
        18th birthday (daily job, module 13)
          "You're 18. Agree to the adult Terms to become a full member."
          They agree themselves ─► full membership; teen limits lift; guardian record closed
          Until they agree ─────► they stay a teen member with teen limits
```

## The modules
Each has a folder with a **BUILD-PLAN.md** and a **TEST-PLAN.md**.

| # | Module | Switch (R-001, off) | Level | What it is |
|---|---|---|---|---|
| 01 | [Teen policy core](modules/01-teen-policy-core/BUILD-PLAN.md) | `teen_membership` | module | The main switch, the age band on every account, and one shared check (`teenPolicy`) every other module asks |
| 02 | [Age at the door](modules/02-age-gate/BUILD-PLAN.md) | `teen_age_gate` | feature of `teen_membership` | Date of birth at Join; under 13 refused with nothing stored |
| 03 | [Guardian consent](modules/03-guardian-consent/BUILD-PLAN.md) | `teen_guardian_consent` | feature | Guardian email, consent page, consent records, the locked account |
| 04 | [Place rules](modules/04-jurisdiction-rules/BUILD-PLAN.md) | `teen_jurisdiction_rules` | feature | Per-state and per-country settings, each marked "needs legal review" |
| 05 | [Safe messaging](modules/05-teen-safe-messaging/BUILD-PLAN.md) | `teen_safe_messaging` | feature | No private messages between adults and teens; tagging and the Lounge |
| 06 | [Private teen profiles](modules/06-teen-profile-privacy/BUILD-PLAN.md) | `teen_profile_privacy` | feature | Hidden from search; no city, birthday or contact details |
| 07 | [No paid work or agreements](modules/07-teen-opportunity-limits/BUILD-PLAN.md) | `teen_opportunity_limits` | feature | Casting, jobs, paid roles, Sweat Equity, Actor's Bill of Rights |
| 08 | [Safe events](modules/08-teen-event-safety/BUILD-PLAN.md) | `teen_event_safety` | feature | Online, or in person with a parent / approved adult; no alcohol |
| 09 | [Minimum data, no ads](modules/09-teen-data-minimization/BUILD-PLAN.md) | `teen_data_minimization` | feature | No ads, tracking, marketing email or AI-guide outreach; data kept to the minimum |
| 10 | [Young Filmmakers Lab](modules/10-young-filmmakers-lab/BUILD-PLAN.md) | `young_filmmakers` | feature | Teen-only rooms, challenges, Rough Cuts feedback from vetted mentors |
| 11 | [Vetted adults](modules/11-adult-vetting/BUILD-PLAN.md) | `youth_adult_vetting` | feature | Background check and safeguarding training as recorded statuses |
| 12 | [Safeguarding operations](modules/12-safeguarding-operations/BUILD-PLAN.md) | `safeguarding` | feature | Named lead, report a concern, escalation policy, audited moderator access, insurance check |
| 13 | [Turning 18](modules/13-turning-18/BUILD-PLAN.md) | `teen_turns_18` | feature | Daily check; the member agrees to the adult Terms themselves |

## Build order
Each row is one small pull request, behind its switch, off. "Before launch" means `teen_membership` cannot be turned on until it is merged and its switch is on.

| Phase | Modules | Why this order | Before launch? |
|---|---|---|---|
| 0 Foundation | 01 core, 04 place rules | Everything else asks `teenPolicy`, and the age gate needs the place rules | Yes |
| 1 The door | 02 age gate, 03 guardian consent | A teen can't exist without them | Yes |
| 2 Safe by default | 05, 06, 07, 08, 09 | The limits must exist before the first teen account | Yes |
| 3 People and process | 11 vetted adults, 12 safeguarding | Mentors and a named lead before any teen space opens | Yes |
| 4 A home | 10 Young Filmmakers Lab | Needs 05, 06, 11, 12 | Yes (an empty space is fine at launch) |
| 5 Growing up | 13 turning 18 | Needed within a year of the first teen joining, built before launch anyway | Yes |

Sizes: 01 M, 02 S, 03 M, 04 S, 05 M, 06 M, 07 S, 08 M, 09 S, 10 M, 11 S, 12 M, 13 S (S about a day, M a few days, including tests).

## Rules every teen module follows
- **Off means invisible.** Every switch starts off; a missing switch row reads as off. While `teen_membership` is off, nothing changes for anyone.
- **Fail closed for teens.** A teen's limits come from `teenPolicy` (module 01) and apply to **every** account with the teen age band, whatever the feature switches say. Turning a feature switch off hides its screens; it never loosens a teen's limits.
- **Interlock.** `teen_membership` refuses to turn on until 02-09, 11 and 12 are on and the place rules have at least one place marked "reviewed". While teen accounts exist, those switches refuse to turn off (the Super Admin sees why).
- **No hardcoded law.** Ages, consent ages, blocked places and retention periods are settings (module 04), each with a review status and reviewer note.
- **Audit everything staff do**, including a moderator reading a teen space (module 12).
- **Never print member data.** Admin screens show counts, not names, unless a staff member opens one case on purpose (audited).
- **No email to anyone until the owner says so.** Guardian emails go to the outbox like every other email and follow the existing sending switches.
- Hidden, trashed, deleted and hibernated members never appear; blocks are respected.
- Words in English, Spanish, French and Portuguese.

## Existing modules this touches
| Existing module (where) | Teen module | What changes, only for teens or only while the switch is on |
|---|---|---|
| Sign-up: `cloudflare/data/src/auth/accounts.js` (`signInProven`, `newAccountStatements`) and the Join page | 02, 03 | Date of birth and place asked before an account is made; teen accounts start locked; teens are **not** auto-joined to the Lounge |
| Invite-only join (PR #98, `invite_only_join`, `inviteFrontSignup.js`) | 02, 03 | An invite is checked **after** the age gate; a teen invite still needs guardian consent. The website request card needs the same date-of-birth question when both switches are on |
| Onboarding / welcome (`onboarding.js`, `src/features/onboarding`), Code of Conduct gate (PR #89), Required profile (PR #90) | 03, 06, 13 | Teens get the teen Code of Conduct version; profile steps skip city and contact fields; the 18th-birthday agreement reuses the agreement-gate pattern |
| Direct messages and Lounge (`modules/chat.js`: `canMessageMember`, `sendDirectMessage`, `messageRecipients`, `/lounge`) | 05 | Adult-teen messages refused both ways; recipients list filtered; teens see a teen lounge, not the adult Lounge |
| Spaces / Rooms (`modules/spaces.js`, `roomFeatures.js`, `greenRooms.js`) | 05, 10, 12 | New space kind `teen`; adults other than vetted mentors and staff can't join; staff reads audited |
| Events (`modules/events.js`, `chapterMeetups.js`) | 08 | New fields `audience` and `has_alcohol`; teens see online events and in-person events marked teen-safe |
| Casting, jobs, projects, agreements (`listings.js`, `projects.js`, `projectDetails.js`, Sweat Equity and Actor's Bill of Rights screens) | 07 | Teens can't see or apply to paid work, can't post, can't sign agreements |
| Profiles and search (`profiles.js`, `members.js`, `people.js`, `community.js` discovery, front site `frontSite.js`) | 06 | Teen profiles never in Members search, suggestions, Discover or the public site; no city, birthday or contact links |
| Notifications and email (`notify.js`, `email.js`, `outreach.js`, newsletters in `senders.js`) | 03, 09, 12 | Guardian emails via the outbox; teens excluded from marketing, newsletters and outreach |
| AI guides (`modules/guides.js`) | 09 | Guides never message or email teens |
| Moderation and reports (`chat-reports` in `chat.js`, `support.js`, `audit.js`) | 12 | New "report a concern" kind routed to the safeguarding lead; moderator access to teen spaces audited |
| Badges, points, Collective+ (`badges.js`, PRs #92/#96/#97) | 09 | No leaderboards with teen names shown to adults; Collective+ paid options not sold to teens (needs legal review) |
| Admin › Modules, both Super Admin areas (`adminStore.ts`, `groups.ts`, `hierarchy.ts`, `moduleCatalog.js`) | all | 13 new switches registered, off |

## Redundancies and overlaps (called out so we don't build twice)
- **"Youth Filmmaker Incubator"** in the current Terms and Privacy Policy is the same idea as the **Young Filmmakers Lab** (module 10). One program, one name: the owner picks the name, and the Terms and Privacy Policy wording is updated by the lawyer, not by us.
- **Mentors:** Collective+ plans a Mentorship module (`docs/collective-plus`, module 06, on branch `claude/beta-program-docs-1797569802`). Teen mentors are those same mentors **plus** a vetted status (module 11). Build vetting as a status any module can read; don't build a second mentor system.
- **Rough Cuts feedback:** reuse Rough Cuts (`roughCutEvents.js`) and its comments. The teen version is only "who may comment" (vetted mentors and teens) and "where" (inside the teen space).
- **Challenges:** reuse Challenges (`challenges.js`) with an audience of teens; no separate teen challenge engine.
- **Agreement gates:** the Code of Conduct gate (PR #89) already does "read, tick, agree, version". The guardian consent and the 18th-birthday adult-terms agreement reuse its versioning pattern; they don't copy its code.
- **Reports:** the existing message report (`/chat-reports`) and Report a bug stay. "Report a concern" is a new kind in the same queue, flagged urgent and routed to the safeguarding lead, not a new inbox.
- **Block and "who can message me"** already exist (`who_can_message` in `account_settings`). The teen rule is stricter and sits on top: a teen's setting can't widen it.
- **Account hibernation** (PR #95): a hibernated teen stays a teen; hibernation doesn't skip the 18th-birthday agreement.

## Owner decisions (answered 2026-12-18)
1. **Program name: Filmmaker Incubator** (the name already in the Terms). Shown as a setting with translated words so it can change later; modules and docs say "Young Filmmakers Lab" only as the working title of module 10.
2. **Date of birth: new members only.** Existing members are not asked; they ticked the 18+ Terms. Module 02 applies only to accounts created after `teen_membership` is turned on.
3. **Parents: no dashboard at launch.** Guardians can withdraw consent and request deletion (module 03); they do not see posts, messages or activity.
4. **Collective+: same as adults, paid by a guardian.** Teens may hold Collective+ options and reward months; any purchase for a teen is made and agreed to by the guardian. Still needs the lawyer's answer (LEGAL-REVIEW F5) before launch.
5. **Safeguarding lead: the owner, for now.** A deputy must still be named before launch (module 12 interlock).
6. **Background checks: record status only for now, provider later.** No provider integration at launch; the status table keeps a provider-name field so a provider can be connected in a future module.

Recorded in BUILD-PLAN.md (TEEN-001). Nothing here is legal advice; items 4 and 6 still go through LEGAL-REVIEW.md.
