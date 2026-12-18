# Onboarding email series

**Nothing is sent to members without the owner reading and approving it.** Test sends go to the owner only.
Real sends go through the site's email provider (Brevo), which also records opens and clicks.

## Founding Members and Beta Testers

Each email now has its own file in [email-plan/](email-plan/README.md).

| # | Email | Status |
|---|---|---|
| 0 | Sign-up confirmation | ✅ approved |
| 1 | Welcome home | ✅ design approved |
| 2–6 | Front door, Find your people, Earn your year, Show us your work, A note from Joseph | old design |
| 7 | Beta begins: Phase 1, Desktop | rewrite needed |
| A–C | Points earned, New level, We miss you | old design |
| B0–B7 | Beta Tester series | not written |

## Design rules (both series)

- Dark background with gold accent `#fcc01a`. Colours set with `bgcolor` plus inline styles so Gmail keeps them.
- Phone layout by media-query classes; desktop-only parts use `display:none` on phone.
- Signature block: photo, name, title, phone, email, website, *Save my contact* button,
  then **FOLLOW MY WORK** with Instagram, Facebook, LinkedIn, Vimeo, IMDb, website and portfolio.
  Icons change to each platform's colour on hover (LinkedIn uses the lighter `#70B5F9` so it
  stands apart from Facebook).
- Compact footer, no logo: follow links, company and mailing address, why you got this, Unsubscribe.

## WhatsApp links

- Founding emails use the private **Founding Members** group (`{{WHATSAPP_FOUNDING_URL}}`), with a
  QR code on desktop and a "please don't share or forward" note.
- Beta emails use the **ifc | Beta Testers Group** (`{{WHATSAPP_BETA_URL}}`).
- Links are never committed to this repo.

## Images (`cid:attN`)

0 logo · 1 sender photo · 2 hero · 3 handwritten signature · 4–7 contact icons ·
8–13 white social icons · 14–19 hover-colour icons · 20–21 globe (white, hover) · 22 WhatsApp QR · 23 lock.
Photo, signature, contact card and QR are private and are supplied at send time.

## Tracking icons on the admin sign-up card

One small icon per email on each member's card: grey = not sent, white = sent,
gold = opened, green = clicked, red = bounced. Hover shows the send, open and click times.
Mockup: `mockups/email-tracking-card.html`. **Not built yet**; needs the email provider connected.
