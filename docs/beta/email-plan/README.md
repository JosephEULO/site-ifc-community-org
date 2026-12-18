# Email plan

One file per email. **Nothing is sent to members until the owner reads and approves it**; test sends go to the owner only.
Real sends go through Brevo, which also records opens and clicks.

## Founding Members (sign up before Jan 1)

| Email | When | Status |
|---|---|---|
| [0. Sign-up confirmation](00-signup-confirmation.md) | Instantly, when someone signs up on the front site | ✅ Design and copy approved |
| [1. Welcome home](01-welcome-home.md) | Day 0: when the member is invited in | ✅ Design approved |
| [2. Your front door](02-your-front-door.md) | Day 2 | Drafted in the old design |
| [3. Find your people](03-find-your-people.md) | Day 4 | Drafted in the old design |
| [4. How to earn your year](04-how-to-earn-your-year.md) | Day 7 | ⚠️ Drafted in the old design |
| [5. Show us your work](05-show-us-your-work.md) | Day 12 | Drafted in the old design |
| [6. A note from Joseph](06-a-note-from-joseph.md) | Day 21 | Drafted in the old design |
| [7. Beta begins: Phase 1, Desktop](07-beta-begins.md) | Jan 1, 2027 (sent to everyone) | ⚠️ **Rewrite needed |
| [A. You earned points](A-you-earned-points.md) | Triggered: when the team confirms a bug or plans an idea | Drafted in the old design |
| [B. You reached a new level](B-new-level.md) | Triggered | Drafted in the old design |
| [C. We miss you](C-we-miss-you.md) | Triggered: 7 days before an account is hibernated | Drafted in the old design |

## Beta Testers (sign up from Jan 1)

See [beta-series.md](beta-series.md).

## Shared design

- Dark background, gold accent `#fcc01a`, colours set with `bgcolor` and inline styles so Gmail keeps them.
- Phone layout by media-query classes; desktop-only parts hidden on phone.
- **Signature block**: photo, name and title, phone, email, website, *Save my contact* button,
  **FOLLOW MY WORK** icons (Instagram, Facebook, LinkedIn, Vimeo, IMDb, website, portfolio) that turn
  their platform colour on hover.
- **Footer** (compact, no logo): follow the collective (Facebook group · WhatsApp), company and mailing address,
  why you got this, Unsubscribe.

## Placeholders (public repo, R-002)

`{{FIRST_NAME}}`, `{{INVITE_CODE}}`, `{{POINTS}}`, `{{LEVEL}}`, `{{WHATSAPP_FOUNDING_URL}}`, `{{WHATSAPP_BETA_URL}}`, `{{SENDER_PHONE}}`.
Private links and images are supplied at send time and never committed.
