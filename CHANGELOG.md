# Changelog template
Created/updated: 2026-12-05 | ChatGPT | GPT-6.2 | initial draft

## Unreleased
- [timestamp | platform | agent | task ID | change]
- [2026-12-18T14:54:15-05:00 | Claude Code (cloud) | Claude | FRONT-DOOR-002 | Proposed] Super Admin request cards (front_door_v2): proof of agreement with date and time, policies read, place by name, other roles, pronouns, and an avatar on every card (member picture, card photo or initials). New switch email_tracking (off): one envelope per sign-up email (0-7, A-C) coloured by Brevo's report, with a panel of sent, delivered, opened and clicked times.
- [2026-12-18T18:20:28-05:00 | Claude Code (cloud) | Claude | FRONT-DOOR-003 | Proposed] Invitation Management Card (admin_card_v2, off): a compact request list with filters, search and a side panel; tabs for profile, email activity and agreements; Archive, Resend one email and Bulk invite (up to 50, with a confirmation); who referred each person and the channel they came from; a link to each card. Always on: private invite details no longer reach the browser, and every invite, copy-link and remove action is recorded in the audit log.
- [2026-12-18T11:52:25-05:00 | Claude Code (cloud) | Claude | CONDUCT-002 | Proposed (pending review and merge): the community Code of Conduct is now called The Collective Kindness Code ("the Kindness Code" for short; "IFC Kindness Code" in public docs), with the subtitle "The Indie Film Collective Code of Conduct" on /code-of-conduct. Wording only; URL and switch code_of_conduct unchanged.]
- [2026-12-18T22:40:00-05:00 | Claude Code (cloud) | Claude | STACK-002 | Proposed (pending review and merge)] Stack review fixes: join-request notifications back, tour and help buttons follow their switches, hibernation writes only while on, no self-triage, Welcome flow tab and funnel gated, migration 0059 retry-safe, Kindness Code text merged; switches added by 0053–0063 stay off and never error when the Worker deploys before its migration; a Super Admin's erase removes the member's email events; email envelopes open by click or tap only; Privacy Policy 0.2 adds the sign-up source line.
- [2026-12-18T23:40:00-05:00 | Claude Code (cloud) | Claude | STACK-002 | Proposed (pending review and merge)] The legal and privacy mailing address is now the website's (owner decision, Dec 18, 2026): 668 N. Broad St, Studio A-7, Elizabeth, NJ 07208, in place of the old New York address, in the Privacy Policy, Terms of Service and Account Deactivation & Deletion policy (the app's copies in community-app/src/legal and the team copies in docs/legal). The app's Privacy Policy now matches the website's word for word.

## Releases
Record version, date, features, fixes, migration notes and verified release reference.

## Operating instructions
Read before release or change documentation. Record user-visible or operational changes under Unreleased as proposed until merged; distinguish proposed from delivered. On confirmed release record version/date, verified commit or release link, features, fixes, removals, security and migration notes. Do not duplicate detailed work diary or claim deployment without confirmation. Preserve release history and append corrections.
Example (illustrative): Unreleased — Proposed: searchable directory (P2-004; pending verification). After confirmed release move to actual version with evidence.
