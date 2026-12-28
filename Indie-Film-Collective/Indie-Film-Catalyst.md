# Indie Film Catalyst
## Indie Film Collective Funding Platform — Working Product Specification
**Date:** November 20, 2026  
**Status:** Planning draft; captures decisions from the November 20 discussion, with implementation proposals clearly identified.

> **Fuel the films. Empower the filmmakers.**

## 1. Vision
Indie Film Catalyst is the Indie Film Collective (IFC)'s own integrated funding ecosystem for independent filmmakers, production teams, film challenges, and community programs. Rather than relying exclusively on third-party crowdfunding, IFC will operate a native funding platform that connects financing to its community, film projects, challenges, and filmmaker profiles.

The platform has three funding pillars:
1. **Crowdfunding** — campaigns for individual filmmakers and production teams, including film-challenge teams.
2. **Corporate sponsorship and underwriting** — support for challenges, events, awards, screenings, and related programs.
3. **Grants** — research, application tracking, and administration of grants supporting the challenge program and eligible filmmaking initiatives.

**Positioning within the ecosystem:** Indie MDb showcases films and credits; Indie Film Mojo promotes projects; Indie Film Catalyst funds them.

## 2. Confirmed Decisions and Constraints
- IFC should build **its own crowdfunding capability**. Seed&Spark remains an external option and a useful reference, not the exclusive funding provider.
- **Fundraising for a film challenge must close before the challenge begins.** Campaign scheduling and enforcement must reflect this rule.
- Funding should support **film challenges**, including underwriting and sponsorship opportunities, not only individual film campaigns.
- Grant funding is worth pursuing for the **overall challenge program**, alongside team crowdfunding and corporate sponsorship.
- The chosen name is **Indie Film Catalyst**; descriptor: **Indie Film Funding Platform**.
- IFC community membership is free; any paid features, platform fees, or eligibility restrictions require separate decisions.
- IFC nonprofit/501(c)(3) approval is **pending**; do not represent tax-deductible status or grant eligibility as confirmed.

## 3. Crowdfunding Module
**Campaign model**
- Campaign linked to an IFC member/team identity and, where appropriate, an Indie MDb film/project record or film-challenge entry.
- Funding goal, campaign description, production budget, start and end dates, milestones, media, team, updates, and supporter-facing progress.
- Challenge-specific campaign deadline automatically set no later than the challenge start.
- Administrative review/approval before a campaign becomes public.
- Cash and in-kind contributions tracked separately.
- Campaign updates, backer communications, and reward fulfillment tracking.

**Production WishList**
- Itemized needs such as camera, sound, locations, catering, transportation, postproduction, and equipment rentals.
- Each item can be marked as requested, pledged, fulfilled, or withdrawn.
- Track fair-value estimates for in-kind support without counting them as spendable cash.

**Payment and disbursement planning**
- Payment processor, payout eligibility, platform fees, refunds, chargebacks, failed campaigns, tax reporting, and custody of funds remain to be designed.
- Financial ledger must distinguish pledges, authorized payments, settled donations, processor fees, refunds, and disbursements.

**Seed&Spark-inspired ideas discussed, not adopted policies**
- A possible 40% cap on noncash contributions toward campaign goals.
- A possible 80% funding threshold for success.
- Four reward tiers.
These are **benchmarks to evaluate**, not established IFC rules.

## 4. Challenge Sponsorship and Underwriting
- Challenge-level sponsor packages, with clear deliverables and sponsor recognition.
- Sponsorship categories could include production support, equipment/in-kind resources, venue and screening support, awards/prizes, and presenting sponsorship.
- Sponsor dashboard or administrative CRM to track prospects, commitments, contracts, deliverables, invoices, payments, and fulfillment.
- Track whether sponsorship supports the overall challenge, a prize, or a specific team; avoid accidental double-counting.
- Sponsorship funds required for challenge launch should have a defined pre-launch commitment and collection deadline.

## 5. Grants Program
- Maintain a grant-opportunity tracker with funder, program, eligibility, permitted uses, application deadline, amount, reporting requirements, status, owner, and decision date.
- Track the grant pipeline: research → qualification → application → submitted → awarded/declined → reporting/closeout.
- Focus initial grant strategy on funding **the challenge program as a community arts/film education and production initiative**, where funder eligibility permits.
- Separate restricted grant funds from unrestricted donations, sponsorships, and individual crowdfunding proceeds.
- Preserve application attachments, award letters, budgets, outcome evidence, and reporting deadlines.
- Verify each funder's eligibility rules, especially while IFC's nonprofit status remains pending.

## 6. IFC Platform Integrations
- **IFC accounts:** member identity, filmmaker/team profiles, and authorization.
- **Indie MDb:** link funded productions, cast/crew credits, challenge entries, and project outcomes.
- **Indie Film Mojo:** cross-promotion of active approved campaigns and funded-film updates.
- **Film challenges:** campaign eligibility, deadlines, teams, and challenge-level sponsorship.
- **Community:** supporter engagement, project discovery, and campaign announcements.
- **Festival/screening ecosystem:** future links to finished projects and screenings, without conflating ticket revenue with fundraising.

## 7. Administration, Transparency, and Trust
- Roles for platform administrators, campaign owners, team collaborators, sponsors, and supporters.
- Campaign moderation, identity/payment verification as required, anti-fraud checks, conflicts-of-interest rules, and audit logs.
- Dashboards for campaign performance, sponsorships, grant pipeline, and program-level outcomes.
- Public reporting should distinguish funds **raised**, **available**, **restricted**, **allocated**, and **disbursed**.
- Privacy, donor consent, financial records, and legal compliance must be addressed before accepting live payments.

## 8. Suggested Build Sequence (Proposal)
**Phase 1 — Foundation:** member/project links; challenge calendar and hard fundraising cutoff; campaign drafts and review; funding/sponsorship/grant data models.

**Phase 2 — Funding MVP:** public campaign pages; payment integration; cash ledger; in-kind WishLists; updates; basic supporter receipts and reporting.

**Phase 3 — Program Funding:** sponsorship packages and fulfillment; grant opportunity/application tracker; challenge-level funding dashboard.

**Phase 4 — Ecosystem Expansion:** richer Indie MDb and Indie Film Mojo integration; rewards; reporting; advanced discovery and analytics.

## 9. Technical Direction
Build as a **modular, mobile-responsive React experience** integrated with IFC's broader ecosystem. Assess Cloudflare-based hosting, database, and image storage where compatible with the existing architecture and free-tier limits. The exact backend, payment processor, security model, and data ownership boundaries remain open design decisions.

## 10. Open Decisions
- Who can create campaigns, and which types of projects qualify?
- Are campaigns all-or-nothing, flexible funding, or both?
- What fees, if any, will IFC charge?
- Which payment processor and payout model meet legal, tax, and operating requirements?
- What funding threshold, if any, defines a successful campaign?
- How will grant awards and challenge underwriting be allocated among teams and shared costs?
- What sponsorship tiers and recognition policies will IFC offer?
- What are the exact relationships between IFC, Indie MDb, and Indie Film Mojo in the codebase?
- How will nonprofit status affect donation receipts and eligibility?

## 11. Guiding Principle
Indie Film Catalyst should make it easier for independent filmmakers to find resources and finish films while giving supporters and sponsors transparent evidence of what their contributions make possible.

---
**Document note:** This is a consolidated planning specification, not a verbatim transcript. It preserves the confirmed November 20 decisions and labels additional product/technical details as proposals requiring review.
