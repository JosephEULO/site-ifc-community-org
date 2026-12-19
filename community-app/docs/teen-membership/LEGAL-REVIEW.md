# Legal review checklist: Teen (13-17) Membership

**The `teen_membership` switch stays off until a youth-safety lawyer has answered every question below in writing and the owner has recorded that approval.** Nothing in this plan is legal advice. Where the plan proposes a default, it is a starting point for the lawyer, not a conclusion.

How to use this list: the lawyer answers each item; the answer is copied into the matching setting in Admin › Teen membership › Place rules (module 04) or into the teen documents, with the reviewer's name and date. An item is done only when its setting shows **Reviewed**.

## A. Eligibility and age
- [ ] A1. Is 13 the right minimum age everywhere we operate, or do some places need a higher minimum?
- [ ] A2. Is a self-declared date of birth enough at the door, or is stronger age assurance required (and where)?
- [ ] A3. When someone under 13 is refused, may we keep anything at all (for example a hashed, short-lived marker to stop them retrying with a different birth date)? The plan currently stores **nothing**.
- [ ] A4. What do we do if we learn after the fact that a member is under 13, or is a teen who joined as an adult? (Proposed: lock the account, delete within a set number of days, record only that a deletion happened.)
- [ ] A5. Is the age of majority 18 everywhere we operate for the "turning 18" upgrade, or does it vary (for example 19 or 21 in some places)?

## B. Parental / guardian consent
- [ ] B1. Which consent method is acceptable: email plus guardian confirmation (proposed), or something stronger (a verifiable parental consent method under COPPA-style rules, ID check, card check)?
- [ ] B2. For which ages is guardian consent required in each place (for example GDPR member-state ages 13-16; UK)? Is consent needed for all 13-17s everywhere? (Proposed default: yes, all 13-17, everywhere.)
- [ ] B3. What must the consent record contain, and for how long must we keep it after the account closes?
- [ ] B4. How long may a pending account (waiting for a guardian) exist before we delete it? (Proposed: 14 days.)
- [ ] B5. Can a guardian withdraw consent, and what must happen then (delete, lock, export)?
- [ ] B6. Must the guardian be able to see, export or correct their teen's data? Do we need a parent dashboard?
- [ ] B7. What happens on a disputed guardianship (two parents disagree; a guardian claims they never consented)?
- [ ] B8. When the teen terms change, must every guardian consent again?

## C. US state laws on minors and social media (these change often in court)
- [ ] C1. For each state with a minors-online or social-media law (including Florida, Utah, Texas, and any others the lawyer identifies), is the IFC community covered? Is it a "social media platform" under that law?
- [ ] C2. For each covered state: allow, allow with extra steps (what steps), or block teen accounts?
- [ ] C3. Which of those laws are currently enjoined or under challenge, and how should we treat them while they are?
- [ ] C4. How do we decide where a member lives: self-declared at join (proposed), network location as a hint, or both?
- [ ] C5. Who watches for changes, and how often do these settings get re-reviewed? (Proposed: each setting has a "review by" date; the Super Admin sees it when it passes.)

## D. Outside the US
- [ ] D1. EU / EEA (GDPR article 8): the digital consent age for each country we accept (13-16).
- [ ] D2. UK: does the Age Appropriate Design Code (Children's Code) apply? Which of its standards change our design (high-privacy defaults, geolocation off, nudge techniques, profiling off, parental controls transparency)?
- [ ] D3. Any other countries to block or treat specially? Default for a country nobody has reviewed: **blocked** (proposed).

## E. Privacy and data
- [ ] E1. The teen privacy notice: wording, and who approves it.
- [ ] E2. Is our data list for teens the minimum (birth date, place, guardian email, consent record, normal profile minus city and contact)? Should we store only birth year and month?
- [ ] E3. Retention for each item, including after the member turns 18 and after deletion.
- [ ] E4. Confirm: no ads, no sale or sharing of data, no behavioural or marketing tracking, no profiling for teens. Are product analytics (counts only, no identifiers) allowed?
- [ ] E5. Are AI features (translation, AI guides, AI helpers) allowed to process teen content? (Proposed: translation yes, guides never contact teens.)
- [ ] E6. Photos and video of teens: rules for uploading, showing, and removing them, including in Rough Cuts.

## F. Safety design
- [ ] F1. Is "no private messages between adults and teens, ever" right, or must there be any exception (for example a vetted mentor in a staff-visible thread)? The plan currently has **no** exception.
- [ ] F2. Which adults may post in teen spaces (vetted mentors and staff only, proposed), and what vetting is required: background check type, safeguarding training, renewal period?
- [ ] F3. In-person events: what counts as a parent or approved adult being present, and what records must we keep?
- [ ] F4. Must teens be kept off all paid work, casting calls, and agreements (Sweat Equity, Actor's Bill of Rights)? Are there any safe exceptions (for example unpaid school projects)? The plan currently has **no** exception.
- [ ] F5. Collective+ paid options, points and rewards: may teens hold them? Who pays and who agrees?

## G. Safeguarding operations
- [ ] G1. The written escalation policy: when we contact a parent, when we contact police or child protective services, mandatory reporting duties in each place, and who decides.
- [ ] G2. Records: what a safeguarding case file must contain, who may read it, how long it is kept.
- [ ] G3. Moderator access to teen spaces: allowed with audit (proposed); any limits?
- [ ] G4. Insurance: does our current insurance cover youth programs online and in person? What coverage is needed before launch?
- [ ] G5. Staff and volunteer training required before launch.

## H. Documents to draft or update (by the lawyer, not by us)
- [ ] H1. Teen Terms (accepted by the guardian; versioned).
- [ ] H2. Teen privacy notice.
- [ ] H3. Guardian consent text.
- [ ] H4. Teen Code of Conduct (if different from the adult one in PR #89).
- [ ] H5. Updates to the adult Terms of Service and Privacy Policy, which today say the community is 18+ only and name a future "youth Filmmaker Incubator".
- [ ] H6. Escalation policy (G1) and the safeguarding lead's role description.
- [ ] H7. Adult terms a member agrees to at 18 (probably the current Terms).

## Sign-off
| Item | Reviewer | Date | Notes |
|---|---|---|---|
| All of A-H answered | | | |
| Owner approval to turn `teen_membership` on | Owner | | |
