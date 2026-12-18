# Beta program

Status: **design agreed, not built.** Owner decisions are marked ✅. Open items are listed at the end.

## Stages ✅

| Stage | When | Who | Membership reward |
|---|---|---|---|
| Founding Members | now to Dec 31, 2026 | everyone who signs up before Jan 1 | up to 12 months |
| Beta Testers | from Jan 1, 2027 | sign up, then **wait for an invite** | up to 6 months (less than Founders) |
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

## Rewards ✅

The community comes first. Testing is **optional, encouraged and rewarded**.

- **Testing earns membership.** Bug reports, confirmed fixes and finished To test items earn
  *Beta points*. Beta points unlock free months.
- **Community earns recognition, never membership.** Posting, helping and welcoming people
  earns *community points*, badges and a community level.

### Membership steps (testing only)

✅ One free month per step: **12 steps for Founding Members, 6 for Beta Testers.**
Point thresholds are **proposed, not approved**. Both start from the same table; Beta Testers stop at step 6.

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

### Beta points per action (proposed)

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

### Multipliers (proposed)

Multipliers raise **points, never months**, and the 12 and 6 month caps always hold.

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

## Switches to add (R-001)

Each gets a toggle in both Super Admin areas and starts **off**:

`beta_page`, `changelog`, `changelog_comments`, `beta_hq`, `beta_leaderboard`,
`beta_to_test`, `beta_to_test_comments`, `beta_leaderboard_cheers`

## Open decisions

1. Approve the proposed point thresholds, points per action and multipliers

## Decided

- Beta Members WhatsApp group: "ifc | Beta Testers Group" (`{{WHATSAPP_BETA_URL}}`). It is the group earlier drafts used as the general group.
- `demo_content` stays **on** so members can see how features work and look while testing.
