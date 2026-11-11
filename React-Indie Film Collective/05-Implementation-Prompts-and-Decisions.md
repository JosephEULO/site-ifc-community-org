# React Indie Film Collective — Build Prompts and Decision Log

Status: Working instructions for Claude Code or another coding agent. Do not interpret these prompts as completed work.

## Ground rules for any coding agent
- Work in a feature branch and show proposed changes before merging.
- Inspect existing code and configuration first; do not assume services are deployed.
- Do not alter WordPress multisite, production DNS, or unrelated repositories.
- No secrets in commits; use environment templates.
- Implement modular components and enforce authorization on the backend.
- Keep UI accessible, mobile-first, and restrained in motion.
- Provide tests, migration instructions, and rollback notes for every backend change.

## Prompt A — Repository audit and project scaffold
"Audit the selected React project and report the actual framework versions, scripts, database schema, authentication, deployment dependencies, and reusable components. Propose a modular Indie Film Collective architecture. Do not change production infrastructure. Create a plan and minimal scaffold only after listing any assumptions."

## Prompt B — Cinematic community prototype
"Build a responsive Indie Film Collective prototype with a home feed, Space directory, media composer, filmmaker profile, and events preview. The look should feel cinematic and welcoming, not flashy. Use subtle Motion transitions, honor reduced-motion preferences, and optimize mobile navigation. Include mock video posts and obvious demo-state labels. Do not claim real upload functionality until implemented."

## Prompt C — Indie Film Lab application gate
"Implement a publicly discoverable Indie Film Lab Space preview with an Apply to Join action. Create application states pending, information requested, approved, and declined. An application must never automatically grant membership. Only an authorized super-admin can approve; enforce membership at API, search, media, and direct-link levels. Add tests proving applicants cannot access private Lab content."

## Prompt D — Media sharing
"Create an intuitive video/image posting flow with caption, thumbnail, upload progress, validation, retry and permission selection. First build with a mock adapter; then propose production object storage, transcoding jobs, secure playback and moderation. Include file-size/cost safeguards and accessibility captions."

## Prompt E — Modular administration
"Create an admin feature registry for Feed, Spaces, Lab Applications, Talent Pool, Events, Challenges and Rough Cuts. Allow super-admin toggles per Space while preserving existing data. Add permission tests and an audit log for changes."

## Decisions confirmed with Joseph
- Parent platform: Indie Film Collective.
- Indie Film Lab: Space inside the Collective, not separate login.
- Lab previews: visible to nonmembers for marketing and discovery.
- Lab admission: every application requires Joseph's manual approval.
- Main community hostname: `community.theindiefilmcollective.org`.
- Community app: standalone React, outside WordPress multisite.
- Visual direction: engaging, cinematic, subtle purposeful motion, no flashy gimmicks.
- Media sharing: prioritize ease of posting video clips and creative work.
- Development: Joseph has an existing dev domain; exact address not confirmed.

## Decisions still open
- Exact production domain ownership/DNS and confirmed dev hostname.
- Hosting provider, app database, media storage/transcoding vendor.
- Production authentication and social login options.
- Membership pricing and which Spaces are free or paid.
- Lab application questions, review communications, and appeal process.
- Moderation policy, media ownership/licensing, privacy/retention.
- First public launch date, budget and operational support.
