# DRAFT — not in effect

# Legal review checklist (LEGAL-003, Dec 20, 2026)

For the lawyer reviewing the drafts in this folder: privacy-policy-v0.3.md, terms-of-service-v0.2.md and
account-deletion-v0.2.md. None of them is live. The live texts are in community-app/src/legal/ (copied to the website's
legal/ folder). Each item below is a question to answer or a decision to make before the drafts can go live.

## 1. Teens (13 to 17), COPPA and New York

- [ ] Both drafts keep the Services 18+. A bracketed placeholder section for teens 13 to 17 is marked "[PENDING LEGAL REVIEW — not live]". Decide whether a teen program opens at all, and if so, write those sections.
- [ ] COPPA: confirm no one under 13 can join, and what to do if we learn a child under 13 signed up.
- [ ] Parent or guardian consent for 13 to 17: which states require it, and how it is verified.
- [ ] New York placeholder: New York's rules for minors online (for example the SAFE for Kids Act and the New York Child Data Protection Act) and any similar state laws. Decide whether teen accounts can be offered to New York residents, and what changes (feeds, notifications, data use).
- [ ] What teen accounts can't do (for example messaging adults they aren't connected with), and who can see a teen's profile.
- [ ] Safeguarding: background checks for adults who work with teens, mandatory reporting, and the youth Incubator program terms.

## 2. AI provider disclosure

- [ ] Privacy Policy section 8 lists the AI providers the code can call (cloudflare/data/src/modules/aiFailover.js): Cloudflare Workers AI, Groq, Regolo.ai, Alibaba Model Studio (Singapore), Google Gemini, OpenRouter free models, Scaleway; paid only when allowed: Anthropic (Claude API) and OpenAI; test only: Cohere trial and NVIDIA NIM. Confirm the final list and which ones are actually switched on.
- [ ] Each provider's data terms: whether it keeps or trains on what it's sent (Gemini's free tier may; NVIDIA keeps it). Decide whether any of these is acceptable for member content, and whether members must be told before their content goes to a provider that trains on it.
- [ ] Cross-border transfer: Alibaba Model Studio runs in Singapore. Confirm the disclosure and any transfer terms needed.
- [ ] The AI Moderator: confirm the description of what it can decide by itself (reminder, warning, hold up to 7 days) and whether any state law on automated decisions requires more notice or an opt-out.

## 3. Email tracking consent

- [ ] Brevo open and click tracking on the sign-up email series (migrations/0063_email_tracking.sql, kept 12 months). Decide whether a notice in the Privacy Policy is enough or whether consent is needed (for example for visitors from the EU or UK, or under state law).
- [ ] Confirm the daily staff summary email contains only what staff need.
- [ ] Confirm the unsubscribe wording and that account and safety emails are correctly treated as transactional.

## 4. AI voice disclosure

- [ ] "Listen to this email": the email is read in an AI voice cloned from the founder's voice with ElevenLabs. Confirm the founder's written consent is on file and covers this use.
- [ ] Confirm the listen page labels the voice as AI-generated, and whether the email itself must say so.
- [ ] What ElevenLabs keeps (the email text, which may include the member's first name) and for how long; how long our recordings are kept.
- [ ] Website read-aloud uses pre-recorded Cloudflare Workers AI (Deepgram Aura) voices from our own page text; confirm no visitor data is involved.
- [ ] Any state law on synthetic voices or deceptive media that applies.

## 5. Charitable solicitation and donation wording

- [ ] Federal 501(c)(3) recognition is pending. Never say donations are "tax-deductible" until it is granted; confirm the wording in Terms section 3 and on every donate button and receipt.
- [ ] Charitable solicitation registration: New Jersey (Charitable Registration and Investigation Section) and any other state where donations are asked for online. Confirm registration status and any required disclosure statements.
- [ ] Donation receipts and record retention (Privacy Policy section 10: proposed 7 years).

## 6. Paid plans (Collective+)

- [ ] Price, renewal period, cancellation method and refund terms for each Collective+ level, shown before purchase.
- [ ] Automatic renewal laws (for example New Jersey's and other states' auto-renewal rules, and the FTC's rules): notice, consent and easy online cancellation.
- [ ] What happens to a paid level when an account is hibernated, suspended or deleted.
- [ ] Sales tax on memberships, if any.

## 7. Rewards, points and referrals

- [ ] Confirm points and badges have no cash value. If any reward has a cash value or is a prize, check sweepstakes and contest rules and tax reporting.
- [ ] Referral rewards: confirm no rule makes invites "paid endorsements" that need disclosure.

## 8. Hosting, storage and retention

- [ ] Confirm Cloudflare D1 and R2 storage locations (expected United States).
- [ ] Confirm the old Supabase project holds no member data, and when it was or will be deleted.
- [ ] Approve the proposed retention schedule (Privacy Policy section 10). Bracketed numbers are proposals.
- [ ] Deletion keeps the member's name as plain text on credits in other people's projects. Confirm this is acceptable under deletion rights in the states we serve, or whether a member can ask for that too to be removed.

## 9. Website and community wording

- [ ] The live Terms differ in one line: the community says "The free Community level", the website "The Community Member tier". The draft uses the community's wording; both copies must match once approved.
- [ ] State privacy rights to list in Privacy Policy section 14, based on where members live.
- [ ] Copyright complaint process and designated agent (Terms section 6).
