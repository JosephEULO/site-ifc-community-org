# Membership, Spaces, Applications, and Permissions

Status: Requirements — not implemented.

## Community hierarchy
**Indie Film Collective** is the parent community. **Indie Film Lab** is an application-gated Space within it, not a separate account or login. Other future Spaces may serve actors, writers, directors, cinematographers, editors, production crews, or individual projects.

## Membership model
- Free Collective membership is the default entry point.
- A single filmmaker profile follows a member throughout the community.
- Spaces may be public, member-only, private/invite-only, or application-only.
- Future paid memberships are optional and should not be hardcoded into the initial prototype.
- Actor-specific profile fields and casting interests can extend the shared profile without creating a second identity.

## Indie Film Lab discovery and access
**The Lab must remain visible to nonmembers as a teaser.** Its landing page can showcase selected workshops, challenges, projects, testimonials, success stories, and a prominent **Apply to Join The Lab** action. Public previews are explicitly designated; private content must not leak through feeds, search, APIs, notifications, embeds, or direct URLs.

**Every Lab application must be personally reviewed and approved by Joseph. Application submission must never grant Lab access automatically.** Payment, if added later, must not override this requirement.

Application state machine:
`not_applied → submitted/pending → approved | declined | more_information_requested`.
Support resubmission/review policy and an audit trail. Only the approval action by an authorized admin changes access permissions.

## Roles
- Visitor: public previews only.
- Collective member: permitted general community activities.
- Lab applicant: Collective permissions plus own application status.
- Lab member: approved Lab participation.
- Space moderator/admin: limited management scope.
- Super-admin: full configuration and approval authority.

Roles and Space memberships must be enforced on the server, not only hidden in the React interface. Use least-privilege defaults.

## Privacy and moderation
- Per-post visibility: public preview / Collective members / Space members / private group as applicable.
- Creator control over profile and portfolio visibility; clear consent for talent-pool listing.
- Report, block, mute, moderator review, takedown, and appeal workflow in launch scope.
- Explicit permission to share someone else's footage, likeness, and contact information.
- Avoid displaying private applicant data in public pages.

## Admin controls
- Approve / decline / request more information for Lab applications.
- Configure Space branding, description, visibility, content types, moderators, and membership rules.
- Toggle optional modules per community or Space.
- Maintain logs for approval decisions and sensitive permission changes.

## Open decisions
Application questions, membership tiers/pricing, applicant communications, precise moderator powers, and eligibility criteria require Joseph's sign-off.
