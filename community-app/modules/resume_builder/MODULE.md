# Résumé builder (`resume_builder`)

TALENT-001, spec `docs/collective-plus/modules/13-resume-builder` (branch `claude/beta-program-docs-1797569802`).

## What it is

Profile › Résumé (`/resume`). One click builds a clean one-page résumé from what is already on the profile: name,
pronouns and title; acting credits, filmography or production credits; special skills, skills and equipment; the
profile picture as the headshot; plus training lines the member adds here. Two layouts, **Actor** and **Crew** (the crew
version Creator members get). US Letter or A4. The page prints from the app (Print or save as PDF, where the browser's
print window saves it as a PDF), and the member can turn a **share link** on and off.

## Switch and level

- Switch: `resume_builder`, a feature of `members`, group People. Starts **off**; a missing row reads off, and with no
  row the routes answer 404 to everyone, the team too. While Members is off, this is off.
- Level: `{ "pick": ["talent", "creator", "studio"], "below": "view" }`. Below it the page shows the "Part of
  Collective+" note and its calls are refused (403).

## How it is built

| Part | Where |
|---|---|
| Page | `ui/Screen.tsx` (path `resume`), with the résumé in a sandboxed frame (`srcdoc`) to print |
| Calls | `client/api.ts` → `worker/routes.js` |
| The résumé | `worker/render.js`: content from the profile and the choices, and the printable HTML (no database) |
| Table | `resume_settings`, `migrations/0270_resume_builder.sql` (the choices only; the profile is read each time) |
| Words | `i18n/{en,es,fr,pt}.json` (the editor) and `WORDS` in `worker/render.js` (the printed page) |
| Tests | `tests/unit`, `tests/ui` (Vitest project `resume_builder`), `tests/worker`, `tests/e2e` (the real Worker) |

| Route | Who | What |
|---|---|---|
| `GET /m/resume-builder/me?paper=&lang=` | Talent, Creator, Studio | Choices, the résumé, its HTML and the share link |
| `PUT /m/resume-builder/me` | Talent, Creator, Studio | Save the choices (checked: layout, sections, training ≤ 15, email, phone, https website, paper) |
| `POST /m/resume-builder/me/share` | Talent, Creator, Studio | `{ on }`: a new link each time; off stops the old one at once |
| `GET /m/resume-builder/me/resume?paper=&lang=` | Talent, Creator, Studio | The printable page (HTML), as the spec's `GET /me/resume` |
| `GET /m/resume-builder/shared/:token?paper=&lang=` | anyone with the link | The printable page, `noindex`, no-store, a strict Content-Security-Policy |

Privacy: no contact details show unless the member types them here (never the sign-in email); the location only when
they tick it. A shared link answers "isn't shared" (404) when sharing is off, the switch or Members is off, the member's
own level no longer includes the résumé, or they are deleted, removed, AI, hibernated, or a demo person while demo content
is off. Everything from the member is escaped in the page; only an https picture address is used for the headshot.
Nothing here is a staff action, so nothing goes to the Audit log.

## Known limits

- The headshot shows when the profile picture is a web address (`avatar.url`). An uploaded picture (`avatar.path`) needs
  the media service's signed address, which the kit's public door doesn't offer yet (request to the integration lead).
- "Download as PDF" is the browser's print window (Save as PDF), from the same page; no PDF is made on the server.

## Waiting on the integration lead (shared files, not edited here)

- A "Résumé" link on the member's own profile and in the menu (navGroups.ts).
- Export a picture helper (such as `visitorPhotoOf`) from `cloudflare/data/src/public.js`, for uploaded headshots.

## With everything off

No route answers (404), the page isn't mounted, shared links answer 404, nothing is queried. Choices are kept.

## Protocol

DEV Master Protocol v3.2.0. Build log and CURRENT-STATUS.md are kept by the build log keeper thread.
