# Indie Film Collective community app (Phase 1 prototype)

A standalone React + TypeScript prototype of the Indie Film Collective community, independent of
WordPress multisite. Specs live in `../React-Indie Film Collective/`.

> **Demo only.** Everything runs in the browser on mock data with test accounts. There is no real
> backend, authentication, upload or storage. Simulated features carry a "Mock" label in the UI.

## Run it

```bash
cd community-app
pnpm install
pnpm dev            # http://localhost:5173
pnpm test           # permission, role-rule and screen tests
pnpm build          # production-style build in dist/
pnpm build:preview  # one self-contained HTML file in dist-preview/ for private review
```

Use the **Viewing as** menu (top right) to switch between demo accounts: Visitor, Collective member,
Lab applicant (pending), Lab member, Moderator and Super-admin.

## Structure

```
src/
  app/            shell, router, account switcher
  design-system/  tokens-driven components (Button, Card, Still, Avatar, badges)
  core/
    api/          mock API + seed data (swap for a real API in Phase 2)
    auth/         demo accounts and session
    permissions/  access rules every read goes through
    modules/      feature registry (navigation, future per-Space toggles)
    taxonomy/     Actor / Artist / Filmmaker categories, roles, portfolio sections, role rules
  features/       feed, spaces, lab, profiles, events, projects, admin
```

Design tokens (colors, fonts, motion timing) are in `src/styles.css`. Motion respects the
operating system's reduced-motion setting.

## Rules this prototype protects

- Indie Film Lab is visible to everyone as a preview; its discussions are returned only to approved members.
- A Lab application never grants access by itself. (Approval flow: milestone 5; admin review: milestone 6.)
- Members have one profile with a required primary role and up to two more, distinct, from any category.
  Rules live in one shared schema (`core/taxonomy`) used by forms and the data layer.

## Milestones

1. Shell and feed (done)
2. Profiles, onboarding and directory (done: join flow, role picker, portfolio editor, directory filters)
3. Sharing (done: composer, mock uploads with progress and retry, captions, thumbnails, comments, reactions)
4. Spaces (done: join and leave, four visibility types, Space tabs for activity, about, members and events)
5. The Lab application flow
6. Super-admin tools
7. Polish, accessibility and performance pass
