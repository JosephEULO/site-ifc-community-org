# indieMDb — Member, Production, Credit, and IMDb Assistance Workflow

Status: Product specification (proposed)
Organization: Indie Film Collective
Last updated: 2026-11-20

## Purpose
indieMDb is the public-facing independent-film database and professional filmography layer of the Indie Film Collective (IFC). It integrates with IFC production challenges, regular productions, festival screenings, and member accounts. The principle is **enter production information once and carry approved, publishable metadata forward**.

## Identity and membership
- IFC membership is free at the community tier. Every claimed indieMDb person profile requires an IFC member account, using the same persistent member identifier and sign-in.
- A member may have an IFC profile without an indieMDb filmography. When their first approved public credit is published, an **indieMDb** badge/link appears beneath their name on their IFC community profile, directing visitors to their public indieMDb filmography.
- Each film, person, festival, screening, and individual credit has its own stable internal identifier. Film records survive title changes.
- Nonmembers named on productions can have minimal **unclaimed provisional credit/person records** without automatically creating a public member profile. Invite them to claim the record by joining IFC for free; never merge people solely on name.
- Members can claim, correct, and augment filmographies, including outside-IFC work, with provenance and verification statuses.
- The user controls whether their profile and individual credits are publicly displayed, subject to documented retention, accuracy and privacy procedures.

## Collective challenge workflow
1. **Project created:** Production project and draft metadata remain private; no public indieMDb entry.
2. **Call sheet issued:** Read permitted production metadata to create/update a **private, provisional** film record and cast/crew roster. Reconcile repeat personnel and multiple roles without creating duplicate credits.
3. **During production:** Later call sheets add provisional participants/roles. A call-sheet appearance only indicates scheduling; it does not by itself verify performance or final screen credit.
4. **Final credits approval:** Production administrator reconciles actual participation, end credits, spelling, job titles, and consent/visibility preferences.
5. **Official screening:** For IFC filmmaking challenges, screening is the trigger to **submit** the completed record to indieMDb for validation and public publication, not the first call sheet.
6. **Notice:** Each affected cast/crew person receives an email notification that a credit is being or has been listed, with a link to claim, confirm, correct, or opt out of public display. Provide reasonable advance review opportunity whenever possible.
7. **Publication:** Validated records show the film, approved credits, screening history, and eligible festival selections/awards. Published film credits connect to member filmographies and automatically activate the community-profile indieMDb badge for a member's first published credit.

Regular IFC productions may have a separately configured trigger such as approved premiere or final delivery. Festivals should have stable entities connected to screenings, selections, nominations, awards and laurels; do not treat festival submission as a verified selection.

## Privacy and data handling
- Never copy complete call sheets into the **public** database. Exclude phone numbers, personal addresses, private production schedules, private locations, contracts, budgets, and unpublished scripts.
- Names, job titles, film credits and permitted production metadata can appear publicly only under the applicable notice, review, consent and privacy rules.
- Emails are used for membership/credit notification and account recovery; **do not publish email addresses by default**. Offer an explicit, opt-in professional contact setting.
- For minors, use additional consent, age-appropriate visibility, and safeguarding processes; avoid automatically publishing identifiable youth profiles.
- Keep internal evidence and change/audit records with appropriate retention controls; honor valid deletion, objection, and correction requests.

## Outside credits
- Members select **Add a Credit**, search existing film records, and link to an existing film or propose a new film record.
- Record role/department, production year, source, and evidence if available. Allow optional external film identifiers/links such as IMDb and TMDB.
- Status distinguishes **self-reported**, **in review**, **corroborated**, **verified**, **disputed**, and **removed from public display**. Display these statuses accurately; don't imply IFC verified an IMDb credit.
- Flag probable duplicates for manual review; do not auto-merge people with identical names.

## Free IMDb Credit Check
All IFC members, including the free tier, may choose **Check My IMDb Credits**.
- Member supplies/links the appropriate IMDb name page and relevant titles. Access IMDb information only through licensed/authorized means or member-provided records; do not assume unrestricted automated IMDb scraping or a public submission API.
- Compare available indieMDb credits against available IMDb entries and produce a discrepancy report: missing credits, incorrect name spelling, wrong department/job title, misattributed credits, possible duplicate names, and mismatch requiring investigation.
- Clearly separate confirmed differences from uncertain matches.
- Provide a free tailored, step-by-step DIY correction guide with appropriate IMDb official submission links and evidence checklist (including on-screen credits where relevant).
- Do not promise automatic synchronization or guaranteed IMDb acceptance.

## Optional Paid Assistance
Offer **Have the Collective Fix It** from the report:
- Scope and quote: single correction, bundles, or a full-filmography audit. Possible initial planning prices: $25 for a single correction, $75 for up to five, $125–$199 for broader assistance; these are **proposals only**, not verified market rates or approved pricing.
- IFC staff or trained contributors review evidence, help prepare/submit corrections using authorized IMDb channels, track ticket/status, and report decisions.
- Obtain express authorization before submitting on the member's behalf; never request or retain their IMDb password.
- IMDb alone decides whether proposed credits/corrections are accepted. Fees cover labor, not guaranteed outcomes.
- Suggested Filmmaker Path annual-membership benefit: one bounded, one-time credit-audit/correction-assistance package (for example, initial review plus help with up to three requests); additional requests charged separately or discounted. Terms, eligibility, staffing and prices require final approval.
- The free difference report and DIY guide are available regardless of purchase.

## Suggested data model
- MemberAccount (IFC user ID, profile visibility, contact preferences)
- Person (stable indieMDb person ID, optional linked IFC member ID, claim state)
- Film (stable film ID, title history, production status, publicity status)
- ProductionProject (internal workspace ID, linked film ID)
- CallSheetIngest (internal source reference, date, permitted parsed metadata, processing audit)
- Credit (film ID, person ID, department, role, provenance, verification and public-display status)
- Festival (festival ID)
- Screening (film ID, festival/event ID, date, screening verification)
- Award/Selection (film ID, festival ID, category, status, verification)
- ExternalIdentifier (person/film ID, platform, external ID/link, validation)
- CreditReview, Notification, CorrectionRequest, ServiceOrder, AuditLog

## MVP acceptance criteria
- A challenge call sheet starts/updates a private provisional record, with no public exposure of call-sheet personal data.
- An authorized official screening initiates submission and review.
- Approved final credits can be published; the relevant people are notified and offered claim/correction/opt-out options.
- An existing IFC member automatically gains an indieMDb badge linking to the correct public filmography on the first approved public credit.
- A member may add outside credits without duplicating existing film/person entities.
- Every member can receive a free IMDb comparison and DIY guide, limited to data lawfully available.
- A member may request paid correction assistance with explicit scope, authorization, pricing, and no acceptance guarantees.

## Open decisions
- Timing and duration of pre-publication credit review; opt-out and dispute handling.
- Verification threshold for public outside-film credits.
- Whether film listings may remain publicly visible while particular individuals opt out.
- Approved Filmmaker Path terms and exact service prices.
- Approved IMDb data licensing/integration method and permitted correction workflow.
