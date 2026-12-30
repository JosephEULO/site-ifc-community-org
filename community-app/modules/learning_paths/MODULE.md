# Learning paths (`learning_paths`)

Collective+ module 04 (docs/collective-plus/modules/04-guided-learning-paths), built as LEARN-001 on Dec 30, 2026.

## What it is

Step-by-step paths, for example "Your first short film". Each step points at something members already have (a Resource
Library item, an event, a challenge), a video link or a short written lesson. Members start a path, tick steps off and see
their progress; ticking the last step finishes the path. Staff write, order, publish and remove paths.

## Switch and level

- Switch: `learning_paths`, a **feature** under `lab_applications`. Starts **off**; a missing row reads off, for the team
  too. While Lab applications is off, this is off.
- Member level: `{ "min": "emerging" }` (Collective+ Emerging and up); below it the page is locked. The owner can change it
  in Admin › Modules.
- Staff (moderators and the Super Admin) manage paths whatever their own level, once the switch row exists.

## How it is built

| Part | Where |
|---|---|
| Pages | `ui/PathsScreen.tsx` (`/learn/paths`), `ui/PathScreen.tsx` (`/learn/paths/:slug`), `ui/ManageScreen.tsx` (`/learn/paths/manage`) |
| Calls | `client/api.ts` → `worker/routes.js`, all under `/m/learning-paths/` |
| Tables | `learning_paths`, `learning_path_steps`, `learning_path_progress`, `learning_path_step_done` (`migrations/0200_learning_paths.sql`, block 0200–0209) |
| Words | `i18n/{en,es,fr,pt}.json` (namespace `mod_learning_paths`) |
| Tests | `tests/unit`, `tests/ui` (Vitest project `learning_paths`), `tests/worker`, `tests/e2e` (the real Worker) |

Routes: `GET /paths`, `GET /paths/:slug`, `POST /paths/:slug/start`, `POST /steps/:id/done` (`{ done }`), and for staff
`GET /manage`, `POST /manage/paths`, `PUT /manage/paths/:id`, `DELETE /manage/paths/:id` (trash: members' progress stays),
`PUT /manage/paths/:id/steps` (the whole ordered list; steps sent back with their id keep members' ticks). Every staff
change writes an Audit log row (area `learning_paths`).

## With everything off

Before its migration runs and while the switch has no row, every route answers 404 `module_off`, for the team too, and no
page is reachable. Switched off, members get 404 and the data stays.

## Not in this module (needs the integration lead or a decision)

- A badge for finishing a path: the badge list lives in the site's badges.js (shared). Finishing is recorded in
  `learning_path_progress.completed_at`, ready for it.
- A "Paths" entry in the Level-Up menu group (navGroups.ts, lead-owned).
- Owner question from the plan: who writes the first paths, and how many at launch.
