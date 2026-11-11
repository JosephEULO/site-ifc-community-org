# Features and Phased Roadmap

Status: Planning backlog. Inspired by the ease of use of Mighty Networks; no copying of proprietary code, branding, or assets.

## Phase 1 — Clickable / working prototype
- One responsive React shell with Collective branding and intuitive navigation.
- Demo sign-in or clearly labeled test accounts (not production authentication).
- Home feed with text, images, video previews, comments, and reactions.
- Easy post composer: drag-and-drop or file picker, captions, thumbnail, progress/error state; use mock uploads until storage is wired.
- Space directory showing public, members-only, and application-gated Spaces.
- Lab preview landing page visible to everyone; Apply action.
- Lab application form, pending status, and admin approval/decline/request-info screens.
- Access-controlled Lab feed for approved demo accounts.
- Filmmaker profiles with skills, roles, reel/portfolio links, and interests.
- Basic event/workshop listings and project/challenge previews.
- Super-admin module switches demonstrated in the UI.
- Restrained cinematic transitions and reduced-motion fallback.

## Phase 2 — Secure public launch
- Real authentication, sessions, account recovery, email verification, authorization, and rate limits.
- Database migrations, backups, audit logging, monitoring, and admin operations.
- Production media storage and upload pipeline, video processing/transcoding, thumbnails, caption support, playback, storage quotas, and CDN as appropriate.
- Privacy rules and moderation enforced at API/storage level.
- Search across permitted content; tagging; saved posts.
- Direct messages and notifications with user controls.
- Event RSVPs, calendar integration, workshop registration.
- Talent pool with opt-in actor/crew profiles, availability and skill filters.
- Casting calls, collaboration requests, project pages, and Rough Cuts screening submissions.
- Email communications, onboarding, accessibility and mobile performance testing.
- Optional free/paid membership tiers and billing **only after** product and approval policy are specified.
- Content export, data retention policy, deletion and portability.

## Phase 3 — Advanced capabilities
- Courses, quizzes, progress tracking and resource libraries.
- Live streaming and interactive screenings.
- Group chats and production-team workspaces.
- Community badges, attendance/participation rewards, referrals.
- Automated workflows, detailed analytics, recommendations.
- Public APIs/integrations and optional native mobile apps.

## Filmmaker-specific workflows
### Talent pool
Members opt in to discoverability. Actor profiles can include headshots, reels, performance categories, availability and preferred collaboration types. Crew profiles can include departments, skills, credits and equipment. Protect personal contact details and offer permissioned outreach.

### Lab challenges
Challenge creators can specify briefs, deadlines, permitted roles, submission rules, judging/feedback, and expectations for drawing from the opt-in community talent pool. Define whether participation is free, paid, or invitation-only per challenge.

### Rough Cuts
Private or public screening events where filmmakers submit works in progress and receive structured, respectful feedback. Consent and distribution/privacy restrictions must be clear.

### Participation
In-person events may eventually use event-specific codes for members to claim attendance credit. Credit requires authenticated member redemption; administrators need anti-abuse controls and review tools.

## Success criteria for prototype
A new visitor can understand the Collective and preview The Lab; a free member can post a clip; an applicant cannot access Lab content; Joseph can approve an applicant and see access change; navigation feels cinematic without being distracting; mobile posting works in a realistic demo.
