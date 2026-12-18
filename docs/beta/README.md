# Beta program, onboarding emails and test plan

Membership is always free; testers earn **Collective+** (free months of extra options). Design docs for the move from **Founding Members** to **Beta Testers** to **public launch**.
Nothing here is built yet. These files record what the owner has decided so far, the open
questions, and the mockups the build will follow.

| File | What it is |
|---|---|
| [BETA-PROGRAM.md](BETA-PROGRAM.md) | Stages, phases and dates, rewards, pages, comments, cheers, the switches to add |
| [EMAIL-SERIES.md](EMAIL-SERIES.md) | Every onboarding email, the design rules, WhatsApp link rules, tracking icons |
| [TEST-CHECKLIST.md](TEST-CHECKLIST.md) | How the module test checklist works |
| `mockups/beta-pages.html` | Clickable mockup: Beta page, Changelog, To test, Leaderboard |
| `mockups/test-checklist.html` | All 100 module switches and 6 unmerged features, in plain English, with Desktop / Tablet / Mobile ticks |
| `mockups/email-tracking-card.html` | Email tracking icons on the admin sign-up card |
| [email-plan/](email-plan/README.md) | One file per email: when, who, subject, content, to do |
| `emails/signup-confirmation.html` | Email 0, approved design |
| `emails/welcome-home.html` | Email 1, approved design |

Open the HTML files in a browser. The mockups use made-up members only.

## Privacy (R-002)

This repository is public. Private values are placeholders and must come from the sending
system, never from this repo:

- `{{WHATSAPP_FOUNDING_URL}}`: the private Founding Members group link
- `{{SENDER_PHONE}}`, `{{SENDER_PHONE_E164}}`: the sender's phone number
- `{{FIRST_NAME}}`, `{{INVITE_CODE}}`: per-member values

Images are referenced as `cid:attN` and are not committed. The handwritten signature, the
sender photo, the contact card file and the WhatsApp QR code (it encodes the private link)
stay out of the repo on purpose. See the image map in [EMAIL-SERIES.md](EMAIL-SERIES.md).
