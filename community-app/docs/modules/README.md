# Module switches

Every part of the community that can be turned on or off has a **switch**. Super Admins flip switches in two places, which share the same route and the same audit log:

- the community app, at Admin › Modules;
- the Super Admin site (`superadmin/`).

The owner's rule (Dec 13, 2026): **every new module or addition ships with a switch in both Super Admin areas, defaulting to a safe state, with tests.**

## The pieces

| What | Where |
|---|---|
| The list of switches: id, label, description | `src/core/api/adminStore.ts` (`COMMUNITY_MODULES`) |
| Switches that start off | `src/core/api/adminStore.ts` (`MODULES_OFF_BY_DEFAULT`) |
| Level and parent | `src/core/modules/hierarchy.ts` (`HIERARCHY`) |
| Menu group | `src/core/modules/groups.ts` (`MODULE_GROUPS`) |
| Catalog that the data service reads | `cloudflare/data/src/moduleCatalog.js` (**generated**, never edit by hand) |
| Server checks | `cloudflare/data/src/modules.js` (`moduleOn`, `gateOpen`), `cloudflare/data/src/moduleGate.js`, and each module's own reader |
| Labels and descriptions in other languages | `src/locales/{en,es,fr,pt}/admin.json` → `modules.<id>` |

Switches are stored in the D1 table `community_modules (id, enabled)`. `GET /modules` is public. `POST /admin/modules/:id` is Super Admin only, and each change is audited with before and after values.

## Levels and codes

| Level | Code | What it is |
|---|---|---|
| core | `K-` | Always on, no switch. Sign-in, profiles, feed, Spaces, guides, Admin. |
| module | `M-` | A big area with its own switch. |
| feature | `F-` | A smaller switch inside a module or a core area (its *parent*). |
| connector | `C-` | An outside service that needs keys or settings first. |
| app | `A-` | A satellite site run from here (`app_*` switches). |
| lab | `L-` | Experiments and new looks. Off until tried. |

A code is the level letter plus the id, for example `M-ROUGH-CUTS`, `F-CHAT-PHOTOS`, `C-TURNSTILE`.

## Adding a module

1. **Pick the id, level and parent.** The parent is a module or a core area (`core_*`).
2. **Register it.**
   - Add it to `COMMUNITY_MODULES` with a plain-language label and description.
   - Add it to `HIERARCHY`. Typing makes a missing entry a type error.
   - Add it to a group in `MODULE_GROUPS`.
3. **Choose a safe default.**
   - Anything new starts **off**: add it to `MODULES_OFF_BY_DEFAULT`, and on the server treat a missing row as off.
   - Exception: a switch added to a feature that is **already live keeps its current state**. It starts on, either because a missing row reads as on (`moduleOn`) or because a migration seeds the row on. The site must not change when the switch ships.
4. **Run `pnpm gen:modules`.** This regenerates `moduleCatalog.js`. CI fails while the two disagree.
5. **Check it on the server.**
   - For a whole module, add it to `SWITCHES` in `moduleGate.js`. Its routes then answer `404 module_off` while it is off (moderators and the Super Admin still get through).
   - For a smaller check inside a handler, read it with `moduleOn(env, '<id>')`, or with a literal `community_modules where id = '<id>'` query plus `gateOpen(env, '<id>')`.
   - Every route declares `module: '<id>'`.
6. **Hide it in the app** behind `adminStore.isModuleOn('<id>')`.
7. **Translate it.** Add `modules.<id>.label` and `modules.<id>.description` in all four languages, then run `pnpm check:i18n`.
8. **Write tests:** switch off → refused or hidden, switch on → works, both in the app and in `cloudflare/data/test`.

## Nested switches (parent off = children off)

A feature or connector whose parent is a **module** folds under that module, which is its *gate* (`gate` in the catalog, `gateOf()` in `hierarchy.ts` and `modules.js`). Core areas and the Grouped-menu group switches are never gates.

- **Enforced everywhere.**
  - In the app, `adminStore.isModuleOn(child)` is false while the gate is off.
  - On the data service, `moduleOn`, every gated reader and `moduleGate` treat the child as off.
- **The child's own setting is never touched.** Switching the parent back on restores exactly what was set. Admin shows the stored setting (`isModuleSwitchOn`, catalog `on`) next to the result (`effective` = own switch AND gate).
- **A gate with no row** reads as the app reads it: on, unless the module starts off.
- **In Admin**, children fold out under their parent with an arrow and "3 of 4 on". While the parent is off, they are greyed and held.

## Admin › Modules, "View by"

The same views appear on both sites. The choice is remembered per browser.

