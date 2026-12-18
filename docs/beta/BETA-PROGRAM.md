# Beta program

Status: **design agreed, not built.** Owner decisions are marked ✅. Open items are listed at the end.

## Stages ✅

| Stage | When | Who | Collective+ reward |
|---|---|---|---|
| Founding Members | now to Dec 31, 2026 | everyone who signs up before Jan 1 | up to 12 months, +6 effort bonus (18 max) |
| Beta Testers | from Jan 1, 2027 | sign up, then **wait for an invite** | up to 6 months, +6 effort bonus (12 max) |
| Public launch | target **Mon Apr 19, 2027** | everyone | none |

## Phases ✅

Three kinds of testing: **Desktop, Tablet, Mobile.**

| Phase | Dates (target) | Focus |
|---|---|---|
| 1. Desktop | Jan 1 to Jan 31 | Every module on a computer |
| 2. Mobile | Feb 1 to Mar 14 | Phones |
| 3. Tablet | Mar 15 to Apr 4 | Tablets |
| 4. Release candidate | Apr 5 to Apr 18 | Final pass on everything |

A phase moves on only when no serious bug has been open for 2 weeks, so dates can slip.
Testers tick every device they use (default, owner has not chosen otherwise).

## Collective+ ✅

**Membership is always free.** What testers earn is **Collective+**: free months of one of the
extra options, **Collective+ Emerging, Collective+ Talent, Collective+ Creator, or Collective+ Talent & Creator**
(the member chooses). Write it **Collective+**, say it "Collective Plus". Where a "+" can't be used
(web addresses, hashtags), use **plus**: `/plus`, `#CollectivePlus`. Never call it "paid membership".

## Rewards ✅

The community comes first. Testing is **optional, encouraged and rewarded**.

- **Testing earns Collective+.** Bug reports, confirmed fixes and finished To test items earn
  *Beta points*. Beta points unlock free months of Collective+.
- **Community earns recognition, never Collective+.** Posting, helping and welcoming people
  earns *community points*, badges and a community level.

### Collective+ steps (testing only)

✅ One free month of Collective+ per step: **12 steps for Founding Members, 6 for Beta Testers.**
✅ Thresholds approved. Both start from the same table; Beta Testers stop at step 6.

| Step | Beta points | Founding | Beta |
|---|---|---|---|
| 1 | 25 | 1 month | 1 month |
| 2 | 60 | 2 | 2 |
| 3 | 100 | 3 | 3 |
| 4 | 150 | 4 | 4 |
| 5 | 200 | 5 | 5 |
| 6 | 260 | 6 | 6 (max) |
| 7 | 320 | 7 | |
| 8 | 390 | 8 | |
| 9 | 460 | 9 | |
| 10 | 540 | 10 | |
| 11 | 620 | 11 | |
| 12 | 700 | 12 (max) | |

### Effort bonus ✅

Up to **6 extra months** on top of the base cap: **Founding 18 months max, Beta Testers 12 months max.** Testing only.

| How | Extra months |
|---|---|
| **Bonus steps:** keep earning after the cap; every 100 Beta points past it (Founding: from 700, Beta: from 260) | +1 each, up to +4 |
| **Every phase:** tested in all four phases (Desktop, Mobile, Tablet, Release candidate) | +1 |
| **Tester of the Phase:** named by the team in any phase | +1 |

### Beta points per action ✅

Points count only after the team confirms them.

| Action | Points |
|---|---|
| To test item finished (works or problem found), per device | 2 |
| Item nobody has tested yet | +2 |
| Bug confirmed: minor / major / critical or security | 5 / 10 / 20 |
| Clear steps, screenshot or video that let us reproduce it | +3 |
| Duplicate of a bug already reported | 1 |
| Fix checked ("✓ Works for me" on a fixed bug) | 2 |
| Idea accepted / idea shipped | 5 / +5 |
| Every To test item in a phase done on one device | +10 |

To stop farming, To test points cap at 20 a day.

### Multipliers ✅

Multipliers raise **points, never months**. The caps (18 Founding, 12 Beta, effort bonus included) always hold.

| Multiplier | When |
|---|---|
| ×2 Phase focus | testing the current phase's device (Desktop in January, Mobile Feb–Mar, Tablet Mar–Apr) |
| ×2 Bug bash | weekends the team announces |
| ×1.5 Streak | tested in every week of the phase so far |
| ×2 Release candidate | Apr 5 to Apr 18 |

Only the highest one applies to an action; they do not stack.

### Community levels (recognition only) ✅

| Level | Community points |
|---|---|
| Spark | 25 |
| Rising | 75 |
| Thriving | 150 |
| Inspiring | 300 |
| Legacy | 500, and active in every phase |

Other recognition: badges, a Community MVP each phase, and a name in the launch **End Credits**.

## Pages ✅

| Page | Who sees it |
|---|---|
| `/beta`: what the program is, phases, how to earn | public |
| `/changelog`: fixes and features, crediting who reported them | public (comment counts only) |
| **Beta HQ** (members-only hub): tabs *To test*, *Leaderboard*, *My scorecard*, *What's new* | members |

Credit is **opt-out**: a member can turn off public credit in settings.

### Changelog comments ✅
Members can comment on each changelog item, add 👏, or tap **✓ Works for me**. A comment can be
turned into a bug report ("⚠ Report as bug"). Team replies are highlighted.

### To test ✅
Assignment cards for the current phase with **✓ It works / ⚠ Found a problem / Skip**, a
comment thread on each, and a +2 bonus for items nobody has tested yet.

### Leaderboard ✅
Tabs: This phase, Most helpful, Top collaborators, Community builders, Bug hunters, All time.
Members can **cheer** each other: one cheer per person per day, cheers earn no points.

## Build plan

Each step is its own pull request, behind its own switch (all off until the owner turns them on).

| # | Build | Needs |
|---|---|---|
| 1 | **Beta points ledger**: confirmed actions, points per action, multipliers (highest only), 20-a-day To test cap, audit trail | — |
| 2 | **Rewards engine**: 12 / 6 steps, effort bonus (+4 bonus steps, +1 every phase, +1 Tester of the Phase), 18 / 12 month caps, team approval before months are granted | 1 |
| 3 | **Beta HQ › My scorecard**: points, current step, next step, months earned, active multiplier | 1, 2 |
| 4 | **Beta HQ › To test**: assignments per phase and device, ✓ It works / ⚠ Found a problem / Skip, comments | 1 |
| 5 | **Beta HQ › Leaderboard** with cheers (1 a day, no points) | 1 |
| 6 | **`/changelog`** with credit (opt-out), comments, 👏, Works for me, Report as bug | 1 |
| 7 | **`/beta`** public page | 2 |
| 8 | **Super Admin**: confirm reports and set severity, name Tester of the Phase, announce bug bash weekends, approve rewards | 1, 2 |
| 9 | **Emails**: Founding 1–7 and A–C rewritten, Beta B0–B7, phase-start emails (owner approves each before sending) | 2 |

## Switches to add (R-001)

Each gets a toggle in both Super Admin areas and starts **off**:

`beta_points`, `beta_rewards`, `beta_page`, `changelog`, `changelog_comments`, `beta_hq`, `beta_leaderboard`,
`beta_to_test`, `beta_to_test_comments`, `beta_leaderboard_cheers`

## Open decisions

None right now.

## Decided

- Beta Members WhatsApp group: "ifc | Beta Testers Group" (`{{WHATSAPP_BETA_URL}}`). It is the group earlier drafts used as the general group.
- `demo_content` stays **on** so members can see how features work and look while testing.
