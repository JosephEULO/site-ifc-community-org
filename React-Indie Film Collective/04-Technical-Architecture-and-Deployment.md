# Technical Architecture and Deployment Plan

Status: Proposed architecture, subject to repository and hosting review.

## Existing reference implementation
The previously inspected Manus repository `JosephEULO/MANUS-IndieFilmLab` contains a React 19 / TypeScript / Vite / Tailwind front end, with Express, tRPC, Drizzle ORM, MySQL, pnpm, and a Dockerfile. It was a starter/landing-page foundation, **not a complete community platform**. Its inspected database schema contained a `users` table but did not establish membership, Spaces, or content models. Treat it as a reference to selectively reuse, not as a production backend. Confirm code licensing, dependencies, secrets, and hosting before reuse.

## Suggested app layers
- **Front end:** React + TypeScript, responsive component library/design tokens, Motion animation library, accessible media player and composer.
- **API/backend:** authenticated Node/Express + typed API (tRPC is a candidate) or equivalent. All access control validated here.
- **Database:** relational database (existing Drizzle/MySQL stack is one option). Schema and migration strategy to be approved.
- **Media:** object storage for originals, thumbnails, video derivatives; background processing/encoding jobs and secure delivery URLs.
- **Jobs/events:** asynchronous workers for transcoding, notifications, and moderation queues.
- **Observability:** logs, health checks, metrics, error tracking and backup/restore tests.

## Candidate entities
`users`, `profiles`, `spaces`, `space_memberships`, `space_applications`, `application_reviews`, `posts`, `media_assets`, `comments`, `reactions`, `events`, `rsvps`, `projects`, `talent_profiles`, `roles`, `permissions`, `feature_flags`, `notifications`, `moderation_reports`, `audit_logs`. Names are conceptual, not committed migrations.

## Modular design
Feature modules expose stable interfaces and permissions, can be enabled per Space, and have independent test coverage. Examples: Feed, Media, Spaces, Lab Applications, Talent Pool, Events, Challenges, Rough Cuts, Messaging, Courses. Super-admin toggles control visibility/availability; disabling a module should not delete its data.

## Motion and media performance
Use Motion for intentional transitions, lightweight skeleton/loading states, subtle card interactions, and Space identity transitions. Honor `prefers-reduced-motion`. Lazy-load media, use adaptive video formats, show thumbnails before playback, and avoid auto-playing audio. Uploads must provide visible progress and retry behavior.

## Domain/deployment separation
- Intended production hostname: `community.theindiefilmcollective.org`.
- Standalone application, not a WordPress multisite subsite.
- Keep DNS independent of application deployment; don't install WordPress.
- Use an existing dev domain after confirming its name, ownership, and routing.
- Separate dev/staging/prod environment variables, databases, storage buckets, and credentials.
- Never commit API keys, passwords, or production database URLs to GitHub.

## Build workflow
1. Review the Maple documentation repository and Manus source.
2. Select deploy target, database/storage providers, and authentication.
3. Prototype UI with mock data and explicit test accounts.
4. Build backend models and permission tests.
5. Implement real uploads and asynchronous video processing.
6. Deploy to a development address; test approval gating and private media.
7. Conduct security/accessibility/performance review before public launch.
8. Switch production DNS only after acceptance testing and rollback plan.

## Critical risks
Unauthorized access to private videos, media storage/transcoding costs, copyright/likeness disputes, spam/moderation burden, vendor lock-in, and brittle feature coupling. Address these before launch.
