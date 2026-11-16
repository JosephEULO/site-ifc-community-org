# React Indie Film Collective — Product Vision and Experience

Status: Planning specification (not implemented). Owner: Joseph Eulo. Last updated: 2026-11-10.

## Mission
Build an independent, welcoming digital home for filmmakers to connect, collaborate, share work, learn, and find a place to belong. The Indie Film Collective is the parent community; Indie Film Lab ("The Lab") is a curated Space within it. Motto: **Lights. Camera. Community.**

## Brand and web architecture
- Public Collective website: `theindiefilmcollective.org` (verify exact domain and existing setup).
- React community application: `community.theindiefilmcollective.org`, standalone and **outside WordPress multisite**.
- Existing WordPress sites remain undisturbed. Indie Film Lab may retain `indiefilmlab.org` as its public marketing/editorial site, while actual Lab participation happens in the community Space.
- Development deployment: use an existing development domain after its exact name and availability are confirmed. Do not assume a new dev subdomain.
- Reserve the community subdomain without installing WordPress. Point DNS to the React application hosting only when ready.

## Experience principles
1. Belonging first: people join a creative community, not merely a membership portal.
2. Sharing first: posting video clips, images, project updates, and feedback must feel effortless.
3. Cinematic but restrained: tasteful transitions, elegant visual hierarchy, responsive project cards, immersive media previews; **no gimmicky or excessive animation**.
4. Mobile-first, accessible, fast: reduced-motion support, keyboard navigation, captions, good contrast, responsive layouts, and efficient video loading.
5. One identity across Spaces: a single account, filmmaker profile, and notification system.
6. Modular and portable: features can be enabled, disabled, replaced, and reused without rebuilding the platform.

## Main navigation concept
Home / Feed · Discover Spaces · Talent Pool · Projects · Events · Messages · Profile. The exact navigation and information architecture will be validated in prototype testing.

## Core user journeys
- **Visitor:** sees public Collective information and selected previews of Spaces and Lab activities, with clear sign-up and application paths.
- **Free Collective member:** signs in, completes profile, shares media, follows conversations, discovers Spaces, and participates wherever permitted.
- **Lab applicant:** sees public Lab previews, submits an application, and sees pending / information requested / approved / declined status. Pending is not access.
- **Approved Lab member:** enters Lab discussions, workshops, challenges, screenings, and member-only resources according to permissions.
- **Moderator / Space admin:** reviews content and manages authorized Spaces.
- **Super-admin (Joseph):** manually approves Lab membership, configures permissions and visibility, and toggles modules.

## Look and feel
Visual storytelling should be front and center. Feature clips and stills elegantly, use subtle hover/entrance transitions, and preserve legibility. Motion conveys hierarchy and continuity, not spectacle. Prioritize intuitive posting over ornamental design. Prototype using the existing React/TypeScript foundation where appropriate, without copying proprietary Mighty Networks design assets.

## Non-goals for the first prototype
Do not build a full native mobile app, elaborate course marketplace, complicated gamification, or advanced video editor before proving the basic community and media-sharing experience.

## Approved community philosophy

The Collective connects a real-world filmmaking community through **Connect · Create · Share · Grow**. One global online community sustains relationships between face-to-face experiences and supports ongoing learning, mentorship, and creative growth. Local Chapters bring members together; independent Crews create across locations and may receive support from multiple Chapters. Indie Film Lab provides structured practice and experimentation within the shared community.

See [Philosophy and Community Model](06-Philosophy-and-Community-Model.md) for the approved wording and relationships.
