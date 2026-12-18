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

| Beta points | Founding Member | Beta Tester |
|---|---|---|
| 50 | [X] months | [X] months |
| 150 | [X] months | [X] months |
| 300 | [X] months | [X] months |
| 500 | 12 months (max) | 6 months (max) |

Suggested, not approved: Founding 1 / 3 / 6 / 12, Beta 1 / 2 / 4 / 6. Point values per action are placeholders.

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
| **Beta hub** (name open): tabs *To test*, *Leaderboard*, *My scorecard*, *What's new* | members |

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

`beta_page`, `changelog`, `changelog_comments`, `beta_hub`, `beta_leaderboard`,
`beta_to_test`, `beta_to_test_comments`, `beta_leaderboard_cheers`

## Open decisions

1. Beta hub menu name: Beta / Beta HQ / Testing Lab / Build With Us
2. Free months for each Beta points step (table above)
3. Point values per action
4. Beta Members WhatsApp group link