1. **Menu group:** the menu layout. With Grouped menu on, each group is a card with its own switch.
2. **Level:** Core, Modules with their features, Connectors, Apps, Lab, each with codes.
3. **Status:** On / Off / Needs setup, using `effective`. A feature held by its parent is listed under Off.
4. **Recently changed:** who switched what and when, with Undo. Undo uses the same audited route.
5. **Not on (n)**: one list of every switch that is not in effect.
   - **Sorted:** needs setup first, then switched off, then off because its module is off.
   - **Each row shows** the level, the menu group, and who last turned it off and when.
   - **Turn on** uses the same audited route. For a feature held by its module, it turns the module on, after naming the other features that come back with it.

## App switches (`app_*`)

Satellite sites (festivals, member cards, Studio, IndieMDb) each have an `app_*` switch at level `app`. While one is off, the data service refuses requests that come from that app's origin with `403 app_off` (`cloudflare/data/src/apps.js`). Calls made server-to-server carry no Origin, so the caller names itself with the header `X-IFC-App`:

| Caller | Header to send on every call to the data service |
|---|---|
| Studio Worker (`ifc-production`, through `COMMUNITY_API_URL`) | `X-IFC-App: studio` |
| Card API (`ifc-card-api`, through its service binding) | `X-IFC-App: member_cards` |
| Festivals, IndieMDb (when they call server-to-server) | `X-IFC-App: festivals` / `X-IFC-App: indiemdb` |

The header can only cut a caller off, never give it more access, so it needs no secret. An unknown value is ignored. `/health` always answers.

## Chapter hubs (`chapter_hubs`, `F-CHAPTER-HUBS`)

A feature under **chapters** (so it is off while chapters is off). Chapters form a tree, up to **4 levels**: country, state, city, neighbourhood. For example, United Kingdom → London → East London, or New Jersey → Newark.

- **Data.** `chapters.parent_id` (migration `0036_chapter_hubs.sql`) links a chapter to the one above it. It is set by the Super Admin only, in Admin › Chapters, through `POST /chapters/:id/parent` with `{ parentId }` (`null` clears it). Every change is logged.
- **Rules.** The data service (`parentRefusal` in `chapters.js`) and the app (`parentProblem` in `src/core/chapters/types.ts`) check the same rules:
  - **No cycles.** A chapter can't go under itself, or under any chapter that is part of it. The `update` also re-checks this with a recursive query, in case two moves cross.
  - **At most 4 levels** (`MAX_CHAPTER_DEPTH`). The parent's depth plus the height of the moving chapter's subtree can't pass 4.
  - **Moving a chapter moves its whole subtree.** Its own chapters stay under it.
  - **Archiving.** A chapter with live (unarchived) chapters under it is refused, with a message to move or archive them first. This was chosen over lifting them to the grandparent, so the tree never changes without a choice. Restoring brings the tree back as it was.
- **Membership is unchanged.** Areas may overlap, and a member can belong to a chapter at every level.
- **On.**
  - A chapter's page shows **Local chapters**: the chapters directly under it, with name, area, open or closed, members and "3 local chapters" for those with chapters of their own.
  - A chapter under others shows **Part of London › United Kingdom** (nearest first, each a link).
  - The directory shows the tree inside each top-level chapter's card. Levels 3 and 4 fold on phones.
  - The Admin picker lists each chapter by its full path, and only offers valid choices.
- **Off.** The data service sends `parent_id: null` to everyone but the Super Admin, and the app hides the lists and breadcrumbs. The stored links are kept.
- **Default.** On (a missing row reads as on). Nothing shows until a Super Admin puts a chapter under another.
- **Tests.** `cloudflare/data/test/chapter-hubs.test.mjs` and `src/features/chapters/chapterHubs.ui.test.tsx`. They use made-up chapters only.

## The CI tests that hold it together

| Test | What it fails on |
|---|---|
| `src/core/modules/catalog.sync.test.ts` | `moduleCatalog.js` differs from the app's definitions, or a parent doesn't exist. Fix with `pnpm gen:modules`. |
| `cloudflare/data/test/module-catalog.test.mjs` | A route's `module:` is a switch that no server code reads, or isn't a switch at all and isn't listed as infrastructure. |
| `cloudflare/data/test/module-gate.test.mjs` | The modules in `moduleGate.js` stop answering `module_off` while off. |
| `cloudflare/data/test/nested-switches.test.mjs` and `src/core/modules/nested.test.ts` | Parent off doesn't turn a child off, or changes the child's own setting. |
| `src/features/admin/modulesViews.ui.test.tsx` and `superadmin/src/views.test.tsx` | The views, fold-outs and held children break on either site. |
