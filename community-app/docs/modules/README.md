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

## Collective+ levels and prices (PLUS-001; owner's pricing decision, Dec 19, 2026)

The levels are Community and the Collective+ levels below, plus Studio. The stored ids stay as before (`storyteller` is
Emerging, `filmmaker` is Creator). Each module's level is set in Admin › Modules, in "Who can use it". The
`collective_plus` switch decides only whether Talent and Creator are separate options (on) or a ladder (off).

| Level | List price per month |
|---|---|
| Community | Free |
| Collective+ Emerging | $9.99 |
| Collective+ Talent | $19.99 |
| Collective+ Creator | $29.99 |
| Collective+ Talent & Creator | $39.99 (a bundle: Talent plus Creator would be $49.98) |
| Studio | $49.99 (not available yet) |

**Choose a path (PLUS-002, owner, Dec 22, 2026).** Settings › Membership lists the paths under "Choose a path".
- **Collective+ Talent & Creator** is now a path a member can pay for, at $39.99, while `collective_plus` is on (no
  new switch). It is a plan, not a stored level: `tier_plans.tier` and the new `subscriptions.plan` hold
  `talent_creator`, and the subscription's level (`subscriptions.tier`, then `profiles.tier`) is `filmmaker` (Creator).
  Talent is added to it while the subscription gives access and no hand-set level is in force
  (`collectivePlus.js` `planExtras`). With `collective_plus` off the card is hidden and checkout refuses it; on the
  ladder Creator already includes Talent. Migration `0094_plus_paths_pricing.sql`.
- **Studio is not available yet.** Its card says "Coming soon" with no pay button, checkout refuses it
  (`billing.js` `NOT_AVAILABLE_PLANS`, and the preview), and the demo billing portal no longer offers it. Members who
  already have Studio keep it: the Super Admin can still set it by hand, and an existing Studio subscription still renews.
- **Stripe:** nothing is created by the code. The owner creates a monthly $39.99 USD price for Collective+ Talent &
  Creator and pastes its `price_...` id in Admin › Billing; in the Stripe customer portal, plan switching should offer
  the same paths (no Studio; Talent & Creator added).

The owner decided two more rules (Dec 19, 2026, "Yes, this plan"). **Neither is built yet**: `plus_dual_checkout` will
build them, together with checkout.
- **Founding Members and early joiners get 50% off, locked for life.** Who counts as an "early joiner" is **still to be
  defined** (a date, a member count or an invite wave) and needs the owner's decision before checkout is built.
- **Annual billing gives 2 months free**, i.e. 10 times the monthly price for 12 months.

Nothing is charged anywhere until billing is switched on (Stripe keys and each plan's Stripe price). The built-in prices are on
the Member levels card and the Membership settings page (src/core/membership/tiers.ts, with `TALENT_CREATOR_DOLLARS`),
and in the stored plans (cloudflare/data/src/modules/billing.js `START_PLANS`, which includes `talent_creator` since
PLUS-002).

### Editing the levels (MOD-001; owner, Dec 23, 2026)

Switch `member_levels_editor`: a feature of Admin, **off to start**; a missing row reads off. Migration
`0087_member_levels_editor.sql` (additive: the switch row, three new tables, one nullable column). While it is off, the
Member levels card, every name and every price are the built-in ones, exactly as before.

While it is on, the card folds (the section and each level, remembered in the browser like the module groups) and a Super
Admin can edit each level. Every edit is a Super Admin only route and one Audit log line.

- **Modules it opens.** Saved with the same `setModuleAccess` as "Who can use it". `src/core/membership/levelModules.ts`
  works out which of the five stored levels a rule opens under the way in force (ladder or separate options), flips the
  edited one and saves exactly that set, so no other level changes. Collective+ Talent & Creator holds two levels, so it has no
  ticks of its own; a Talent or Creator change that also changes it is listed and needs its own yes. A module can't lose its
  last level (switch it off instead), except Live, which goes back to admins only. A set that isn't the same both ways is
  saved as named levels, so flipping `collective_plus` later keeps it for the single levels.
- **Shown name and Unlocks list.** Stored in `member_level_words`; the ids never change; empty is the built-in wording. A
  name shows in `tierName` and inside sentences (`core/membership/levelWords.ts` `withLevelNames`, applied where sentences are
  read). Edited words show as typed in every language; the built-in ones stay translated. Kept built-in: "Community" and
  "Studio" inside a sentence (everyday words), old Audit log lines, and Stripe's product names.
- **Monthly price, new sign-ups only.** Stored in `member_level_prices` (cents, $0.50 to $500.00). `billing.js` `planRows`
  is the one reader: the plans, checkout and the card all use it. `subscriptions.price_cents` records what each subscription
  was sold at; a price edit never touches a subscription. Checkout refuses (409) when the price the member was shown isn't
  the price now, and when the plan's Stripe price isn't active, monthly, US dollars and exactly the saved amount.
- **Switched off again:** names, lists and prices go back to the built-in ones together, for showing and for charging. The
  edits are kept and come back with the switch. Members who joined at an edited price keep it. Module rules stay as saved.
- **When Stripe is connected** (the owner's decision, not done): create a monthly USD price for each saved amount and paste its
  id in Admin › Billing. After each price edit, create a new Stripe price (an amount can't be changed) and paste that id; leave
  the old price active for the members on it. `plan_stripe_prices` remembers replaced ids, so their renewals still count.

## Building a new module with the kit (KIT-001, Dec 18, 2026)

Every module in the ecosystem plan is built in its own folder, `community-app/modules/<id>/`, with its own build files, by
its own engineer, and plugs in without editing the shared files above. The kit does the registering for it.

```
pnpm new:module <id> --label "Name" [--kind feature --parent <switch>] [--group production|learning|...]
pnpm gen:modules        # adds it to both Super Admin areas, mounts its routes and pages, copies its migrations
pnpm check:modules      # the kit's checker (also the first step of pnpm build)
```

| In `modules/<id>/` | What it is |
|---|---|
| `module.json` | The manifest: id, kind (module or feature), parent, group, label, description, `defaultOn: false`, `level` (who can use it), `migrations.block`, `tables`. Schema: `src/core/modules/manifest.schema.json`. |
| `MODULE.md` | What it is, its switch and level, how it is built, what happens while it is off. |
| `ui/` | Its pages. `ui/index.ts` lists them; the app mounts each behind the switch (ModuleGate) and the level (KitScreen). |
| `client/` | Its calls to the data service. |
| `worker/routes.js` | Its data-service routes, mounted automatically. Each still names its module and policy. Paths start `/m/<id-with-dashes>/`. |
| `migrations/` | Its own tables only, numbered inside its block in `modules/MIGRATION-BLOCKS.md` (append-only; new modules start at 0100). |
| `i18n/{en,es,fr,pt}.json` | Its words (namespace `mod_<id>`); `module.label` and `module.description` are its switch's words in Admin › Modules. |
| `tests/unit`, `tests/ui` | Vitest, run as the project `<id>` (found automatically: `pnpm test --project <id>`). |
| `tests/worker`, `tests/e2e` | The real Worker (Miniflare), run by the data Worker's `npm test`. Add each file to `cloudflare/data/package.json` `scripts.test` (an explicit list); `pnpm check:modules` fails while one is missing. |
| `package.json`, `tsconfig.json`, `vitest.config.ts` | The module's own build files. |

**What the kit enforces** (`pnpm check:modules`, so `pnpm build` fails):

- the switch starts off (`defaultOn: false`; on the data service a kit switch with **no row reads off**, and with no row the module answers 404 to everyone, the Super Admin and moderators too, since its tables may not exist yet; the team gets through once the row exists) and has a level rule;
- the parent exists (a module, a core area or another kit module, never a feature);
- it is in both Super Admin areas: Admin › Modules (`src/core/modules/manifests.generated.ts`) and the Super Admin site's catalog (`cloudflare/data/src/moduleCatalog.js`), with its words in all four languages;
- its migrations are inside its reserved block, no number is used twice anywhere, and no migration touches a table outside the module's own `tables`;
- no deep imports: a module uses the app only through `src/core/public.ts` (`@/core/public`) and the data service only through `cloudflare/data/src/public.js`. Outside `modules/`, only the generated wiring may import a module.

**Member levels.** `level` uses the Collective+ names: `community`, `emerging`, `talent`, `creator`, `studio` (stored as
`community`, `storyteller`, `talent`, `filmmaker`, `studio`), as `{ "min": "talent" }` or `{ "pick": ["talent", "creator"] }`,
with `"below": "locked"` (default) or `"view"`. On the data service, `requireLevel(env, actor, '<id>')` checks the switch
and then the level in force (the owner's setting in `module_access`, else `module.json`'s), through the same rule as every
existing module (`collectivePlus.js` `ruleAllows`: the ladder while `collective_plus` is off, separate options while it is
on). In the app, `useLevel(rule)` gives the same answer for the screen.

**Menu groups.** Production and Learning are the groups for the new modules (both empty). Unlike the older group switches,
`group_production` and `group_learning` start **off** (R-001): migration `0065_group_switches_off.sql` seeds their rows off,
and they are in `MODULES_OFF_BY_DEFAULT` and the Worker's `SEEDED_OFF`. Both keep a toggle in Admin › Modules and in the Super
Admin catalog. While Grouped menu is on, a module counts as off while its group's switch is off, so turning on a Production or
Learning module while Grouped menu is on also needs its group switched on.

**Samples.** `modules/_example_hello/` is a test-only sample made with the kit: one route, one page, one migration in the
test-only block 9900–9909 and all four kinds of test. A sample (`"sample": true`, folder starting with `_`) is a switch only
while the tests run, is never in the shipped catalog, its page is never mounted, and its routes answer only when the Worker
has `KIT_SAMPLES = "on"` (only the tests set it).

The steps below are for switches added to the existing site code; new modules use the kit.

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

Satellite sites (festivals, member cards, Studio, IndieMDb, the Actors Studio) each have an `app_*` switch at level `app`. While one is off, the data service refuses requests that come from that app's origin with `403 app_off` (`cloudflare/data/src/apps.js`). Calls made server-to-server carry no Origin, so the caller names itself with the header `X-IFC-App`:

| Caller | Header to send on every call to the data service |
|---|---|
| Studio Worker (`ifc-production`, through `COMMUNITY_API_URL`) | `X-IFC-App: studio` |
| Card API (`ifc-card-api`, through its service binding) | `X-IFC-App: member_cards` |
| Festivals, IndieMDb (when they call server-to-server) | `X-IFC-App: festivals` / `X-IFC-App: indiemdb` |
| The Actors Studio (`actorsstudio.theindiefilmcollective.org`): its server and its phone apps | `X-IFC-App: actors_studio` |

The header can only cut a caller off, never give it more access, so it needs no secret. An unknown value is ignored. `/health` always answers.

With no saved setting a switch reads its catalog default. The first four start on. `app_actors_studio` starts **off**: with no saved setting it is refused, and switching it on the first time is recorded like any change.

To give an app's web version its address, once the owner has chosen it: add it to the app's `origins` in `cloudflare/data/src/apps.js` and to production's `ALLOWED_ORIGINS` in `cloudflare/data/wrangler.jsonc`, in the same change, and its name to both `RESERVED_SUBDOMAINS` lists so no chapter can take it. `test/origins-config.test.mjs` fails if only one is done. Only real addresses under `theindiefilmcollective.org` go in: an address in that list may call the whole data service as whoever is signed in there, so a test copy's address stays out.

## Chapter directory by place (`chapter_directory`, `F-CHAPTER-DIRECTORY`) and gap hints (`chapter_gap_hints`, `F-CHAPTER-GAP-HINTS`)

Both are features under **chapters**, so they are off while chapters is off.

**Hubs are automatic.** Nothing links one chapter to another by hand: there is no parent column. Every chapter is placed from its own areas (`chapter_areas`, Admin › Chapters), by `src/core/chapters/directory.ts`:

| Area | The chapter is |
|---|---|
| country only (no region, no city) | that country's **countrywide chapter** |
| country and region, no city | that region's **statewide chapter** |
| a city | a local chapter in that city's region |

A chapter with areas in several places is listed under each, once per place. A chapter with no area yet is listed under "More chapters".

- **`chapter_directory`** starts **on**.
  - **On:**
    - The Chapters page lists Country (localised name) → Region → chapters. Regions fold on phones.
    - A city chapter shows a breadcrumb (United States › New Jersey). Each step links to the chapter that covers that place, or to the place on the directory.
    - A countrywide or statewide chapter lists the **Local chapters here** that fall inside it, with members and open or closed.
  - **Off:** the plain list of chapters, as before.
  - This is presentation only: the data service already sends each chapter's areas, and nothing is refused.
- **`chapter_gap_hints`** starts **off** (lab-style; a missing row reads as off on the server).
  - **On:** `GET /chapters/gaps` gives the top 10 places (city, or region when a member gave no city) where members' places are covered by no live chapter. It returns **counts only, never names**.
  - **Who sees it:** the Super Admin and chapter coordinators only. Everyone else gets `403`, and `404 module_off` while off.
  - **Not counted:** members who hide their location (`show_location = 0`), and deleted, binned, demo and AI accounts.
  - The Chapters page shows the counts to those people only.
- **Tests.** Made-up places only (country `ZZ`, Testlandia, Teststate, Testcity):
  - `cloudflare/data/test/chapter-gaps.test.mjs`;
  - `src/features/chapters/chapterDirectory.ui.test.tsx`.
## Chapter Archive and Restore (`chapter_archive_ui`)

A feature under **Chapters**. It starts **off**. On, Admin › Chapters shows **Archive** (with a confirm) in place of **Remove**; an archived chapter is marked **Archived** with a **Restore** button, and its other controls are hidden until it is restored. Off, Admin › Chapters shows **Remove** as before. Either way the data service only archives (`POST /chapters/:id/archive`, `/restore`, and the older `/remove`; migration `0033_chapter_archive.sql`): members, coordinators, the Room, posts and events are kept. Super Admin only, and each change is in the Audit log. Tests: `src/features/admin/chapterArchive.ui.test.tsx`, `src/core/chapters/chapters.test.ts`.

## Chapter Rooms (`chapter_rooms`, `F-CHAPTER-ROOMS`)

A feature under **chapters**. It starts **on** (the owner approved Rooms for every chapter), and a missing row reads as on. Every chapter gets its own Room, linked through `chapters.space_id`. The data service handles it all (`src/modules/chapters.js`); there is no migration.

- **New chapters.** When the Super Admin adds a chapter without picking a Space, its Room is made and linked straight away.
  - **Name:** the chapter's name. **Address:** the chapter's subdomain, or with `-2`, `-3`… if that is taken.
  - **Private.** It shows in the Rooms list only to the chapter's members, its coordinators and the Super Admin, and everyone else reaches it through the chapter. This is because chapters start closed: a Room open to all members would show a closed chapter to everyone.
  - **Room features.** Activity, Events, Members and Discussions are on. Welcome, Resources, Rough Cuts, Challenges, Casting & Jobs, Live, Room chat and Showcase are off: no `space_modules` rows, so each reads its own default.
- **Coordinators** (later "Chapter Producers") moderate the Room. Removing one takes away only what the role added.
- **Joining the chapter joins the Room, and leaving leaves it.** A coordinator who leaves the chapter's members keeps moderating until they step down. The Room can't be joined directly. `chapterWriteRefusal` is unchanged.
- **Archiving** keeps the Room, its posts and the link. Restoring brings the chapter back with the same Room.
- **Off:** new chapters get no Room, and joining or leaving a chapter doesn't change Rooms. Rooms already made stay.
- **Existing chapters:**
  - `GET /chapters/rooms/backfill` (Super Admin) is a **dry run**. It lists each live chapter without a Room, with the Room it would make and its moderator and member counts. It writes nothing.
  - `POST /chapters/rooms/backfill` makes them. It is **idempotent**: chapters that already have a `space_id` are skipped, and each link is only written while the chapter still has none. Archived chapters (the NYC chapter among them) are left alone. Each Room is logged ("Created the Room for the X chapter").
- **In Admin › Chapters**, "Rooms for chapters" runs the same two steps with one click each: **Check chapters without a Room** shows the dry run (each Room with its moderator and member counts), and **Create n Rooms** runs the backfill. Super Admin only. Shown while `chapter_rooms` is on.
- **The preview** (mock backend) doesn't make Rooms; the data service does.
- **Tests.** `cloudflare/data/test/chapter-rooms.test.mjs`, with made-up chapters only.

## Chapter auto-join (`chapter_auto_join`, `F-CHAPTER-AUTO-JOIN`)

A feature under **chapters**. It starts **off**: a missing row reads as off on the server, and it is in `MODULES_OFF_BY_DEFAULT`. Migration `0036_chapter_auto_join.sql` adds `chapter_placements`, with one row per member and chapter, ever.

- **When it runs.** When a member saves their **own** place (`POST /places/:id`), and when they **finish sign-up** with a place already given. Staff correcting someone's place doesn't place them.
- **Where to.** The most local live chapter whose areas cover the place: **city**, then **state or region**, then **country**. Ties go to Admin's order. The match uses the existing `placeInArea` (the one chapter area matcher on the server, the same rule as the app's directory), with `areaFit` for how close each area is.
- **Never placed:**
  - members who hide their location;
  - deleted, binned, demo and AI accounts;
  - an **archived** chapter (NYC stays archived).
- **Open or closed:**
  - **Open:** the member joins it, and its Room under `chapter_rooms`. They get one notification ("You've joined X. Switch or leave anytime."), and the placement is logged.
  - **Closed:** it is kept as a **suggestion** and logged. The member sees "Suggested for you: X" only once it opens, because a closed chapter isn't shown to members.
- **Never twice.** A member is placed in a given chapter at most once, so **leaving is respected** and isn't undone by a later move.
- **The notice** on the Chapters page offers **Switch to Y** for each other open chapter covering their place, **Leave X**, and **Close this note**. Each takes one click. `POST /chapters/:id/switch` is a plain leave plus join.
- **No backfill.** `GET /chapters/auto-join/dry-run` (Super Admin) returns, per chapter, how many existing members **would join** or **would be suggested** it, plus how many hide their location, have no chapter or are already placed. Counts only; it writes nothing.
- **Tests.** `cloudflare/data/test/chapter-auto-join.test.mjs` and `src/features/chapters/chapterAutoJoin.ui.test.tsx`. They use made-up places only (the region "Testlandia").

## Chapter leadership (`chapter_roles`, `F-CHAPTER-ROLES`) and leadership calls (`chapter_leadership_calls`, `F-CHAPTER-LEADERSHIP-CALLS`)

Both are features under **chapters**, and both start **off** (a missing row reads as off on the server). Migration `0037_chapter_roles.sql` adds settings, applications, terms and call markers. The server side is in `cloudflare/data/src/modules/chapterRoles.js`.

- **Roles.** Four per chapter, with plain titles: **Chapter Producer, Events Producer, Outreach Producer, Challenge Producer**.
  - The titles live in `chapter_role_settings`. The Super Admin renames them in Admin › Chapters, with no code change. A title left as it started shows in each member's language; a renamed one shows as written.
  - The **Chapter Producer is the existing chapter coordinator role** (`chapter_coordinators`), not a second one. Approving one makes them a coordinator, who moderates the chapter's Room. Stepping down, an expired term, or Admin removing the coordinator ends both.
- **Applying.** A member of the chapter (taking part in it) applies with a short "why you" note (10–600 characters), their availability, and the **Chapter Leadership Agreement**. The agreement is a draft for owner review: `docs/chapters/leadership-agreement.md`. The accepted version is stored with each application. One pending application per role.
- **Deciding: the Super Admin only** (owner rule).
  - The routes `/admin/chapter-leadership/*` are `superAdmin`. Coordinators and Chapter Producers (the chapter's own included), Room moderators and site moderators get **403**.
  - The approve and decline controls exist only in Admin › Chapters, which is the Super Admin's.
  - Each decision is audited with the Super Admin as the actor, and the applicant gets a notification.
- **Terms.** 6 months by default (`term_months`), up to **2 people per role** (`per_role`).
  - The daily job (`chapter-roles` on `0 9 * * *`) sends one reminder `remind_days` (30) before a term ends, then ends expired terms.
  - **Step down** is one click.
- **Leadership calls.** "Active member" means a member of the chapter whose session was used in the last 90 days, or who posted or commented in the last 90 days. Sessions roll forward 30 days when used, so this is "expires later than 60 days ago".
  - At **15** active members (`call_producer_at`), the chapter page shows "*{Chapter} · Chapter leadership* — This chapter is looking for a Chapter Producer — step in?" while nobody holds the role.
  - At **30** (`call_others_at`), the Events, Outreach and Challenge Producer roles open the same way.
  - Members get **one notification per threshold, ever** (`chapter_role_calls`). A chapter that dips below and comes back isn't announced again.
  - Calls are checked when someone joins, when the panel is read, and daily. They need `chapter_roles` on too.
- **Wording.** No "crew" in this feature's wording. `src/features/chapters/leadershipWording.test.ts` checks the en strings and the agreement.
- **Tests.**
  - `cloudflare/data/test/chapter-roles.test.mjs`, including the 403 checks and the audited approver.
  - `src/features/chapters/chapterLeadership.ui.test.tsx`.
  - They use made-up chapters only.

## New profile banner (`profile_banner_v2`)

A feature under **Profiles and accounts**, in the **You** group. It starts **off**: a missing row reads as off, and it is in `MODULES_OFF_BY_DEFAULT`. Off, the profile shows the old banner exactly as before. Migration `0038_profile_banner.sql` adds nullable columns to `profiles`; null means the default.

- **Crop and overlay** (`banner_zoom` 100–250, `banner_x` / `banner_y` 0–100, `banner_overlay` 0–100; `picture_zoom` 100–250, `picture_x` / `picture_y` 0–100). The defaults are banner 100/50/30/100 and picture 100/50/50.
  - `POST /profile/banner-look` saves them for **the profile's owner only**; staff are refused.
  - Every value is rounded and clamped into its range, and `null` puts the default back. The migration's checks hold the same ranges.
  - The images themselves still go through the picture upload and its checks.
- **Featured badge** (`featured_badge`). It is either `ambassador`, while the member is one, or a badge they earned **and pinned** that shows now. It is checked when saved and again when the profile is read, so a badge they unpin or lose is simply not featured; the first one they show takes its place.
- **Title** (`title`). Optional plain text, trimmed, at most 40 characters, edited in Edit profile (`POST /profile/save`; a save that doesn't send it keeps it, and an empty one clears it). The meta line is "<title> · since <year>" when it is set, otherwise "Member since <year>".
- **Member since** (`member_since_year`, migration `0042_member_since.sql`). Nullable; null means the year they joined. The year shows on the meta line in place of the join year.
  - `POST /profile/member-since { member, year }` is for **the Super Admin only**, for any member; members get 403, even for themselves.
  - The year is a whole number from 2000 to the current year. The migration checks the lower bound; the data service checks both.
  - Each change goes in the audit log with the Super Admin as the actor. The Super Admin sets it from the banner's ⋯ (Member since year…) or the member's profile editor.
- **On a phone** (under 640px, `iPhone.dc.html`). The banner is compact, so the tabs show on the first screen:
  - a 120px rounded banner, with the 76px picture overlapping it;
  - one small action beside the picture (Invite, or Connect and Message); the staff links (Edit, Banner and picture) move into ⋯;
  - small badge pills, the roles on one line, and place, title and year on one muted line;
  - the link tiles in one row that scrolls sideways;
  - the online dot only, with no "Online now" line.
  The profile tabs are one row that scrolls sideways. SparkScore starts as one line and opens to the full card on tap. The Overview's Links card is hidden, because the banner row shows the same links. Wider screens are unchanged.
- **`GET /profile-page/:handle`** adds `title`, `member_since_year`, `banner_look` and `banner_badges` (`{ featured, all }`) to a full profile only.
- **Tests.** `cloudflare/data/test/profile-banner.test.mjs`, `src/features/profiles/profileBannerV2.ui.test.tsx` and `src/features/profiles/profileBannerPhone.ui.test.tsx`, with made-up people only.
## Chapter elections (`chapter_elections`, `F-CHAPTER-ELECTIONS`)

A feature under **chapters** that starts **off**. The server also needs `chapter_roles` on: nested switches are one level deep, so the catalog parent is `chapters` and `chapterElectionsOn` checks `chapter_roles` too. Migration `0039_chapter_elections.sql` (additive) adds openings, offers, the voter list and the tallies. The server side is in `cloudflare/data/src/modules/chapterElections.js`.

- **Off:** the Super Admin picks among applicants, as before.
- **Applying.** The first application for a role opens an *opening*. Applications stay open `apply_days` (7). Meanwhile the Super Admin marks who is **eligible**. Approving directly is refused while a role is filled by election.
- **After applications close** (the daily job):
  - 1 eligible candidate: they get the role.
  - 2 eligible and 2 free places: both are offered to co-produce. Both accept: no election. Either declines: the chapter votes.
  - 3 or more: the chapter votes.
- **Voting.** Lasts `vote_days` (7).
  - Voters are members of the chapter who are active (the same 90-day signal as leadership calls) and whose accounts are at least `voter_min_age_days` (30) old. Candidates can vote.
  - One vote each. Voters get one notice when voting opens, and one reminder in the last 24 hours if they haven't voted.
  - The ballot shows each candidate's name, craft and "why you" note.
- **Secret ballot.** It is secret by design, not by a rule.
  - `chapter_election_voters` holds only *who has voted* (opening, profile; no candidate, no time).
  - `chapter_election_tallies` holds only *counts* (opening, candidate, votes; no voter).
  - Nothing links the two: not the API, not Admin, not the audit. The audit says only "Voted in the … election", and after closing it records the final tallies.
  - While voting, Admin sees only how many have voted.
- **Result: the Super Admin confirms.**
  - The top candidate wins on confirmation. The runner-up (a clear second) is offered co-producing if a place is free.
  - A tie: the tied candidates are offered to co-produce. If one declines, the Super Admin decides.
  - Fewer than `min_votes` (3) votes: the Super Admin decides.
- **Super Admin only.** Mark eligible, the openings list and confirm are `superAdmin` routes; everyone else gets 403. The controls exist only in Admin › Chapters.
- **Settings.** The four numbers are in Admin › Chapters next to the leadership settings.
- **Agreement.** It adds a fourth point for candidates: no buying votes, no gifts, no pressure (version `2026-12-13-draft.2`).
- **Activity.** Anyone who can call the API has a live session, so the activity rule mostly decides who gets the notices. Voting itself also checks the account's age and membership.
- **Preview.** The preview doesn't run elections: its daily job lives on the data service. There, the Super Admin approves directly.
- **Tests.**
  - `cloudflare/data/test/chapter-elections.test.mjs` covers ballot secrecy, the eligibility cutoffs, the tie, low turnout and the 403s.
  - `src/features/chapters/chapterElections.ui.test.tsx` covers the app.

## Chapter part F: production guide, partner venues, chapter vs chapter, monthly meetup

Four features under **chapters**, each with its own switch that starts **off** (a missing row reads as off). Migration `0041_chapter_part_f.sql` is additive. "The chapter's Producers" means its coordinators (the Chapter Producer role) always, and its Events, Outreach and Challenge Producers while `chapter_roles` is on.

- **Production guide** (`chapter_production_guide`, `F-CHAPTER-PRODUCTION-GUIDE`; `cloudflare/data/src/modules/chapterLocal.js`).
  - Entries come in four kinds: film office & permits, gear rental, labs, and locations & venues. Each has a name, link, area and note.
  - Members of the chapter suggest entries, up to 10 waiting at a time. The chapter's Producers and the Super Admin approve or decline them. Everyone else gets 403.
  - Everyone who can see the chapter sees approved entries.
  - The **area** (free text) is shown only to signed-in members of the chapter, its Producers and the Super Admin. Everyone else gets `area: null`.
- **Partner venues** (`chapter_venues`, `F-CHAPTER-VENUES`; `chapterLocal.js`).
  - Each card has a name, address, kind, notes and a contact link (https or mailto).
  - The chapter's **Events Producer** and the Super Admin keep them. Everyone else gets 403.
  - In the event form for a chapter's Room, its keepers can pick a venue to fill the event's location. Nothing else about events changes.
- **Chapter vs chapter** (`chapter_challenges_vs`, `F-CHAPTER-CHALLENGES-VS`; `chapterChallenges.js`).
  - **Marking a challenge:** only the Super Admin can mark a challenge inter-chapter.
  - **Which chapter an entry counts for:** the entrant's most local joined chapter, meaning the best area fit for their place, otherwise the first one they joined. It is written once, when the entry is first made, and **never moves**.
  - **The leaderboard** (`GET /challenges/:id/chapter-board`) shows chapter names and counts. It never shows members' names, except entrants who ticked "Show my name on the chapter leaderboard". Editing an entry without the box keeps their choice.
  - **Managing a chapter's entries:** the chapter's **Challenge Producer** and the Super Admin can take an entry out of the count or count it again. Everyone else gets 403.
- **Monthly meetup** (`chapter_meetup_rhythm`, `F-CHAPTER-MEETUP-RHYTHM`; `chapterMeetups.js`).
  - **The rule:** one per chapter, set by the **Events Producer** and the Super Admin. It names the 1st to 4th or last weekday of the month, a local time in the chapter's time zone, a title, and a venue or a place.
  - **The daily job** (`chapter-meetups` on `0 9 * * *`): makes each date in the next 30 days an **ordinary event** (kind meetup, approved) in the chapter's Room. RSVPs and "who's coming" are the existing event ones. Chapters without a Room are skipped.
  - **Never two events for the same date:** `chapter_meetup_occurrences` has one row per chapter and date as its primary key. That row is written in the same batch as the event, so a second or concurrent run fails on the key and rolls the event back too.
  - **Reminders:** members who are going get one reminder about a day before. The occurrence is claimed first, so a reminder is sent only once.
  - **Off:** no new dates and no reminders. Events already made stay. Removing the rule or pausing it does the same.
  - Changing a rule leaves dates already made as they are.
- **Preview:** the guide, venues and the meetup rule work in the preview. Meetup dates and the chapter leaderboard come from the data service only.
- **Tests:** `cloudflare/data/test/chapter-part-f.test.mjs` covers permissions and 403s, the area rule, the frozen chapter, names only when chosen, the date maths across daylight saving, the idempotent job (including concurrent runs), reminders and switching off. App tests are `src/features/chapters/chapterPartF.ui.test.tsx` and `chapterBoard.ui.test.tsx`. Made-up chapters only.

## The CI tests that hold it together

| Test | What it fails on |
|---|---|
| `src/core/modules/catalog.sync.test.ts` | `moduleCatalog.js` differs from the app's definitions, or a parent doesn't exist. Fix with `pnpm gen:modules`. |
| `cloudflare/data/test/module-catalog.test.mjs` | A route's `module:` is a switch that no server code reads, or isn't a switch at all and isn't listed as infrastructure. |
| `cloudflare/data/test/module-gate.test.mjs` | The modules in `moduleGate.js` stop answering `module_off` while off. |
| `cloudflare/data/test/nested-switches.test.mjs` and `src/core/modules/nested.test.ts` | Parent off doesn't turn a child off, or changes the child's own setting. |
| `src/features/admin/modulesViews.ui.test.tsx` and `superadmin/src/views.test.tsx` | The views, fold-outs and held children break on either site. |

## Consistent phone and tablet layout (`mobile_layout_v2`)

A lab switch (`L-MOBILE-LAYOUT-V2`) in the **Staff & site** group, with no parent. It starts **off**: it is in `MODULES_OFF_BY_DEFAULT`, and the catalog has `defaultOn: false`. It comes from the mobile audit (`docs/audits/mobile-2026-12-13`), which the owner approved on Dec 13, 2026.

- **How it works.** `MobileLayoutController` (`src/core/layout/mobileV2.ts`) puts `data-m2="on"` on `<html>`, plus:
  - `data-m2-page`: `home`, `messages` or `other`;
  - `data-m2-typing`: set while focus is in a text field.

  The rules are in `styles.css` under `[data-m2]`. The shared pieces only add class names, and those classes do nothing while the switch is off, so the site is unchanged until it is switched on. Theme and accent tokens are not touched.
- **The shared pieces:**
  - **Page titles** (`.ifc-page-title`, on `PageHeader` and the studio `PhotoHeader`): 32px on a phone, 40px on a tablet, 48px on a computer.
  - **Hero** (`Hero`, `.ifc-hero`): at most 220px tall on a phone and 300px on a tablet. The intro is kept to two lines and the actions to one line. With no picture there is no empty block, and with nothing at all it renders nothing.
  - **ChipRow** (`ChipRow`, `.ifc-chip-row`, also on `TabList` and `StudioTabs`): one line that scrolls sideways, with an edge fade. The chosen chip is kept in view.
  - **Button sizes** (`Button`/`ButtonLink`/`ButtonAnchor` `size`, or `.ifc-btn-sm/md/lg`): 36, 44 and 52px. The studio `goldButton`/`outlineButton` are 44px and `smallOutline` is 36px.
  - **Hit area** (`.ifc-hit`): a 44pt tap target drawn around the element, so the visuals stay the same size. Tabs and chips in a `ChipRow` are 44px tall themselves.
  - **Chat button** (`.ifc-chat-fab`):
    - it sits above the tab bar;
    - `#main` keeps room for it at the foot of every page;
    - while the chat window is closed, it is hidden in Messages and while you type.
  - **Tablet** (40rem–64rem, so an upright iPad mini): `.ifc-grid-2` gives two columns, and `.ifc-reading` gives a centred 680px column.
  - **Live now**: a 48px strip on every page except Home, which keeps the full card.
- **Tests:** `src/core/layout/mobileLayoutV2.ui.test.tsx`.

## Chapter wall (`chapter_wall`)

A switch under **Chapters** (`gate: chapters`) in the **Rooms & events** group. It starts **off**: it is in `MODULES_OFF_BY_DEFAULT`, the catalog has `defaultOn: false`, migration `0044_chapter_wall.sql` seeds its row as off, and the data service reads a missing row as off. It is the owner's request of Dec 14, 2026: chapter rooms and chapter group spaces (any Space a chapter is linked to) get the same wall that Room spaces have.

- **One wall, not a copy.** The wall is the chapter's Room's own Activity: the same posts, replies, reactions, photos and videos, pinned posts, reporting and moderation, through the same routes (`content.js`) and the same pieces in the app. `RoomWall` (`src/features/spaces/RoomWall.tsx`) is the Room page's post list, and now both the Room's Activity tab and the chapter page use it. The chapter page uses the Room's own composer (`SharePrompt`) and `PostCard`.
- **Who posts.** Posting, replying and reacting on a chapter's wall is for the chapter's members and coordinators, and the Super Admin (R-003). Anyone else is refused with "Only members of the <chapter> chapter can post on its wall." (`wallWriteCheck` in `cloudflare/data/src/modules/chapterWall.js`, called next to the area rule). On an archived chapter, only the Super Admin posts.
- **Leads moderate.** Chapter coordinators moderate their chapter's Room already (Chapter Rooms makes them its moderators): they hide and restore posts and replies, and resolve reports. With the wall on they also pin and unpin there, which elsewhere only site moderators do.
- **Guest preview.** On the chapter page, visitors and members who haven't joined see a read-only preview of the 5 newest posts, with no replies, no record of who reacted and no hidden posts. This shows only when the chapter is ticked for guest preview and the `guest_preview` switch is on. Otherwise they see a note to join. `GET /chapters/:id/wall` decides the mode: `full`, `preview`, `locked` or `none`.
- **Audit.** Every post, reply, reaction, taken-back reaction and author's own edit on a chapter wall writes one line to the audit log ("Posted on the <chapter> chapter wall", …), with the chapter's id. Hiding, pinning, editing someone else's post, reporting and resolving were already logged.
- **Off.** The chapter page shows no wall and links to its Room as before. The Room's rules are as before: anyone who can post in the Room can post there.
- **Tests:**
  - `cloudflare/data/test/chapter-wall.test.mjs`;
  - `src/features/chapters/chapterWall.ui.test.tsx`;
  - `src/core/modules/chapterWall.test.ts`.

## Invite links open the main site's sign-up (`invite_to_front_signup`)

A switch under **Onboarding** (`gate: onboarding`) in the **Outreach & analytics** group. It starts **off**: it is in `MODULES_OFF_BY_DEFAULT`, the catalog has `defaultOn: false`, migration `0047_invite_to_front_signup.sql` seeds its row as off, and the data service reads a missing row as off (`inviteToFrontSignupOn` in `cloudflare/data/src/modules/inviteFrontSignup.js`). It is the owner's request of Dec 14, 2026: "The referral link should point them to the onboard sign up link at https://www.theindiefilmcollective.org".

- **Two switches.** This one, and the main site's own `invite-welcome` module (its `site.config.json`, landing repo). While the main site's switch is off, its `_redirects` sends `/r/<code>` here as before. While it is on, `/r/<code>` opens the main site (`/?ref=<code>`), which asks `POST /front-site/invite` and, while this switch is off (`{ on: false }`), or on any answer but 200 or 429, still forwards to this community's `/r/<code>` page.
- **`POST /front-site/invite` `{ code }`.** Only from the main site's own pages (`FRONT_SITE_ORIGIN`; anything else is 403), at most 30 a connection an hour and 5,000 a day (`front_invite_lookups`, hashed connections kept a day; over: 429 `slow_down`). A code must look like one (3 to 64 letters, digits, `_` and `-`). A live link of a member who is not deleted or trashed (a demo member only while demo content is on) counts the click, as `/r/<code>` here does, and answers `{ on: true, valid: true, referrer, referrerPhoto?, referrerRing? }`: the display name, and the picture as a visitor sees it on the member's card (`visitorPhotoOf` in `profiles.js`: 400px, an https address or the picture's path; the same helper as the invite page photo, invite_page_welcome) with `referrerRing`, the `#rrggbb` outline colour of their primary role (`roleRing.js`, a copy of the app's role-colour defaults kept equal by `src/core/roleColors/serverCopy.test.ts`; gray `#8A8A8A` with no primary role or for an AI account). No picture: neither field. Never an email or anything else. The main site shows the picture as the community's avatar does: a 112px rounded square (22%) with a 3px outline in that colour. Any other code: `{ on: true, valid: false }`, nothing counted.
- **The credit.** The main site sends the code with the sign-up card (`referral_code`). The front Worker keeps it (its migration 0003), the front-site job copies it here, and `POST /onboarding-signup` takes it too (a code without a code's shape is dropped; a card keeps the first code it came with). When the card's person joins through their invite link (`POST /onboarding/claim`), `creditCardReferral` records the referral with Join's rules: switch on, live link, not their own, not an AI account, not referred already, within the referral window of billing settings. The link's sign-up count goes up by one.
- **Off.** Nothing changes: invite links go to this community's `/r/<code>` page, which keeps working either way.
- **Not covered.** A card already here by email before the person used the invite link keeps no code (the front-site job never overwrites a card), and a person who joins without their invite link (no claim) is not credited this way; Join's remembered link still covers people who arrive through `/r/<code>` here.
- **Tests:**
  - `cloudflare/data/test/invite-front-signup.test.mjs`;
  - `src/core/modules/inviteToFrontSignup.test.ts`;
  - `src/core/roleColors/serverCopy.test.ts`.

## Invites count before launch (`invite_request_credit`)

A switch under **Onboarding** (`gate: onboarding`) in the **Outreach & analytics** group. It starts **off**: it is in `MODULES_OFF_BY_DEFAULT`, the catalog has `defaultOn: false`, migration `0048_invite_request_credit.sql` seeds its row as off, and the data service reads a missing row as off (`inviteRequestCreditOn` in `cloudflare/data/src/modules/inviteRequestCredit.js`). The owner's decision of Dec 14, 2026: "Both, shown separately".

- **Two counts.** **Invited**: people who sent the sign-up card through the member's invite link. **Became members**: people who then created their account (the `referrals` rows `creditCardReferral` and Join already write; unchanged). No reward or points logic is attached to Invited.
- **Recording.** A card with a `referral_code` counts as soon as it reaches the community: `POST /onboarding-signup` records it at once, and the front-site job (`front-site-signups`, every 10 minutes) records its copies and any card still unchecked. One row per card in `invite_requests` (keyed by the card's id), so a card sent or read again never counts twice. Only a live link (`linkByToken` with `revoked_at is null`) of a member who isn't deleted counts; a card with the inviter's own email never does. A card that earns nothing is kept with no referrer so it isn't checked again. A card deleted from Admin takes its count with it. Recording happens whether the switch is on or off.
- **Backfill.** The migration counts cards already holding a short code; cards holding a long token (only matchable by its hash) are counted by the job's next run.
- **Shown (switch on only).** The member's own `/ambassador` page shows Invited and Became members beside Clicks and Went on to pay (`invited` in `GET /billing/ambassador-dashboard`). Admin, Billing shows **Invites by member**, each inviter's two counts (`GET /billing/invite-counts`, Super Admin only). Counts only, never who was invited.
- **Off.** The counts aren't sent or shown; the `/ambassador` page is as before.
- **Tests:**
  - `cloudflare/data/test/invite-request-credit.test.mjs`;
  - `src/core/modules/inviteRequestCredit.test.ts`;
  - `src/features/billing/inviteRequestCredit.ui.test.tsx`.

## Green Rooms (`green_rooms`)

A switch under the core **Spaces** area (`parent: core_spaces`, no gate) in the **Meetups** group. It starts **off**: it is in `MODULES_OFF_BY_DEFAULT`, the catalog has `defaultOn: false`, migration `0049_green_rooms.sql` seeds its row as off, and the data service reads a missing row as off (`greenRoomsOn` in `cloudflare/data/src/modules/greenRooms.js`).

- **Made.** When someone becomes a member through a member's invite link (a new `referrals` row, from Join's `claimReferral` or `creditCardReferral` on `POST /onboarding/claim`) and the inviter has no Green Room yet, one is made: "<inviter's display name>'s Green Room". It's an ordinary group Room with the existing **Application only** visibility; `spaces.green_room_of` names its host. One per member, ever: the column is unique, and a room in the trash keeps its place, so no second room is made. A deleted, trashed, AI or demo inviter gets none. Nothing is made while the switch is off.
- **Host.** The inviter is a member and moderator of the room, so they change its picture, banner and posts like any Room host. They can't leave their own room.
- **Members.** Everyone who joins through the inviter's link is added automatically, once (`green_room_auto_adds`), and gets a notice saying whose room it is; the room page shows the same note with "You can leave any time". Leaving works as in any Room; the backfill never adds a leaver back. The inviter is never added twice.
- **Joining.** Other members see the room (Application only) and ask to join (`POST /green-rooms/:id/ask`); the host approves or declines (`POST /green-room-requests/:id/answer`). Anyone else is refused (403). A Super Admin can always answer, and a Super Admin's answer on a room they don't host is written to the audit log (R-003).
- **Super Admin audit (R-003).** Every write a Super Admin makes inside a Green Room they don't host is written to `audit_log` (area `green_room`, action `super_admin_action`), whatever route made it: editing the room (name, picture, banner, About, settings, Room switches), adding or removing members (`POST /green-rooms/:id/members/:pid/remove`, host or Super Admin; the host stays), posting, hiding or trashing posts, comments and Room Chat messages, and trashing the room. `src/greenRoomAudit.js` finds the room before the handler runs and writes the line only when the write succeeded. The line holds the route and ids only, never message text. Join-request answers keep their own line (`approve`/`decline`).
- **Chat.** Room Chat, as in any Room.
- **Grouping.** Rooms lists them under **Green Rooms**: a Type option in the Studio layout, a filter chip in the classic layout (both only while the switch is on and a Green Room exists).
- **Backfill.** Turning the switch on in Admin, Modules runs the backfill at once for referrals made before (`setCommunityModule`, audit line with counts only); the scheduled job `green-rooms` (every 10 minutes) finishes anything left and catches any referral the live hook missed. Both use the same rules as a new member.
- **Off.** No room is made, nobody is added, and Green Rooms are hidden from everyone but the Super Admin. Their rows are kept for when it's turned back on.
- **Names.** The room's name and tagline are stored in English, like every Room; the app shows them in the reader's language while the host hasn't renamed it.
- **Tests:**
  - `cloudflare/data/test/green-rooms.test.mjs`;
  - `src/core/modules/greenRoomsCollectiveFellow.test.ts`;
  - `src/features/spaces/greenRooms.ui.test.tsx`.

## Collective Fellow badges (`collective_fellow`)

A switch under **Badges** (`gate: badges`) in the **People** group. It starts **off**: it is in `MODULES_OFF_BY_DEFAULT`, the catalog has `defaultOn: false`, migration `0050_collective_fellow.sql` seeds its row as off, and the data service reads a missing row as off (`collectiveFellowOn` in `cloudflare/data/src/modules/badges.js`).

- **Usher** (`fellow_starter`, an effort badge): 10 people **Invited** (`invite_requests` crediting the member).
- **Collective Fellow I, II, III, IV** (`collective_fellow_1` to `_4`): 5, 10, 20 and 50 people who **Became members** (`referrals` whose new member is a real person). No cap; levels are kept once earned. The date earned is when the count reached the level.
- **Shown** like Luminary: in Your badges in grey with how to earn it until then; each opens a pop-up explaining it (`FellowDialog`), and members can pin them.
- **Renaming.** The ids stay; the names are only in `src/locales/*/badges.json` (`names.fellow_starter` etc.).
- **Off** (or Badges off): nobody earns or sees them.
- **Tests:**
  - `cloudflare/data/test/collective-fellow.test.mjs`;
  - `src/core/modules/greenRoomsCollectiveFellow.test.ts`;
  - `src/features/badges/collectiveFellow.ui.test.tsx`.

## Branded email layout (`email_template_v2`)

A lab switch (`L-EMAIL-TEMPLATE-V2`) in the **Outreach & analytics** group, with no parent. It starts **off**:
- in the app, it is in `MODULES_OFF_BY_DEFAULT`;
- the catalog has `defaultOn: false`;
- the data service reads a missing row as off (`emailTemplateV2On` in `cloudflare/data/src/emailLayout.js`).

While it is off, every email is exactly as before, and the weekly summary queues exactly the data it did.

- **On:** every email the data service sends uses one layout, `brandedEmail()` in `src/emailLayout.js`. That covers the outbox emails (weekly summary, guide notes, Lab, membership, team alerts, member invites), the onboarding invite, the sign-in code and the newsletter. The look is the site's own, dark everywhere (owner, Dec 14: "welcoming and inviting, kind and loving"):
  - **Colours:** an ink ground (`#0b0b0d`), cards in `#121215` with a hairline, and gold for accents and buttons.
  - **Header:** the full clapper logo (`/email/ifc-logo-hero.png`, shown 150px wide, with alt text) over a soft gold glow. A small gold line sits under it.
  - **Type:** Cormorant Garamond headings with one gold italic word (written `*like this*`), and Inter for the words, with Georgia and the system sans as fallbacks.
  - **Weekly summary**, with the owner-approved copy from the Dec 14 mockup:
    - "Hi {name}, we saved you a *seat*", then the "you belong here" intro.
    - Coming up: event cards with a red calendar tile. The tile has a dark band with the month, the day big on red and the year, a white edge and a soft shadow. The weekday and time sit under it in a dark left column. Each card has an Online tag where it applies and "Save your seat".
    - Please welcome our newest family: chips with initials, role and chapter, then "Come say hi".
    - Fresh from the community: one featured Rough Cut with "Watch and cheer them on", then posts with "Read and reply".
    - "See everything on Discover", and a thank-you line before the sign-off.
    - The new members (joined in the last 7 days) and the featured Rough Cut (listed to all members in the last 14 days) are only gathered while the switch is on.
  - **Sign-off:** the closing words ("See you on set,"; a guide email still signs as its guide), then the **signature area of the website's sign-up email** (EM-SIG-001, owner Dec 22, 2026; `src/emailSignatureArea.js`): Lights. Camera. Community., the photo, the handwritten signature, Joseph A. Eulo, Founder & Community Director, the email and website rows and the "Follow my work" icons. The phone row, WhatsApp and "Save my contact" show only when the data service has `SENDER_PHONE`, `WHATSAPP_FOUNDING_URL` and `CONTACT_CARD_URL` set (none are today). Pictures are the website's files (`https://www.theindiefilmcollective.org/assets/email/`). The `email_settings` name and title (migration `0045`, `GET`/`PUT /admin/email-settings`, audit logged) are still kept but no longer shown.
  - **Footer:** the sign-up email's dark footer: Follow the collective (Facebook group), indie film collective inc., the nonprofit line, the street address, then why the email came, followed by **Change how often · Unsubscribe** on emails you can turn off and **Email settings** on required ones (the same addresses as before).
- **Off or on, every email ends with that same signature area** (EM-SIG-001): while the switch is off, the plain emails end with it as a dark card, carrying their own unsubscribe link in its footer. Tests: `cloudflare/data/test/email-signature-area.test.mjs`.
  - **Mail apps:** `color-scheme: dark`, so mail apps leave the email as it is rather than inverting it. Plain text alongside, inline styles, 600px wide, a phone layout, and alt text on every picture.
  - **Subjects** are unchanged.
- **The sign-in code keeps no links at all**, not even on the logo, as before.
- **Summary event titles** are tidied for display only, with `cleanTitle`. What a title says is fixed at its source (Engineer 6, #72).
- **Previews and tests:**
  - before/after previews at phone and desktop widths: `docs/audits/email-2026-12-14`;
  - tests: `cloudflare/data/test/email-template-v2.test.mjs`.

## Invite page photo (`invite_page_welcome`)

A feature under **Profiles and accounts** (a core area, so it has no gate) in the **Outreach** group, next to Short referral links. It starts **off**: it is in `MODULES_OFF_BY_DEFAULT`, the catalog has `defaultOn: false`, migration `0046_invite_page_welcome.sql` seeds its row as off, and the data service reads a missing row as off. It is the owner's request of Dec 14, 2026: the referral landing page (`/r/:token`) should feel warmer and more personal.

- **On.** The page shows the inviter's profile photo with the design-system `<Avatar>` at size `xl` (112px, the rounded square, the primary-role colour outline from `useRoleRing` when `role_colors` is on; the same as the profile page), labelled with the inviter's name, above the headline "<name> invited you to join them at the Indie Film Collective" (`ReferralLanding.invitedWarm`). The body text and buttons are unchanged.
- **Photo rules.** `POST /billing/referral-click` adds `referrerPhoto` whenever the inviter has a profile picture, by the visitor card's rule (the picture is on the member card visitors always see), and never for a deleted, trashed or hidden demo profile. It is the 400px picture: an https address, or the picture's path, which the app turns into the address with its media settings (`cloudflareBilling.ts`). With it comes `referrerRole`, the inviter's primary role id (lowest rank; none for an AI account), for the outline. Nothing else about the inviter is sent.
- **No photo.** The warm headline shows on its own, with no avatar, initials or placeholder (owner's decision).
- **Preview (mock backend).** `src/core/billing/mockInvitePhoto.ts` wraps the mock's referral click from outside and reads only the switch and the inviter's member card; the mock billing store (`mockBilling.ts`, which keeps the demo's Stripe settings) is not changed and nothing new is saved. The mock's click only names the inviter, so the preview finds them by name and shows no photo when no member, or more than one, has it.
- **Off.** The answer and the page are as before: "<name> invited you to the Indie Film Collective" (`ReferralLanding.invited`), no photo.
- **Tests:**
  - `cloudflare/data/test/invite-page-welcome.test.mjs`;
  - `src/features/billing/invitePageWelcome.test.tsx`;
  - `src/core/billing/cloudflareBilling.test.ts` (the photo address).

## Copy my invite link page (`copy_invite_link`)

A feature under **Profiles and accounts** (a core area, so it has no gate) in the **Outreach** group, next to the other invite switches. It starts **off**: it is in `MODULES_OFF_BY_DEFAULT`, the catalog has `defaultOn: false`, migration `0051_copy_invite_link.sql` seeds its row as off, and the data service reads a missing row as off. It is the owner's request of Dec 14, 2026: the member welcome email gets one gold button, "Copy my invite link", and email clients can't run a copy script, so the button opens a page that can.

- **The page.** `community.theindiefilmcollective.org/copy-link/<code>` (`CopyInviteLinkPage.tsx`) shows `https://theindiefilmcollective.org/r/<code>` in a large, selectable box, a full-width gold **Copy link** button (`navigator.clipboard.writeText`, then "Copied!"), and, where the browser has a share sheet (`navigator.share`), a **Share** button with "Join me on the Indie Film Collective" and the link. If the browser refuses the copy, the page selects the link and says to tap and hold it. No sign-in is needed: the link is already public.
- **The code.** Checked by shape first (`isInviteCodeShape`: a short code of 3 to 30 letters, digits, `_` and `-`, or a 43-character long token, the same codes `/r/<code>` takes), then with `POST /billing/invite-link-check`, which answers `{ on, valid }` only: valid for a live link whose member isn't deleted, trashed or a hidden demo profile. It counts no click and sends nothing about the member, not even their name. A malformed code is never sent. Malformed or unknown: "This invite link isn't valid".
- **Off.** The address shows the app's Not found page, and the check answers `{ on: false }` for every code.
- **Supabase** has no check that leaves the click count alone, so there the page checks the code's shape only.
- **Tests:**
  - `cloudflare/data/test/copy-invite-link.test.mjs`;
  - `src/features/billing/copyInviteLink.test.tsx`;
  - `src/core/billing/cloudflareBilling.test.ts` (the check).

## Founding Member badge (`founding_member_badge`)

A feature under **Profiles and accounts** (a core area, so it has no gate) in the **People** group. It starts **off**: it is in `MODULES_OFF_BY_DEFAULT`, the catalog has `defaultOn: false`, migration `0052_founding_member_badge.sql` seeds its row as off, and the data service reads a missing row as off. The welcome email promises Founding Members a badge on their profile; the owner chose the badge only for now (Dec 2026). **Studio-level benefits are not part of this** and are deferred.

- **Who.** A member whose account was created before `2027-01-01T05:00:00Z` (midnight in New York on Jan 1, 2027) is a Founding Member. It is worked out from `profiles.created_at` each time it is read (`cloudflare/data/src/modules/foundingMember.js`, the same rule in `src/core/foundingMember/rule.ts`); no flag is stored and nothing is backfilled. AI accounts never are.
- **By hand.** The Super Admin can make anyone a Founding Member, or take it from anyone, from the Staff menu on their member card (`POST /admin/founding-member { member, status }`, `status` is `granted`, `revoked`, or `auto` to go back to the join date). Exceptions live in `founding_member_overrides`. Every change is in the Audit log (`founding_member_grant`, `founding_member_revoke`, `founding_member_reset`, with before and after). It works while the switch is off, so the list can be ready before it goes on. Moderators and members are refused, and View as is refused.
- **Where it shows.** A gold (`#fcc01a`) "Founding Member" pill beside the name on the profile (profile page, banner v2 and the Studio profile header), and a small gold medal beside the name on member cards (`FoundingMemberBadge.tsx`). The data service sends `founding_member: true` only on full profiles and full member cards (not on the card-only view a visitor gets), like the join date it comes from.
- **Off.** Nobody carries it anywhere: the data service leaves the field out, and the app checks the switch too.
- **Supabase** has no Founding Member data: the badge never shows there and grant/revoke is refused.
- **Preview.** Preview members have only a join year, so a year up to 2026 counts as before the cutoff.
- **Tests:**
  - `cloudflare/data/test/founding-member-badge.test.mjs` (switch off and on, the cutoff boundary, grant, revoke and reset audited, who may set it);
  - `src/core/foundingMember/foundingMember.test.ts` (registration in both Super Admin areas, the rule);
  - `src/features/badges/foundingMember.ui.test.tsx` (profile and member cards on and off, a 2027 member, grant and revoke from the Staff menu with their audit lines).

## Collective Kindness Code agreement (`code_of_conduct`)

A module in the **Sign-in & safety** group (no gate). It starts **off**: it is in `MODULES_OFF_BY_DEFAULT`, the catalog has `defaultOn: false`, migration `0053_code_of_conduct.sql` seeds its row as off, and the data service reads a missing row as off. The owner asked that everyone read and agree to the Community Code of Conduct before using the community (Dec 2026). The wording is converted from the Dec 2026 draft and **has not been approved by the owner yet**.

- **Its name (owner, Dec 18 2026).** Members see it as **The Collective Kindness Code** (page heading, checkbox, links), and **the Kindness Code** in running sentences after that. Public shorthand: **IFC Kindness Code** (docs and outside mentions only). The `/code-of-conduct` page shows the subtitle "The Indie Film Collective Code of Conduct" under the heading, so its legal meaning stays clear. Wording only: the URL, routes, the switch id `code_of_conduct`, tables and code names are unchanged. Wherever it is listed with the Terms of Service and Privacy Policy it goes last ("the Terms of Service, Privacy Policy and The Collective Kindness Code"); no such list exists in the community app yet.
- **The text.** One file, `src/legal/code-of-conduct.md`: swap it to change the wording. Its `Version:` line is what members agree to; it must equal `CONDUCT_VERSION` in `cloudflare/data/src/modules/conduct.js` (a worker test checks). Change both (1 to 2) to ask everyone to agree again.
- **Who is asked.** While on, every signed-in member, new or existing, who hasn't agreed to the current version. `WelcomeGate` (around every page in the app shell) sends them to `/welcome/code-of-conduct?next=<page>`: the Code, a checkbox ("I've read The Collective Kindness Code and agree to follow it") and an Agree button; then back to the page they asked for. Open without agreeing: the agreement, `/code-of-conduct`, the three policies, sign-in pages, Settings and Help (`pathSkipsConduct`).
- **Stored.** `conduct_agreements (profile_id, version, agreed_at)`, one row per member and version, kept for good. `GET /conduct/status` and `POST /conduct/agree { version }` (signed in; a version that isn't the current one is refused, View as is refused). Agreeing is the member's own action, so it writes no audit line.
- **Where to read it.** `/code-of-conduct` (anyone while on; only the Super Admin, with a note, while off), linked in the site footer and on Help.
- **Super Admin.** Admin, **Welcome flow** (`GET /admin/welcome-funnel`, Super Admin only): counts only, never names. Agreements per version, and the funnel: signed up, agreed to the current Code, has every required part of a profile (photo, name, place, a role, bio; see Required profile), finished the tour (counted once the guided tour exists; "Not counted yet" before). AI and deleted accounts are not counted.
- **Not enforced on the server yet.** The gate is in the app: a member who hasn't agreed could still call the data service directly. Server-side refusal of writes is a follow-up.
- **Supabase** has no agreements: nobody is asked there.
- **Tests:** `cloudflare/data/test/code-of-conduct.test.mjs`; `src/core/modules/welcomeModules.test.ts` (registration in both Super Admin areas, migration seeds off); `src/features/conduct/conduct.ui.test.tsx` (off, on, the tick, back to the page asked for, open pages, a stale version, the Welcome flow tab).

## Kindness Code version 2 (`kindness_code_v2`)

A feature under **Collective Kindness Code agreement** (`code_of_conduct`), in the **Sign-in & safety** group (KC-002, owner decision Dec 20, 2026: "V2, members re-accept"). It starts **off**: in `MODULES_OFF_BY_DEFAULT`, catalog `defaultOn: false`, in `moduleGate.js` `SEEDED_OFF`, seeded off by migration `0081_kindness_code_v2.sql`, and a missing row reads as off (no 500 before the migration). It shows in Admin and Super Admin, Modules, folded under the Kindness Code switch.

- **The texts.** Version 2 is `src/legal/code-of-conduct.md` (DRAFT until the owner approves it); Version 1 is kept word for word in `src/legal/code-of-conduct-v1.md`. Their `Version:` lines equal `CONDUCT_VERSION_V2` and `CONDUCT_VERSION_V1` in `cloudflare/data/src/modules/conduct.js` (a worker test checks). The website keeps identical copies (`legal/code-of-conduct.md`, `legal/versions/code-of-conduct-v1.md`) behind its own setting `KINDNESS_VERSION` ("1" by default).
- **Off.** The current version is 1: the card, the agree page and `/code-of-conduct` show Version 1, exactly as before. Nothing changes.
- **On** (needs `code_of_conduct` on too). The current version is 2. A member whose newest agreement is an older version sees the same Kindness Code card once at sign-in, with "We’ve updated the Kindness Code." and a short line saying what's new, and must tick and agree to go on. `GET /conduct/status` returns `previous_version` for them. Members who never agreed see the normal card, at version 2.
- **Stored.** A new `conduct_agreements` row for version 2 with the server's time (the version 1 row is kept). The first agreement to version 2 writes one audit line (area `members`, action `conduct_v2_agreed`, detail `{ version, previous_version }`).
- **Switch back off.** Version 1 is current again; members who agreed to version 1 aren't asked.
- **Teens and others.** No special case.
- **Tests:** `cloudflare/data/test/kindness-code-v2.test.mjs`; `cloudflare/data/test/code-of-conduct.test.mjs`; `src/core/modules/welcomeModules.test.ts`; `src/features/conduct/conduct.ui.test.tsx`; `e2e/kindness-code-v2.spec.ts` (off, on, the re-accept at 1280 and 390).

## Kindness Code in four cards (`kindness_cards_split`)

A feature under **Collective Kindness Code agreement** (`code_of_conduct`), in the **Sign-in & safety** group (KC-004, owner Dec 20, 2026: "break that into separate cards so people can get a little bit at a time", four cards chosen). It starts **off**: in `MODULES_OFF_BY_DEFAULT`, catalog `defaultOn: false`, in `moduleGate.js` `SEEDED_OFF`, seeded off by migration `0086_kindness_cards_split.sql` (which stores nothing else). A missing row reads as off. Listed in both Super Admin areas (Admin, Modules and the Super Admin site's catalog).

- **Off.** The single Kindness Code card shows exactly as today, in the sign-in pop-up and on `/welcome/code-of-conduct`.
- **On** (needs `code_of_conduct` on too). The same screen as four short cards (`src/features/conduct/KindnessSteps.tsx`): 1. the welcome (or "We’ve updated the Kindness Code." for the Version 2 re-accept), eyebrow, title, subtitle and where it applies; 2. What we stand for; 3. We do and We don’t (side by side on a computer, stacked on a phone); 4. the report box, the membership note, the ONE tick box, Agree, errors and the version line. Each card fits a 390x844 phone screen without scrolling. Four dots and "Step X of 4" (a polite live region), Back and Next buttons, focus on each card's heading, "Read the full Code" on every card, and the slide-in is skipped under reduced motion.
- **Words.** Every word is the single card's (the `conduct` namespace in en, es, fr, pt); only `Steps.progress`, `Steps.next` and `Steps.back` are new (flagged in `src/locales/review/conduct.md`).
- **Stored.** Nothing new: the agreement is the same `/conduct/agree` call with the same version (Version 1, or Version 2 while `kindness_code_v2` is on).
- **Tests:** `cloudflare/data/test/kindness-cards-split.test.mjs`; `src/features/conduct/kindnessSteps.ui.test.tsx`; `src/core/modules/welcomeModules.test.ts`; `e2e/kindness-cards-split.spec.ts` (off, on, on with Version 2, at 1280 and 390).

## Messenger chat heads and one-to-one calls (`messenger_chat_heads`)

A feature under **Messages** (`messages`), in the **Everyday** group (MSG-001, owner Dec 17, 2026: the docked chats should work like Facebook Messenger chat heads). It starts **off**: in `MODULES_OFF_BY_DEFAULT`, catalog `defaultOn: false`, in `moduleGate.js` `SEEDED_OFF`, seeded off by migration `0097_messenger_chat_heads.sql`. A missing row reads as off. Listed in both Super Admin areas (Admin, Modules and the Super Admin site's catalog). It also needs **Docked chat on desktop** (`docked_desktop_chat`) on; calls need **Cloudflare video** (`realtime_video` with its keys).

- **Off.** Docked chat, the tabbed chat window and the Messages page are exactly as before (the Messages page's call buttons still post a meeting link).
- **On.** Each docked chat window's top shows the person's photo, name and "Active now" or "Active 3h ago", with Call, Video call, Minimise and Close (`src/features/support/DockedChats.tsx`, `ChatHeads`). Minimise folds the chat into a round photo bubble on the right edge; the window stays mounted, so a click reopens it as it was left. Close removes the window and its bubble; the conversation stays in Messages and a new message from them brings a bubble back. Several minimised chats are several bubbles. Phones get the same, one chat window at a time.
- **Calls.** Call and Video call ring the other member (`src/features/messenger/CallLayer.tsx`): the caller's window shows their photo, name and "Calling…", with camera, microphone and a red hang-up; the other member's screen shows an incoming-call window with Accept and Decline. Once answered, both join the call's Cloudflare Realtime room (the same `RealtimeRoom` as Meetings, through `POST /calls/realtime`): their video fills the window, your camera is small in the corner. A ring lasts 45 seconds, then reads missed. One call at a time per person.
- **Ringing.** No push path reaches one member (the presence room only broadcasts who is online), so the app asks `GET /calls/incoming` every 4 seconds while it is open and the switch is on (8 seconds while the tab is hidden: 450 requests an hour for each tab left open in the background, 240 when it was 15 seconds).
- **Ring sound** (MSG-004). The person called hears the Indie Film Collective ringtone (`public/audio/calls/ifc-ring-slate-v1.mp3`, made by `scripts/audio/ifc-ring-slate.py`), the caller a softer tone (`ringTones.ts`, made in code, which also has the fallback for when the file can't load; `ringSound.ts` plays them), at most 45 seconds, stopped by any answer, Silence (which doesn't decline), hang-up or leaving. One tab rings when several are open; answering or silencing in one quiets the others. The tab title takes turns with the caller's name; phones that can, vibrate. Browsers allow sound only after the member has clicked or tapped the page once since opening it; before that a call shows silently. On an iPhone the ring uses the "ambient" audio session, so the silent switch mutes it. The app has to be open.
- **The video window** (MSG-004). 16:9 and up to 800 px wide on a computer; upright on phones and tablets in any orientation (told apart by `(hover: none) and (pointer: coarse)`, the `handheld:` variant in `styles.css`). It opens in the middle and can be moved by its top with a mouse, a finger or the handle's arrow keys (Enter or a double click puts it back); it stays fully on screen and is remembered for that call only (`useMovableWindow.ts`). A picture from an upright phone is shown whole in a wide window (`CallVideo.tsx`). The slate logo sits bottom right on a computer and top left on phones and tablets. Voice windows stay at the bottom and don't move.
- **Rules.** Only members who may message each other can call (blocks either way, who-can-message, AI accounts). R-003: a call is readable and joinable by its two people only, the Super Admin included; nothing is recorded (`messenger_calls` keeps who, voice or video, and the times). "Active ... ago" (`messenger_last_active`, written at most once a minute by the ringing check) shows only to someone you already have a conversation with, never across a block, and never when "Show when I'm online" is off. Video counts toward the monthly Realtime cap.
- **Group calls** (MSG-003, switch `messenger_group_calls`, off, seeded by `0098_messenger_group_calls.sql`; needs this switch too). **Add people** sits in the call window's row of controls, voice and video. It opens a search over the window (`AddPeople.tsx`); the people picked ring like any call (`POST /calls/:id/invite`), and their incoming card says who is calling and how many others are in it. From then on everyone is shown together (`CallGroup.tsx`): a grid that fits the window, or photos and names on a voice call, with name, muted and "Calling…". The call goes on when someone declines, misses it or leaves, and ends when fewer than two people are in it and nobody is being rung. Limits: `live_settings.meeting_participant_cap` people, the caller included; someone can be rung into one call three times, two minutes apart, plus hourly limits per pair, per person rung and per inviter. Whoever can't be added is only named ("can't be added right now"), never why, so a block can't be read from it. Only people in the call or being rung for it can read or join it. Off: calls are one to one, as before.
- **Call notifications** (MSG-008, switch `messenger_call_push`, off, seeded by `0099_messenger_call_push.sql`; needs this switch, **Push notifications** and both OneSignal keys). When a call or group invite rings, `cloudflare/data/src/callPush.js` sends "X is calling you" through OneSignal at once (not the outbox), after the route has answered, high priority, for 45 seconds. Unanswered, "Missed call from X" takes its place: at once when the caller hangs up or their screen sees the ring end, otherwise by the minute job `settle-call-pushes`. Only to members with phone and browser notifications on; **Calls** in Settings turns these off (`messenger_call_push_off`). An app opened in the last 90 seconds gets 9 seconds to ring by itself first, and then no notification is sent. At most three per caller and member in ten minutes. Shows the caller's name in the member's language and opens their conversation; never message text. A shown notification can't be taken back when the call is answered on another device. iPhone allows web notifications only from the Home Screen: `public/manifest.webmanifest` makes that possible, and Settings says how. No service worker of our own; `OneSignalSDKWorker.js` is unchanged.
- **Preview.** Calls ring and connect in this browser as a picture (no video service); a call ringing for the signed-in member can be placed in `localStorage` `ifc-demo-messenger-v1`.
- **Tests:** `cloudflare/data/test/messenger-chat-heads.test.mjs`, `messenger-group-calls.test.mjs`, `messenger-call-push.test.mjs`; `src/features/outreach/outreach.ui.test.tsx`; `src/features/messenger/chatHeads.ui.test.tsx`, `useMovableWindow.test.tsx`, `ringSound.test.tsx`, `callGroup.test.tsx`; `src/core/modules/welcomeModules.test.ts`; `e2e/messenger-chat-heads.spec.ts`, `messenger-group-calls.spec.ts`, `messenger-call-push.spec.ts`.

## Required profile (`profile_required`)

A feature under **Profiles and accounts** (a core area, so no gate) in the **You** group. It starts **off**: in `MODULES_OFF_BY_DEFAULT`, catalog `defaultOn: false`, seeded off by migration `0054_profile_required.sql` (which stores nothing else). The owner asked that profile setup be completed before members use the community (Dec 2026).

- **Required.** While on, four of the five setup steps can't be skipped: photo, name and place ("basics"), roles, bio. The cover stays optional. The setup page shows "This step is required to join the community" instead of Skip for now. The data service refuses `POST /onboarding/step { skip: true }` for a required step (`cloudflare/data/src/modules/profileRequired.js`, used in `members.js`); the preview does the same.
- **Who is sent.** Members, new and existing, missing any required part are sent to `/welcome?step=<first missing>` by `WelcomeGate`, after the Kindness Code when that is on too. The profile's own fields decide (`missingProfileSteps` in `src/core/profileRequired`), so filling them in on the profile editor counts; `/welcome`, `/me/edit` and `/members/<handle>/edit` stay open, plus the Code of Conduct's open pages.
- **Funnel.** Admin, Welcome flow counts members with every required part (`PROFILE_COMPLETE_SQL`), counts only.
- **Not enforced on the server beyond setup.** Like the Kindness Code gate, other routes don't refuse an incomplete profile.
- **Tests:** `cloudflare/data/test/profile-required.test.mjs`; `src/core/modules/welcomeModules.test.ts`; `src/features/welcome/profileRequired.ui.test.tsx`.

## Report a bug upgrade (`bug_report_v2`) and Suggest a feature (`feature_suggestions`)

Two switches in the **You** group, both **off** to start: in `MODULES_OFF_BY_DEFAULT`, catalog `defaultOn: false`, seeded off by migration `0055_feedback_forms.sql`. `bug_report_v2` is a feature under **Report a Bug** (`report_bug`), so its routes close for members while Report a Bug is off; `feature_suggestions` is a module of its own. The owner asked for dedicated Report a bug and Suggest a feature buttons with dropdowns, a text box and screenshot and file uploads (Dec 2026).

- **Report a bug (upgraded).** With both switches on, `/report-bug` shows a form with a category (Something's broken, Looks wrong, Too slow, Can't sign in / account, Messages & notifications, Other), a severity (Minor, Annoying, Blocks me), what happened, what was expected, and up to five screenshots and files (images, PDF, text and log files, MP4/MOV/WebM clips; 10 MB each). Screenshots go up as private post images through the usual upload adapter; other files go to the private `feedback-files` bucket through the media service's `/file` route, which checks the bytes. The page, device and site version are added as before; the report lands in `bug_reports` (new columns `category`, `severity`, `triage`, `duplicate_of`, `triaged_by`, `triaged_at`) and the team is emailed as before. Off: the simple form, unchanged.
- **Suggest a feature.** `/ideas` (menu item "Suggest a Feature", and a button on Help): post an idea (area, title, what and why, attachments), see everyone's ideas, filter by status, and upvote other members' ideas (never your own). Statuses: New, Under review, Planned, Building, Done, Not planned. Spam is hidden from members. Tables `feature_suggestions`, `feature_votes`.
- **Feedback triage.** `/feedback` (Staff menu, moderators and the Super Admin, while either switch is on): mark a bug Confirmed, Duplicate (of the report it repeats), Not a bug or Spam and move it through New, Looking, Fixed, Closed; set an idea's status, or mark it a duplicate or spam. Every change is written to the audit log (`bug_triage_*`, `bug_status`, `idea_status`, `idea_triage_*`). Moderation reports stay on the Moderation page.
- **Notifications.** Kind `feedback_update`: `bug_fixed` when a report is marked Fixed (while `bug_report_v2` is on), `idea_planned` and `idea_done` when an idea reaches those statuses. The preview sends none.
- **Files.** `feedback_files` records each attachment (item kind, bucket, path, name, type, size). A file can be read by its uploader, and by the team once it is attached to a report or idea.
- **Worker:** `cloudflare/data/src/modules/feedback.js`; routes `POST/GET /feedback/bugs`, `POST /feedback/bugs/:id/triage`, `GET/POST /suggestions`, `POST /suggestions/:id/vote`, `POST /suggestions/:id/status`, `POST /suggestions/:id/triage`. **App:** `src/core/feedback/`, `src/features/feedback/`. **Tests:** `cloudflare/data/test/feedback-forms.test.mjs`, `cloudflare/media/test/dataMode.test.ts`, `src/core/modules/welcomeModules.test.ts`, `src/features/feedback/feedback.ui.test.tsx`.

## Beta Builder points (`beta_builder_scorecard`)

A module of its own in the **You** group. It starts **off**: in `MODULES_OFF_BY_DEFAULT`, catalog `defaultOn: false`, seeded off by migration `0056_beta_builder_scorecard.sql`. The owner asked to track who gives feedback, with a scorecard, so members "earn their reward" (Dec 2026); the rewards chosen were badges and recognition, free membership time, and perks and access.

- **Points only after review**, from a ledger (`builder_points`: whose, source item, reason, points, who caused it, when; reversed, never deleted). Rules (constants in `cloudflare/data/src/modules/builder.js`, mirrored in `src/core/builder/types.ts`, kept in step by `builderRules.test.ts`):
  - bug confirmed **10**; it blocks the member (severity "Blocks me") **+15**; the original report **+5** (duplicates earn 0); the team's "helpful steps or screenshot" tick at confirm **+3**
  - idea moved to Planned (or Building, Done) **10**; Done **+20**
  - **+1** per upvote from another member once the team has reviewed the idea (Under review or later), **10** at most per idea; never your own
  - rejected (not a bug, Not planned), spam and duplicates earn **0**; changing a review reverses that item's entries
  - at most **50** points a day (UTC) from feedback (bug reports and ideas); participation and Super Admin adjustments don't count toward it
- **Participation counts too** (owner, Dec 2026: taking part is "required, rewarded and expected"; `PARTICIPATION`), each with its own cap per day of activity (UTC, `earned_on`): a post of your own **2** (3 a day); a comment on another member's post, "helping others", **1** (5 a day); your comment chosen as the best answer to another member's question **5** (2 a day); an RSVP of Going **1** (2 a day); an event check-in **5** (2 a day). These are read back from `posts`, `comments`, `event_rsvps` and `event_checkins` (`syncParticipation`), so the posting and events code is unchanged: when the member opens their scorecard, and daily for everyone active in the last two days (job `builder-participation` on `0 9 * * *`, up to 500 members a run). Only the last **30** days are read. Something hidden, trashed, cancelled or changed from Going is reversed on the next sync; an entry the Super Admin reversed by hand is never given again. Participation sends no `builder_points` notification (it would be daily); reaching a level still does.
- **Levels:** Beta Tester **25**, Beta Builder **100**, Founding Builder **250** (`LEVELS`). Each gives a badge in the existing badges system (`member_badges`; shown while the switch is on), perks/access flags (early access; the Builders' circle; a seat on the roadmap call), and **N months of paid membership** as a **pending** reward: 1, 3 and 8 months (placeholders until the owner confirms). The member **chooses their reward path** on their scorecard (`REWARD_PATHS`): **Emerging, Talent, Creator, or Talent + Creator**; Studio is not a reward path. They can change it any time: pending rewards follow the new path, decided ones keep theirs, and a reward can't be approved until a path is chosen. Paid access is earned, never given at the start, and one member can earn at most **12 months** in all (`MAX_FREE_MONTHS`; declined rewards don't count toward it). Path ids are the owner's names, not tier ids; how each maps to a billing tier is the owner's call when the time is applied by hand. Levels and badges are kept once reached.
- **Free membership time never changes billing.** It waits in Admin, Beta Builders; the Super Admin approves or declines it (audited, `builder_reward_approve` / `builder_reward_decline`) and applies approved time by hand. Nothing here touches Stripe or `subscriptions`.
- **Member:** Settings, "Beta Builder points" (`#builder`): points, level, progress, reports sent, confirmed, fixed, ideas planned and built, taking part (posts, helping others, best answers, RSVPs, check-ins), months of free membership earned out of 12, the reward path chooser, rewards, how points are earned, recent points, and "Show me on Top Builders" (on by default). Notifications `builder_points`, `builder_level`, `builder_reward`.
- **Top Builders:** the ten members with the most points (names, points, levels only) on the ideas page; members who turn the setting off are left out.
- **Super Admin:** Admin, Beta Builders: leaderboard, adjust points (a reason is required; `builder_adjust`), reverse one entry with a reason (`POST /admin/builder/entries/:id/reverse`; `builder_reverse`), pending free time.
- **Worker:** `cloudflare/data/src/modules/builder.js` (hooks called from `feedback.js` on triage, status and votes); routes `GET /builder/me`, `PUT /builder/me/prefs`, `GET /builder/top`, `GET /admin/builder`, `POST /admin/builder/adjust`, `POST /admin/builder/entries/:id/reverse`, `GET /admin/builder/:profileId/entries`, `POST /admin/builder/rewards/:id`. Tables `builder_points`, `builder_rewards`, `builder_prefs`. **App:** `src/core/builder/`, `src/features/builder/`. **Tests:** `cloudflare/data/test/beta-builder.test.mjs`, `src/core/builder/builderRules.test.ts`, `src/core/modules/welcomeModules.test.ts`, `src/features/builder/builder.ui.test.tsx`.


## Beta points, 2027 rules (`beta_points`)

A feature of **Beta Builder points** (`beta_builder_scorecard`), in the **You** group: it needs that switch on. It starts **off**: in `MODULES_OFF_BY_DEFAULT`, catalog `defaultOn: false`, seeded off by migration `0059_beta_points.sql`. The owner approved these rules in Dec 2026; the full plan is in `docs/beta/BETA-PROGRAM.md`.

- **Testing earns Beta points; community activity never does.** On, the ledger keeps the 2027 rules (`cloudflare/data/src/modules/betaRules.js`):
  - a confirmed bug by the level the team sets when confirming (`level`: minor **5**, major **10**, critical or security **20**). Without one, the member's answer decides: Minor is minor, Annoying and Blocks me are major; critical is the team's call only
  - **+3** for clear steps, a screenshot or a video (the team's "helpful" tick); a duplicate earns its reporter **1**
  - an idea the team accepts (Planned, Building, Done) **5**, and **+5** when it ships (Done); upvotes earn no Beta points
  - not a bug, spam, Not planned: nothing; changing a review takes back what no longer fits
  - defined for the next steps (To test and the changelog): a To test item **2** per device, **+2** if nobody had tested it, **+10** for every item in a phase on one device, a checked fix **2**; To test points stop at **20** a day
- **Multipliers raise points, never months.** Only the highest applies: **×2** on the current phase's device, **×2** during a bug bash, **×2** in the release candidate, **×1.5** for testing in every full week of the phase so far. They apply to testing only (bugs, the helpful tick, To test, checked fixes), never to duplicates, ideas, finishing a phase or adjustments. A bug uses when it was filed and the device it was on: the team's choice when confirming (`device`), or read from what the member typed.
- **Every entry explains itself:** `base_points`, `boost`, `boost_factor`, `device` and `phase_id` sit beside the points.
- **Community points:** posts, helping, best answers, events and upvotes are still recorded, but are kept out of Beta points everywhere (scorecard, Top Builders, the Super Admin board). The scorecard shows them apart as `community_points`.
- **Rewards come from the rewards engine** (`beta_rewards`, below). While this is on, the earlier levels and free months are not given.
- **Phases** (`beta_phases`): Desktop, Mobile, Tablet and Release candidate with the owner's target dates (Jan 1 to Apr 18, 2027). **Bug bashes** (`beta_bug_bashes`): up to four days each.
- **Super Admin** (data service, the Admin page comes with the Super Admin tools): `GET /admin/beta`; `PUT /admin/beta/phases/:id` moves a phase, in order and never overlapping (`beta_phase_move`); `POST /admin/beta/bug-bashes` and `POST /admin/beta/bug-bashes/:id/cancel` (`beta_bug_bash_add`, `beta_bug_bash_cancel`). All audited.
- **Tests:** `cloudflare/data/test/beta-points.test.mjs`; switch registration in `src/core/modules/welcomeModules.test.ts`.

## Collective+ rewards for testing (`beta_rewards`)

The rewards engine (step 2 of `docs/beta/BETA-PROGRAM.md`). A feature of **Beta Builder points** (`beta_builder_scorecard`), in the **You** group, and it also needs **Beta points, 2027 rules** (`beta_points`) on: the handler checks both. It starts **off**: in `MODULES_OFF_BY_DEFAULT`, catalog `defaultOn: false` (code `F-BETA-REWARDS`), seeded off by migration `0090_beta_rewards.sql`. A missing row reads as off, and while it is off nothing reads the new tables.

- **Steps** (`beta_reward_steps`): Beta points reach steps at 25, 60, 100, 150, 200, 260, 320, 390, 460, 540, 620 and 700 points. Founding Members have all 12 steps, Beta Testers the first 6. After the last step, a bonus step every 100 points, up to 4 (Founding 800 to 1100, Beta 360 to 660), and one more month for testing in all four phases (from `builder_points.phase_id`). Each step is one free month of the Collective+ option the member chose (`builder_prefs.reward_path`), recorded as a pending `builder_rewards` row (`step_N`, `bonus_K`, `every_phase`; `track` founding or beta). A step is given once; a reversed step is not given again.
- **Caps:** 18 months in all for Founding Members, 12 for Beta Testers. Free months from the earlier 2026 levels count toward the cap. The Founding track follows the join-date rule (`foundingMember.js`, before 2027-01-01T05:00Z, or granted by hand) whether or not the Founding Member badge is shown.
- **Approval starts it at once** (owner, Dec 2026: "Start on approval"). `POST /admin/builder/rewards/:id` with `approve`, in the same batch: Talent or Creator becomes a `collective_plus_extras` row (`source = 'reward'`, with an end date); Emerging goes on the member's one `tier_grants` row. **It never shortens a longer grant:** it starts where the member's current grant of that kind ends, and a grant with no end already covers it (recorded as `covered`, nothing written). A timed grant at a higher level (for example a Founding grant) keeps its level and is extended. Talent and Creator writes both extras. What was written is kept in `beta_reward_grants`, one live row per reward and level (a second approval at the same moment writes nothing). The audit entry lists what started. A step reached before the member chose an option takes the option they have chosen since.
- **Decline** writes nothing, and the month no longer counts toward the cap.
- **Reverse** (`POST /admin/builder/rewards/:id/reverse { reason }`, Super Admin, reason required, approved rewards only): the extra is revoked and later reward months of that kind move up (never into the past); an Emerging month comes off the grant's end, or the grant goes back to how it was if this reward made it. Status `reversed`; audited (`builder_reward_reverse`); the member is told.
- **Member** (`GET /builder/me` → `steps`): track, cap, step, next step, points to it, months earned, every step and whether it is reached. Shown in Settings, Beta Builder points (`src/features/builder/StepsView.tsx`). Notices: `builder_reward` with `step`, `started` or `reversed`.
- **Super Admin** (Admin, Beta Builders): `GET /admin/builder` adds `rewards_on` and `approved` (what each month started), with Reverse.
- Collective+ extras only change what a member can use while `collective_plus` is on; they are written either way. Billing and Stripe are never touched.
- **Not built yet:** the Tester of the Phase month (it needs a way for the team to name one).
- **Worker:** `cloudflare/data/src/modules/betaRewards.js` (wired from `builder.js`). **App:** `src/core/builder/`, `src/features/builder/`. **Tests:** `cloudflare/data/test/beta-rewards.test.mjs`, `src/features/builder/builder.ui.test.tsx`, `src/core/modules/welcomeModules.test.ts`.
## Guided tour (`guided_tour`) and link descriptions (`link_hints`)

Two modules in the **You** group, both **off** to start: in `MODULES_OFF_BY_DEFAULT`, catalog `defaultOn: false`, seeded off by migration `0057_guided_tour.sql`, which also adds `member_tour` (each member's place in the tour, `finished_at`, `skipped_at`, and the two Settings choices). The owner asked for an on-screen visual guide through the community section by section, a short description of each link on hover, and member toggles for both (Dec 2026).

- **Tour** (`src/features/tour/TourHost.tsx`, stops in `src/core/tour/types.ts`, words in `locales/*/tour.json`): Welcome, the feed, finding people, Spaces and events, messages, Report a bug / Suggest a feature (while either is on), Beta Builder points (while `beta_builder_scorecard` is on), and Help and Settings: 6 to 8 stops. Each stop highlights its menu item (found by `data-tour`, the first one on screen; on a phone with the menu closed the stop shows in the middle), with Next, Back, Skip the tour, "Stop n of N" and progress dots. It is a modal dialog: focus moves to each stop's heading and stays inside the tour, Escape skips, and transitions respect reduced motion. It mounts inside the welcome gate, so it starts by itself only after the Kindness Code and profile steps, once, for a member who hasn't finished or skipped it or turned it off; it resumes at the saved stop. Help has "Replay the tour". Admin, Welcome flow now counts members who finished it.
- **Link descriptions** (`src/features/tour/NavHint.tsx`): every main menu link (Studio, calm and classic menus, phone tabs) gets a short description from `tour.json` `hints.<id>`: shown while pointed at or focused on computers (Escape hides it), by press-and-hold on touch screens, and read by screen readers as the link's description (`aria-describedby`).
- **Settings:** "Show the guided tour" and "Show link descriptions" (on by default while their switch is on).
- **Worker:** `cloudflare/data/src/modules/tour.js`; routes `GET /tour/me`, `PUT /tour/me`. **App:** `src/core/tour/`, `src/features/tour/`. **Tests:** `cloudflare/data/test/guided-tour.test.mjs`, `src/core/modules/welcomeModules.test.ts`, `src/features/tour/tour.ui.test.tsx`. No new dependencies.

## Account hibernation (`account_hibernation`)

A module in the **Staff & site** group. It starts **off**: in `MODULES_OFF_BY_DEFAULT`, catalog `defaultOn: false`, seeded off by migration `0058_account_hibernation.sql`. The owner asked that inactive accounts be "hibernated, made invisible to the community" (Dec 2026).

- **Rule:** no activity for **60 days** (`INACTIVE_DAYS` in `cloudflare/data/src/modules/hibernation.js`, mirrored in `src/core/hibernation/types.ts`; owner to confirm). The member is warned **7 days** before (`WARN_DAYS_BEFORE`) by a notification (`hibernation_warning`) and an email (template `hibernation_warning`, in the member's language), and **nobody is hibernated without that warning first**.
- **Activity** is the last day the member used the app signed in: `src/actor.js` writes `sessions.seen_on` and `member_activity.last_active_at` at most once a day per session. This is recorded whether the switch is on or off, so turning it on later doesn't find everyone "inactive". A member with no row yet counts from their newest session or join date.
- **Hibernated** members are hidden, for everyone but staff and themselves, from: the directory (`POST /members/find`), people search (`/search`), profile pages (`/profiles/:id` answers 404, `/profile-page/:handle` answers null), Top Builders, and the faces on an event's "who's going" (the counts still include them). Nothing is deleted. Their posts and comments still show their name.
- **Waking:** any signed-in request (so signing in again) wakes the account at once (audited as `hibernation_woke`).
- **Never hibernated:** moderators, the Super Admin, AI and demo accounts, and members the Super Admin exempts.
- **The daily job** `account-hibernation` on `0 9 * * *` warns, then hibernates (up to 500 of each a run). Nothing while the switch is off; it answers counts only.
- **Super Admin:** Admin, Hibernation (shown while the switch is on): counts of hibernated, warned and exempt members, each list with Wake (`hibernation_wake`) and Exempt / Stop exempting with a required reason (`hibernation_exempt`, `hibernation_unexempt`). All audited.
- **Worker:** `cloudflare/data/src/modules/hibernation.js`; routes `GET /admin/hibernation`, `POST /admin/hibernation/:id/wake`, `POST /admin/hibernation/:id/exempt`. Table `member_activity`; column `sessions.seen_on`. **App:** `src/core/hibernation/`, `src/features/hibernation/`. **Tests:** `cloudflare/data/test/account-hibernation.test.mjs`, `src/core/hibernation/hibernationRules.test.ts`, `src/core/modules/welcomeModules.test.ts`, `src/features/hibernation/hibernation.ui.test.tsx`.

## Member actions (`member_actions`)

A module in the **Staff & site** group (MEM-001, owner decisions 2026-12-19). It starts **off**: in `MODULES_OFF_BY_DEFAULT`, catalog `defaultOn: false`, seeded off by migration `0069_member_actions.sql` (site range 0001–0099: member_actions extends the existing site, like 0080 for auditions). A missing row reads as off, and it is in `moduleGate.js` `SEEDED_OFF`, so before the migration every route answers 404 `module_off`. While off nothing changes, visibility included.

- **Super Admin, Admin › Members:** a ⋯ menu on each card (not your own): Hibernate or Wake, Suspend… or Lift suspension, Delete member…. Each asks first; Delete has a second step where the member's name (any case) or `DELETE` must be typed.
- **Hidden members** use the one shared rule, `profiles.trashed_at`, that every listing already reads. `member_status.hid_profile` records that member_actions set it, so Wake and Lift clear only what it set. Sessions end at once.
- **Levels:** L1 reminder (not a sanction), L2 formal warning (logged, stays visible), L3 timed suspension (7 days, 30 on a repeat, lifts by itself: sign-in check and the `member-actions` job on `*/10 * * * *`), L4 immediate hold pending review (threats, sexual misconduct, unsafe-work pressure, hate speech, under review), L5 removal (Delete). Every sanction needs a reason (`kindness_code`, `under_review`, `threats`, `sexual_misconduct`, `unsafe_work_pressure`, `hate_speech`, `other` with a note).
- **Sign-in:** a suspended member gets 403 `account_suspended` with the reason and end date (redirect sign-ins: `#ifc_error=account_suspended&ifc_reason=…&ifc_until=…`); the app shows the notice at `/account-suspended`. A member member_actions hibernated wakes on sign-in.
- **AI Moderator:** `POST /moderation/ai/actions` with header `X-AI-Moderator-Key` (secret `AI_MODERATOR_KEY`; 404 while unset). It applies L1, L2 and a 7-day L4 by itself; anything else, and any sanction on staff, is a proposal a Super Admin confirms or rejects. Logged with actor "AI Moderator".
- **Super Admin targets:** never yourself; a Super Admin can't be hibernated or deleted (change their role first); suspending one waits for a second Super Admin (`POST /admin/sanctions/:id/confirm`).
- **Staff notices:** every sanction, proposal, pending confirm and appeal notifies everyone on staff in the app, once each: every moderator, admin and Super Admin (owner, 2026-12-19; the data service has no separate admin platform role yet, so `admin` matches nobody until one exists) (`member_sanctioned`, `sanction_proposed`, `sanction_needs_confirm`, `sanction_appeal`).
- **Appeals:** within 14 days: `POST /me/sanctions/:id/appeal` (signed in), `POST /sanctions/:id/appeal-by-link` (the emailed link, for suspended members), `POST /admin/sanctions/:id/appeal` (staff, on a member's behalf). `POST /admin/appeals/:id/decide` by a moderator or Super Admin who did not apply it; overturning lifts at once.
- **Delete** reuses `operations.js` `eraseStatements` and also removes DMs sent, comment and message reactions, poll votes, follows, connections, Rough Cuts entries, badges, owned projects, queued emails, the sign-up card (by profile or email) and its photo (FRONT_PHOTOS), and R2 uploads under `pictures/profile/<id>/`, `post-images/<id>/`, `portfolio/<id>/`, `project-files/<id>/`, `feedback-files/<id>/`, `pictures/project/<owned project>/` and each `originals/` copy. Credits on other people's projects keep the **name only** (`project_former_credits`; `films.film_people` `member_id` set to null). Kept: the "Deleted member" tombstone row, `account_deletions`, the 90-day handle hold, audit lines (ids, actions and counts; on the lines linked to the member by id, as actor, subject or a JSON value, her email, @handle and full name are replaced by "Deleted member" in the summary and in JSON string values, never in keys or on other people's lines; a name under four characters or a single common word is not looked for), credit names, backups until rotation.
- **Every member-linked table** (review of PR #116): `src/memberLinks.js` lists every column that holds a profile id (all foreign keys to `profiles`, plus the by-columns without one) as delete, null or keep, and `eraseStatements` clears them all; `test/member-erase.test.mjs` fails when a migration adds one without a decision. The Super Admin Delete, the trash purge and the self-service delete share this erase. Kept: `audit_log` lines (ids, actions and counts; the deleted member's name, handle and email are scrubbed from their text, replaced by "Deleted member", in the same batch), `account_deletions`, the 90-day handle hold, `policy_acceptances` (append-only legal record) and the credits on other people's projects as the name only. A deleted profile keeps `trashed_at` set, so it is hidden wherever a trashed one is.
- **Emails:** `member_hibernated`, `member_suspended` (the owner's text; L3 with end date, L4 under review), `member_deleted`. Each waits for approval in `member_action_emails` (seeded 0); `POST /admin/member-action-emails/:template/test` sends a sample only to the Super Admin who asks.
- **Pages:** public `/community-standards` (linked from the Kindness Code page and the suspension email); staff guide in Admin › Moderation; `/appeal` for the emailed link.
- **Activity record:** `audit_log` with `area = 'member_activity'`, `target_kind = 'member'`, `target_id` the member, and `action` one of `member_reminder`, `member_warning`, `member_suspended`, `member_hold`, `member_suspension_pending_confirm`, `member_sanction_proposed`, `member_proposal_confirmed`, `member_proposal_rejected`, `member_suspension_lifted`, `member_suspension_expired`, `member_hibernated`, `member_woken`, `member_removed`, `member_appeal_filed`, `member_appeal_upheld`, `member_appeal_overturned` (plus `member_email_approval`, `member_email_test` on the email template).
- **Worker:** `cloudflare/data/src/modules/memberActions.js` (and changes in `auth/accounts.js`, `auth.js`, `signinMore.js`, `stats.js`, `projects.js`, `senders.js`, `operations.js`, `index.js`, `moduleGate.js`). **App:** `src/core/memberActions/`, `src/features/admin/members/`, `src/features/account/SuspensionNotice.tsx`, `AppealPage.tsx`, `src/features/conduct/CommunityStandardsPage.tsx`. **Tests:** `cloudflare/data/test/member-actions.test.mjs`, `test/pre-migration-switches.test.mjs`, `src/features/admin/members/memberActions.ui.test.tsx`, `src/core/modules/welcomeModules.test.ts`, `e2e/member-actions.spec.ts`.

## Member activity page (`member_activity_page`)

A module in the **Staff & site** group (ACT-001). It starts **off**: in `MODULES_OFF_BY_DEFAULT`, catalog `defaultOn: false`, seeded off by migration `0068_member_activity_page.sql` (site range 0001–0099: member_activity_page extends the existing site, like 0069 for member_actions). A missing row reads as off, and it is in `moduleGate.js` `SEEDED_OFF`, so before the migration the route answers 404 `module_off`, never 500. The switch shows in Admin › Modules and in the Super Admin site's Modules (both read the catalog).

- **Where:** the **Activity** link on a member's card in Admin › Members (Super Admin), and next to a reported member in the Moderation queue (moderators), opens `/admin/members/:id/activity`. Data: `GET /admin/members/:id/activity?filter=&cursor=&limit=` (`cloudflare/data/src/modules/memberActivityPage.js`).
- **What it shows:** what is already on record, newest first, nothing newly tracked: audit-log lines whose subject is the member (MEM-001's `member_activity` lines included), sign-ins still on record, joining and handle changes, hibernation notices, posts and comments, projects started and joined, invites, sign-up cards, referrals, the Kindness Code, policies, the tour, and reports (filed, about them with the reporter never named, resolved). Each entry: time in the viewer's time zone, who did it (AI Moderator, a staff member by name, or Member), a plain description and the reason where there is one.
- **Filters:** All, Moderation, Account, Profile, Posts & comments, Projects, Invites & onboarding, Staff actions. A button shows only when it has entries; the choice is kept in the address (`?filter=`). Pages of 25 with Load more.
- **Who:** the Super Admin sees everything. Moderators see the Moderation filter only (they decide appeals under MEM-001, so they need that history, and nothing else), and never for a moderator's or the Super Admin's account (owner decision on PR #117: 403, and no Activity link next to staff accounts in the Moderation queue). Nobody sees their own page; View as sees nothing.
- **Privacy (R-003):** no ballot choices (only audit lines whose subject is the member are read, and ballots are not), no direct-message text, no blocks, no audit before/after values. Every page request ("Load more" included) is audited with an `access` line (`member_activity_view`, ids and the filter only), at most one line per viewer, per member, per filter, per 10 minutes; those lines are not shown on the page. The "Load more" cursor is signed (HMAC-SHA-256 with `AUTH_SECRET`) for that viewer, member and filter; an unsigned, edited or borrowed cursor is refused with 400.

## Collective+ levels (`collective_plus`)

A module in the **You** group, with no parent. It starts **off**: in `MODULES_OFF_BY_DEFAULT`, catalog `defaultOn: false`, seeded off by migration `0060_collective_plus.sql`. Plan: `docs/collective-plus/modules/01-collective-plus-levels/` on the docs branch. The owner chose separate options on Dec 18, 2026.

- **Membership stays free.** Collective+ options sit on top of it: **Emerging** (stored `storyteller`), **Talent**, **Creator** (stored `filmmaker`) and **Talent & Creator**. Studio is unchanged. No stored level is renamed.
- **Off:** every level check is the ladder it always was, where each level includes the ones below it.
- **On:** Talent and Creator are **separate**, and neither includes the other. Emerging is the base for both. Studio includes everything. One shared check (`cloudflare/data/src/modules/collectivePlus.js`: `tierMeets`, `ruleAllows`) decides for Actors & Crew, casting, jobs, projects, events, Spaces, chat and films.
- **Talent & Creator** is one account and one profile: the member's main level plus an **extra** of the other option (`collective_plus_extras`), for a set time or with no end. An extra that has ended, has not started yet or was taken away gives nothing.
- **Names:** while the switch is on, the app shows Collective+ Emerging, Collective+ Talent and Collective+ Creator (`core.json` `Tiers.<id>.plusName`).
- **View as:** a Super Admin can view the site as `talent_creator` only while the switch is on.
- **Member route:** `GET /collective-plus/me` gives the option, the main level and its end, and the extras. It answers 404 `module_off` while the switch is off.
- **Super Admin routes:** `GET /admin/collective-plus/extras`, `POST /admin/collective-plus/extras` (Talent or Creator only; source `staff`, `reward` or `plan`) and `POST /admin/collective-plus/extras/:id/revoke`. Each change is audited (`collective_plus_extra_add`, `collective_plus_extra_revoke`). These routes stay open while the switch is off, so extras can be set up before launch. The Admin screen for them comes next.
- **Before switching it on:** members whose only level is Filmmaker lose the Talent-only actions (an Actors & Crew listing, applying to casting calls) unless they are given a Talent extra.
- **Tests:** `cloudflare/data/test/collective-plus.test.mjs`, `src/core/membership/collectivePlusNames.test.ts`, and the switch registration in `src/core/modules/welcomeModules.test.ts`.

## Invite-only joining (`invite_only_join`)

This switch is a feature of **Onboarding**, in the **Outreach** group, and it needs Onboarding on. It starts **off**: it is in `MODULES_OFF_BY_DEFAULT`, the catalog has `defaultOn: false`, and migration `0061_invite_only_join.sql` seeds it off. The owner's rule (Dec 18, 2026) is that new members are approved first, through one front door.

- **The website's sign-up card is the only way in.** The Super Admin approves a request by pressing **Invite** in Admin › Members › Onboarding.
- **Only invited people can make an account.** When someone joins on the Join page (email code, Google, Facebook or Apple), the account is made only if their email has a live invite: a card with status `invited` that hasn't expired. This holds even while Open join is off. Anyone else is refused with `invite_only` and asked to request an invite at theindiefilmcollective.org.
- **Who isn't affected:** existing members sign in as before, and accounts the Super Admin makes in Admin are unaffected.
- **Alerts:** each new request reaches every Super Admin's notifications as `member_request`, with the person's name, linking to Admin › Members. When more than 10 arrive at once (the website copy job), they get one line with the count instead (`member_requests`). A second card from the same email is treated as an update and sends no alert.
- **When it's off:** Open join decides, as before. That's also the case when Onboarding is off.
- **Tests:** `cloudflare/data/test/invite-only-join.test.mjs`, plus the switch registration in `src/core/modules/welcomeModules.test.ts`.

## Front door v2 (`front_door_v2`)

This switch is a feature of **Onboarding**, in the **Outreach** group, and it needs Onboarding on. It starts **off**: it is in `MODULES_OFF_BY_DEFAULT`, the catalog has `defaultOn: false`, and migration `0062_front_door_v2.sql` seeds it off (the same migration adds the nullable columns `photo_key`, `bio` and `pronouns` to `onboarding_signups`). The owner's plan (Dec 18, 2026, "One front door", part 2) is that the website card fills the new member's profile.

- **The copy from the website.** The 10-minute copy (`frontSiteSync.js`) also reads the website card's `photo_key`, `bio` and `pronouns`, each only once that column exists on the website side, and stores them on the community card whatever the switch, once migration 0062 has added the columns here (PHOTO-001, Dec 19, 2026: photos taken while the switch is off must not be lost). Only showing them and using them on the claim wait for the switch: turn it on and every earlier photo appears. The invite's answer to the browser never carries them. A photo key must look like `signup/<uuid>.jpg`, the bio can be up to 160 characters and pronouns up to 40; anything else is dropped (stored as null).
- **What the Super Admin sees.** Admin › Members › Onboarding shows the card's photo in the community's avatar shape (a rounded square, the design-system `Avatar`), the pronouns next to the name, and the bio as a quote. The photo is private. It's fetched with the Super Admin's sign-in from `GET /admin/onboarding/:id/photo` (Super Admin only, `Cache-Control: private, no-store`, 404 when there's no photo). The photo's storage key never leaves the data service; the list only says `has_photo`.
- **When the invited person joins.** The claim (`POST /onboarding/claim`) does the following only for the call that claimed the card. The photo is copied into the community's media bucket as the member's avatar, at the path their own upload would use (`pictures/profile/<id>/avatar/800/<file>.jpg`, with the original under `originals/`), and only if they have no picture yet. The bio and pronouns fill only empty ones; pronouns longer than the profile's 30-character limit aren't carried. The first-run setup steps that are now answered are marked done (`photo` when a photo was copied, `basics` when the name and place are set, `roles` when they have a role, `bio` when they have a bio), so setup doesn't ask again.
- **Removing a card** also deletes its photo, whatever the switch.
- **The photo moves, it isn't kept twice.** Once the claim has copied the photo into the member's avatar, the sign-up original is deleted and the card's `photo_key` cleared. If the member already has a picture, the original is deleted without copying. If the copy fails (missing object, not a JPEG, too big, a storage error), nothing is deleted: the original waits for the backstop below.
- **The daily backstop.** While the switch is on, a daily job (`signup-photos`, on the existing `0 9 * * *` cron) lists only `signup/` in the media bucket and deletes (a) photos no community card points to and no website card names for someone who isn't yet a member of more than 30 days, once they are more than 2 days old, and (b) photos of cards joined more than 30 days ago. At most 200 a run (the rest wait for the next day); claimed cards' keys are cleared in batches; only counts are logged. Off, it does nothing (R-001). Photos saved while the switch is off are stored and carried onto their cards, so they show once it's on; the job doesn't run while it's off. The check against the website's cards stays as a safety net for cards the copy hasn't brought over yet.
- **What the website stored (agreement, policies read, place, roles).** While it's on, the Super Admin's list (`GET /admin/onboarding`, `websiteCard.js`) also reads, live and read only from `FRONT_DB`, what the website holds for the cards on screen: the agreement (`consent` `launch-v1` or `launch-v2`, with `consent_at`, the website's server time), the policy events in its `signup_events` (`policy_opened`, `policy_listen_started`, `policy_listened`, `policy_reached_end`, `policy_confirmed`, detail `<doc> v<version> at <iso>`), `country_name`, `region_code`, `place_label`, `role_2` and `role_3` (as role labels) and the pronouns (used when the community's copy has none). It's read live, not copied, because the 10-minute copy takes each card once while a new card can be saved again on the website (a newer agreement, more policies read). The card shows "Agreed to Terms, Privacy and The Collective Kindness Code · date and time" for `launch-v2`, "Agreed to get an invite at launch" for the older `launch-v1` (which covered only the launch invite), and "No agreement recorded" when none is stored. When `FRONT_DB` isn't bound or can't be read, `website` is `null` and the card says it couldn't check, never that nothing was agreed. The place shows the picked city's label when it agrees with the card's city and country, otherwise the city, the region by name (never a bare code like `05`) and the country's name. Only counts are logged. Emails are asked 90 at a time (D1 takes 100 values a statement).
- **The card's avatar.** Every card on the Super Admin's list has an avatar in the member shape (the design-system `Avatar`, a rounded square). In order: once the person has joined (`status` `joined` with a `profile_id`), the list carries their public profile card (`member`: id, handle, name, avatar; `null` when the account is gone) and the card shows their own community picture; else the website card's photo, fetched as above; else their initials. The storage key is never sent. The website photo is asked for only when its card scrolls into view, and kept as an object URL while the section is open (`cardPhotoCache.ts`), so re-renders don't ask again; leaving the section revokes them. The whole avatar is part of this switch (R-001): off, cards look as before.
- **Where the photos live.** In the community's main media bucket (`ifc-media-prod`, the `MEDIA` binding) under the private folder `signup/` (`signup/<uuid>.jpg`, JPEG, 512 × 512, up to 300 KB; owner decision 2026-12-19, replacing the separate bucket `ifc-front-signup-photos`). The public media Worker never serves `signup/` (it serves only `pictures/`, and signs links only for its private folders), and `cloudflare/media/test/worker.test.ts` guards that. The media backup (`mediaBackup.js`) leaves `signup/` out, so no sign-up photo outlives its card there. Staging, rehearsal and dev have no website photos: the photo route answers 404 and the card shows initials; everything else still works.
- **When it's off:** the Admin list, the photo route and the claim work as before; the copy still stores the three fields on the card (hidden).
- **Tests:** `cloudflare/data/test/front-door-v2.test.mjs`, `cloudflare/data/test/website-card.test.mjs`, `cloudflare/data/test/media-backup.test.mjs` (signup/ not backed up), `cloudflare/media/test/worker.test.ts` (signup/ never served), `src/features/admin/onboarding.ui.test.tsx`, plus the switch registration in `src/core/modules/welcomeModules.test.ts`.

## Email tracking (`email_tracking`)

This switch is a feature of **Onboarding**, in the **Outreach** group, and it needs Onboarding on. It starts **off**: it is in `MODULES_OFF_BY_DEFAULT`, the catalog has `defaultOn: false`, and migration `0063_email_tracking.sql` seeds it off and adds the table `email_events`. The owner asked for it on Dec 18, 2026 ("I want the email banners on the sign up cards too"), following the mock-up of the request card.

- **What the Super Admin sees.** Each card in Admin › Members › Onboarding gets an **Emails** row: one small envelope per email of the sign-up series, 0 Sign-up confirmation, 1 Welcome home, 2 Your front door, 3 Find your people, 4 How to earn your year, 5 Show us your work, 6 A note from Joseph, 7 Beta testing begins, a divider, then A You earned points, B You reached a new level, C We miss you. The border says what happened: blue delivered, gold opened, green clicked, red bounced, dashed grey still to come (1 to 7), dimmed not sent (0 and A to C with nothing reported). Each envelope is a disclosure button: a click, tap, Enter or Space opens its panel (a region named by its heading) and a second one closes it; a mouse resting on an envelope shows the same panel until it leaves the row; Escape or a click elsewhere closes it, and focus goes back to the envelope. The panel shows the email's name and when it is sent, the sent, delivered and opened times, the links clicked and when, and the note "Opens can be counted automatically by Apple Mail; clicks are the reliable signal."
- **Where the data comes from.** Brevo's transactional webhook posts to `POST /hooks/brevo` on the data Worker (`emailTracking.js`) with Brevo's bearer authentication: `Authorization: Bearer <token>`, compared in constant time with the Worker secret `BREVO_WEBHOOK_TOKEN` (never in the repo, never in the address, so request logs and Brevo's screens don't show it). The switch off, no secret set, and a missing or wrong token all get the same 404 as a switched-off module, so a caller can't tell which. Bodies over 256 KB are refused (413) by `Content-Length` before reading and while streaming without one. Each event is matched to a series email by its Brevo tag: `front-site-confirmation` (the website's own confirmation, email 0) or `series-<id>` (the invite, email 1, carries `series-1` while the switch is on; emails 2 to 7 and A to C get theirs when their sends are built). Events without a series tag are answered 200 and dropped. Each event is kept once (its id hashes the address, series, message, event, time and link), so Brevo's retries add nothing. Only counts are logged.
- **What is kept, and for how long.** Clicked links are kept as origin and path only; a query string or fragment (where invite and unsubscribe tokens live) never is. An address's rows are deleted when its card is removed (`/admin/onboarding/remove`) and when the member deletes their account (their profile's address and their card's). While the switch is on, a daily job (`email-retention`, the `0 9 * * *` cron) deletes rows older than 12 months; off, it does nothing (R-001). Removing a card or deleting an account deletes the rows whatever the switch, once migration 0063 has made the table.
- **Who can read it.** Only the Super Admin's list (`GET /admin/onboarding`) carries `emails`, and only while the switch is on.
- **When it's off:** no row, no tag on the invite, and the webhook answers 404.
- **Setting it up (owner):** `wrangler secret put BREVO_WEBHOOK_TOKEN` with a long random value; apply migration 0063; create the webhook with Brevo's API (`POST https://api.brevo.com/v3/webhooks`, with the account's API key) and the body `{"type": "transactional", "url": "https://<data worker>/hooks/brevo", "description": "IFC sign-up email tracking", "events": ["request", "delivered", "opened", "uniqueOpened", "click", "hardBounce", "softBounce", "blocked", "invalid", "error", "spam", "unsubscribed"], "auth": {"type": "bearer", "token": "<the same value>"}}` (or the dashboard's Transactional › Settings › Webhooks form, choosing bearer token authentication where it offers it); the address carries no secret. Then turn the switch on. The privacy policy should say that sign-up emails count opens and clicks.
- **Tests:** `cloudflare/data/test/email-tracking.test.mjs`, `src/features/admin/onboarding.ui.test.tsx`, plus the switch registration in `src/core/modules/welcomeModules.test.ts`.

## Teen membership (`teen_membership`)

A module in the **Sign-in & safety** group, with no parent. It starts **off**: in `MODULES_OFF_BY_DEFAULT`, catalog `defaultOn: false`, seeded off by migration `0070_teen_membership.sql`, and in the data service's `SEEDED_OFF` list so a missing row closes its routes for everyone. Plan: `docs/teen-membership/` (TEEN-001, module 01). **The beta stays 18+.** A youth-safety lawyer must review before launch (`docs/teen-membership/LEGAL-REVIEW.md`).

- **What it holds:** each account's age band in `member_age` (no row means an ordinary adult; birth dates are never returned), and the one shared teen rule, `teenRule` in `cloudflare/data/src/rules/teen.js`, with an app twin in `src/core/teen/teenRules.ts` checked by a parity test. Unknown bands are treated as teens (fail closed).
- **Interlock:** Admin › Modules refuses to turn `teen_membership` on until every teen safety switch is on, a lawyer has marked a place rule Reviewed and the safeguarding launch checklist is done (those come in later teen modules, so for now it cannot be turned on). While any teen account exists, it and its safety switches cannot be turned off. Every request to turn it on is checked, even when the switch row is missing (before migration 0070) or already on. In Admin › Modules a missing row for any switch in `SEEDED_OFF` reads as off, so turning one on from no row is a real change and writes its "Turned on" audit line.
- **Routes:** `GET /teen/me` (member; 404 while off) and `GET /admin/teen/overview` (Super Admin; counts and launch blockers only, open while off for setup).

## Teen place rules (`teen_jurisdiction_rules`)

A feature of **Teen membership**, in the **Sign-in & safety** group, and it needs Teen membership on. It starts **off**: in `MODULES_OFF_BY_DEFAULT`, catalog `defaultOn: false`, seeded off by migration `0071_teen_place_rules.sql`, and in the data service's `SEEDED_OFF` list so a missing row closes its routes for everyone. Plan: `docs/teen-membership/modules/04-jurisdiction-rules/` (TEEN-001, module 04). **The code decides no law.**

- **What it holds:** `teen_place_rules`, one row per country (`GB`) or country and US state (`US-NJ`): whether teens may join (allow, allow with steps, block), the minimum age, until what age a guardian must agree, the age of majority, the lawyer's extra steps, and the review status (needs legal review or reviewed, with who reviewed it, when, and a review-by date). The migration seeds a few placeholder rows, all blocked and needs legal review, with no legal conclusion in them.
- **Fail closed:** a place with no row, a row not marked reviewed, a blocked place or a missing age all mean teens can't join from there. The most specific row wins; a country row speaks for its states only when the lawyer ticks "covers regions". Editing a reviewed rule puts it back to needs legal review unless the same save marks it reviewed again. Teen age numbers live only in `cloudflare/data/src/rules/teenPlaces.js` (a test checks the rest of the Worker).
- **Routes:** `GET /admin/teen/places` and `PUT /admin/teen/places/:code` (Super Admin only; every save audited with before and after; open to the Super Admin while off so the rules can be set up before launch; a passed review-by date is flagged). `placeRuleFor()` is the read modules 02 and 03 use; it says no while this switch is off.
- **Launch interlock:** Teen membership's launch check now needs a reviewed rule that lets teens join (a reviewed block doesn't count).
- **Not yet built:** the Admin › Teen membership › Place rules screen (a follow-up pull request); until then the rules are set through the API.
- **Tests:** `cloudflare/data/test/teen-place-rules.test.mjs`, plus the switch registration in `src/core/modules/welcomeModules.test.ts`.

## Invitation Management Card (`admin_card_v2`)

This switch is a feature of **Onboarding**, in the **Outreach** group, and it needs Onboarding on. It starts **off**: it is in `MODULES_OFF_BY_DEFAULT`, the catalog has `defaultOn: false`, and migration `0064_admin_card_v2.sql` seeds it off and adds the nullable columns `onboarding_signups.archived_at` and `send_claimed_at`. A missing row reads as **off** (stricter than other switches). The owner approved the redesign on Dec 18, 2026, with ten decisions (side panel on a computer, all 8 emails counted, latest agreement only, Archive, Resend one email and Bulk invite, linkable cards, design status colours, browser tests).

- **What the Super Admin sees.** Admin › Members › Onboarding becomes a compact list with filter chips (All, New, Invited, Joined, Needs attention, Referred, Archived, each with a count), a search box, a Compact / Cards view, and checkboxes for bulk invite. A row shows the avatar, name (with a link icon when someone referred them), status, the onboarding count "x of 8" and the Invite button. Opening a row shows the full card in a side panel on a computer (1100 px and wider) and in place on a phone. The card has a status summary, a referral and source line, and tabs (Profile, Email activity, Agreements) with prefixed ids. Emails 2 to 7 have no sender yet and read "Not set up", never "Scheduled"; an invite sent before tracking, and the website's confirmation (email 0, dated by the sign-up) without tracking, read "Sent <date>, no tracking". A pending agreement is amber. Email details open only on a click, tap or Enter/Space, never on hover. Colours: grey not sent, amber attention, blue sent, green delivered, opened or clicked, red bounced; gold stays for buttons. Times are in the viewer's zone with its abbreviation.
- **Links.** `?card=<id>` opens that card directly, even when the list isn't showing it (another filter, archived, past the first 50): in the side panel on a computer, above the list otherwise. Only the Super Admin can open the page.
- **Actions (three-dot menu).** Invite / Invite again, Copy invite link, Resend one email, Archive / Unarchive, Remove request (with a confirmation), View full record. Bulk invite sends to up to 20 selected cards after a confirmation that shows the count. Real email goes out only on an explicit click. The row and the open card share one in-flight guard, so they can't both send; archived cards can't be invited or resent.
- **Routes (Super Admin only; 401 signed out, 403 not Super Admin, 404 `module_off` while off).** `POST /admin/onboarding/archive` `{signupId, archived}` (409 before migration 0064); `POST /admin/onboarding/resend` `{signupId, email}`, only for an email with a sender (today email 1) and only for an invited, unarchived card (409 `not_invited` / `archived`); `POST /admin/onboarding/bulk-invite` `{signupIds}`, at most 20 unique ids (400 `too_many`), skips joined and archived cards, reads the shared settings (Brevo's room, the email layout and signature, tracking) once, sends through the normal invite path one at a time (an invited card gets a fresh link, like Invite again) and stops on 429 or 503: 20 cards cost 108 D1 statements, 7 once and 5 per card (test). **Send slot (whatever the switch, once migration 0064 has run):** every Invite, Invite again, Resend and bulk send first claims the card's `send_claimed_at` with one conditional update (not joined, not archived, nothing sent in the last 10 minutes), so a double click or two Super Admins send one email; the second gets 429 `rate_limited`. A send that fails gives the slot back. Before the migration, invites send as before. Source: `cloudflare/data/src/modules/invitationCard.js`.
- **Referral and source.** While on, the list (`GET /admin/onboarding`) adds `referral` and `source` to each card. The referral code is resolved in one batched query against `referral_links` (live links, by short code or the sha256 of the long token) joined to non-deleted profiles: `{status: 'referred', profile: {id, handle, display_name, avatar}}`, `{status: 'unrecognised'}`, or `null` (came directly). The raw code never leaves the server. The card shows "Referred by <name>" (linked to the profile), "Referral code (not recognised)" or "Came directly". `signup_source` and `signup_campaign` are read only when those columns exist and are shown as "via Instagram · campaign: fall-festival"; nothing is shown when they are missing.
- **Always on, whatever the switch (owner's B1 and B4).** The list and invite answers never carry `archived_at` while the switch is off, nor `send_claimed_at`, and no longer carry `invite_token`, `invite_expires_at`, `invited_by`, `referral_code`, `profile_id` or `updated_at`. Every invite, invite again, copy link, remove, archive, unarchive, resend and bulk invite writes an `audit_log` line with ids and counts only, never an email address.
- **Reads.** D1 statements for one list load (60 cards, sign-in read excluded): switches off 3 (before 3); front_door_v2 and email_tracking on, this switch off 8 (before 8, on the stack-002 base); all on 9 (before 8), the extra one being the referral lookup, skipped when no card has a code. The switch itself is read inside the main query. Opening a card makes no request.
- **When it's off:** today's card exactly, no new requests, and the three routes answer 404.
- **Tests:** `cloudflare/data/test/invitation-card.test.mjs` (including a database without migration 0064), `cloudflare/data/test/senders.test.mjs`, `src/core/onboardingSignups/invitationRules.test.ts`, `src/features/admin/invitations/invitationCard.ui.test.tsx`, browser tests `e2e/invitation-card.spec.ts`, part of `pnpm test` where Chromium is installed (see `e2e/README.md`), plus the switch registration in `src/core/modules/welcomeModules.test.ts`.

## Auditions under Casting calls (`casting_open_window`, `casting_rules_sides`, `casting_fair_play`, `casting_self_tapes`, `casting_review_room`) and My auditions (`audition_tracker`)

Six switches, all features of **Casting calls**, in the **Work** group, each needing Casting calls on. All start **off**: they are in `MODULES_OFF_BY_DEFAULT`, the catalog has `defaultOn: false`, and migration `0080_casting_auditions.sql` seeds their rows off and adds the tables `casting_call_extras`, `application_tapes` and `audition_reviews`. The first five came from the ifc-auditions branch (Joey, Dec 13, 2026); AUD-001 (Dec 18, 2026) brought them up to date and added My auditions. The migration was numbered 0052 on its old branch; it is 0080 now because 0052 is taken.

- **Self-tapes are links, not uploads** (owner, Dec 18, 2026: "Links first, uploads later"). An actor applying to a self-tape call gives a link to a private video on YouTube (including unlisted and youtu.be), Vimeo, Google Drive or Dropbox. The link must be http(s), on that exact host, with a path, no username, password or port, no spaces, and at most 500 characters (`isTapeLink`, the same rules in `auditions.js` and `src/core/auditions/types.ts`). Anything else is refused with "Add a link to your self-tape on YouTube, Vimeo, Google Drive or Dropbox." Tapes are always shown as a plain link that opens in a new tab (`rel="noopener noreferrer nofollow"`), never played or embedded on the page. Real uploads are a later module (`self_tape_upload`).
- **My auditions** (`audition_tracker`): the actor's own page at `/casting/auditions`, with a link on Casting calls and Studio › Casting while the switch is on. It lists every casting call they applied to: the role, the tape link they sent, where it stands (sent, shortlisted, callback, booked, passed, withdrawn), and when it was sent, last updated and closes. A callback time shows only while the review room is on. It comes from `GET /auditions/me`, which answers an empty list when signed out or switched off and never returns the poster's stars or notes.
- **Before the migration runs:** the switches read off (no row means off), the routes make no queries against the new tables, and every audition route answers normally or with a kind refusal ("Auditions need their database update first (migration 0080)."), never a 500.
- **When they're off:** nothing shows, apply works as before, and `/auditions/me` answers an empty list.
- **Tests:** `cloudflare/data/test/casting-auditions.test.mjs`, `src/features/auditions/auditions.ui.test.tsx`, `src/features/auditions/myAuditions.ui.test.tsx`.

## Member colour themes (`member_themes`)

A feature under Profiles, in the **You** group (THEMES-001, owner Dec 2026: "I want to create a set of appearance choices with colors that complement each other for users to choose from", "Give me two more light options", "Can we make the clapperboard in the logo change color too depending on what the user chooses?", "We will use the slate logo for both light and dark options"). It starts **off**: in `MODULES_OFF_BY_DEFAULT`, catalog `defaultOn: false`, seeded off by migration `0085_member_themes.sql` and in `moduleGate.js` `SEEDED_OFF`, so a missing switch row reads off and the routes answer 404 before the migration.

- **Themes:** `src/core/themes/themes.ts`, one line per theme: dark Golden Hour (default, today's look, sets nothing), Noir, Technicolor, Blue Hour, Darkroom, Neon Night; light Script Paper, Daylight, Matinee, Location Scout. To drop one, delete its line and run `pnpm gen:modules` (regenerates `cloudflare/data/src/themeIds.generated.js`) and `python3 scripts/themes/recolor-logo.py` if a theme's colours change.
- **Switch on:** Settings › Appearance shows swatch cards (grouped Dark and Light, one radio group) instead of Dark / Light / Match my device. Choosing applies at once: the tokens are set inline on `<html>` (they win over the layout and accent rules), `data-theme` follows the theme's mode, `data-palette` names it. The accent picker is hidden while a theme other than Golden Hour is chosen; the member's accent pick is kept and returns with Golden Hour. Badges, passes, role colours, scores and LIVE labels keep their usual colours.
- **Saved:** in this browser (`ifc-member-themes-v1`, plus `ifc-theme-v1`, the copy index.html's first-paint script reads so the theme never flashes gold) and on the account: `account_settings.palette` (null = not chosen, so the old dark / light choice still applies; no CHECK, so dropping a theme stays one line). Routes `GET /me/theme` and `PUT /me/theme` (member; 404 `module_off` while off; View as refused).
- **Logo:** `scripts/themes/recolor-logo.py` writes `src/assets/brand/themes/ifc-logo-{hero,body,arm}-<theme>.webp`: gold (the clapper and COLLECTIVE) becomes the theme accent at the same lightness; on light themes the white "indie film" becomes the theme's text colour; the red dot, edges and alpha are kept. Light themes show this clapper logo instead of the light wordmark. Only the active theme's file is downloaded. Golden Hour uses the original files unchanged.
- **Switch off:** everything exactly as before, including the dark / light choice and `member_accent`; saved themes come back when it is switched on.
- **Contrast:** `src/test/themes.contrast.test.ts` checks every theme at WCAG AA.

## Email tracking details, sent copies and daily digest (`email_insights`)

A feature under Onboarding, in the **Outreach** group (EMAILSEND-003, owner Dec 20, 2026). It also needs **Email tracking** (`email_tracking`) on; its route, job and screens check that. It starts **off**: in `MODULES_OFF_BY_DEFAULT`, catalog `defaultOn: false`, seeded off by migration `0074_email_insights.sql` and in `moduleGate.js` `SEEDED_OFF`, so a missing switch row reads off and the route answers 404 before the migration.

- **Tiles and details:** each onboarding email shows Delivered · Opened · Clicked (filled when it happened), and a bounce or spam report in red. The details list the times and note that Apple Mail can count opens the person never made (clicks are reliable). All from Brevo's webhook events (`email_events`, migration 0063), which already drop repeats and match the website's sign-up confirmation (tag `front-site-confirmation`) to email 1 on the card by recipient.
- **View sent copy:** `GET /admin/onboarding/email/sent-copy?signupId=&email=` (Super Admin). Each invite sent while on keeps a row in `email_sent_copies`: card, email, address, wording version id and number, first name, layout, Brevo message id, time. Never a token or a link. The copy is drawn again with a placeholder join link and every link turned off. Rows go with the card, the account, and after 12 months.
- **Daily digest:** job `email-digest` in the `0 9 * * *` cron (`src/modules/emailDigest.js`). Every Super Admin (read from `profiles`) gets one email of their own, never BCC: per email, how many people it went to in the last 24 hours and how many were delivered, opened, clicked, bounced or marked as spam. Counts only. Skipped when nothing was sent; once a day (`email_digest_runs`).
- **Switch off:** cards exactly as before, no copies kept, no digest.
- **Tests:** `cloudflare/data/test/email-insights.test.mjs`, `src/features/admin/emailActivity/emailInsights.ui.test.tsx`, `e2e/email-insights.spec.ts`.

## More role categories (`role_categories_v2`)

A feature of **Profiles** (`core_profiles`), in the **You** group. Starts **off**: it is in `MODULES_OFF_BY_DEFAULT` and the data service's `SEEDED_OFF`, the catalog has `defaultOn: false`, and migration `0067_role_categories_v2.sql` seeds its row off. The migration adds no role rows, so a fresh database stays fresh for `tools/seed-reference` and the data move: the five categories and their 20 roles are added to `role_categories` and `roles` when the Super Admin turns the switch on (`insert or ignore`, so a hand-made role with the same id is left as it is; turning it off keeps them).

- **The categories and roles** (ids as in `src/core/taxonomy/config.ts` `categoriesV2`, `rolesV2`): Film Lover (`film-fan`, `festival-goer`, `critic`, `podcaster`, `film-club-host`), Sponsor (`sponsor`, `brand-partner`, `investor`), Supporter (`donor`, `venue-owner`, `volunteer`), Industry (`agent-manager`, `distributor`, `festival-programmer`, `publicist`, `sales-agent`, plus the existing `casting-director`, linked through `categoryLinks`, so it stays one role under Filmmaker › Directing), Learning (`student`, `film-teacher`, `mentor`, `aspiring-filmmaker`).
- **On:** the role picker (profile editor, onboarding) shows the five categories after Actor, Artist and Filmmaker; the Members directory filters by them (Industry's role list includes Casting Director; filtering by the Industry category itself matches only its own roles); the website sign-up card's new role ids, and its older `emerging`, carry over as the community's role names (`src/roleCategoriesV2.js` `bridgeRoleLabels`, `WEBSITE_ROLE_LINKS`).
- **When it's off:** the role lists, directory filters and the website bridge are exactly as before. The new roles can't be newly chosen (profile save, onboarding, Super Admin add member), no role is added to or moved into a new category, and a member who already holds one keeps it (its name still shows).
- **Before the migration runs:** the switch reads off (no row), nothing reads a new row, and nothing answers 500.
- **Website:** site-ifc-landing-org module `role-categories-v2` (off by default) adds the same groups to the sign-up card. Turn this switch on first, or together.
- **Tests:** `cloudflare/data/test/role-categories-v2.test.mjs`, `src/features/profiles/roles/roleCategoriesV2.ui.test.tsx`, browser tests `e2e/role-categories-v2.spec.ts`.

## Live from the camera over Cloudflare Realtime (LIVE-004)

Not a module of its own: a camera provider, `cloudflare_realtime`, next to Cloudflare Stream Live, Agora and Zoom in Admin, Live. Not picked by default. It needs `realtime_video` on with `CLOUDFLARE_REALTIME_APP_ID` and `CLOUDFLARE_REALTIME_APP_SECRET`, and camera Live switched on. Who may host and who may watch are the rules Live already had.

- **How it runs.** `cloudflare/data/src/modules/liveRealtime.js` (`POST /live/realtime`) and `src/core/live/liveStream.ts`. The host's browser sends the camera and sound once; each viewer has a connection that only receives. Who may watch is asked again at every step (viewers every 30 seconds, the host every 15), and losing the Room or the tier ends the picture. Both sides connect again by themselves when the network changes.
- **Limits.** `live_settings.live_viewer_limit` (100; 1 to 500), taken in one statement so the last seat goes to one person. `live_settings.live_monthly_gb_cap` (400), a part of the shared `realtime_monthly_gb_cap`. At 80 percent the host sees it and the Super Admin gets one notice a month. At Live's limit no new Live starts and nobody new joins, but people watching can stay; at the shared cap everything stops.
- **The count.** Each viewer's video, at 0.6 GB an hour, from connecting to 75 seconds after their last sign of life at most. The host's picture is held to 1.2 Mbit/s so the estimate holds. `realtime_usage.live_stream_minutes` is Live's part of `stream_minutes`.
- **Load.** Measured in the test: a viewer's check reads about 18 rows and writes 1. A hundred viewers are about 12,000 requests, 216,000 rows read and 12,000 written an hour.
- **Replays.** As with the other providers, the host's browser records and uploads to Cloudflare Stream. Without Stream's keys nothing is recorded and the page says so.
- **Tests.** `cloudflare/data/test/live-realtime.test.mjs`, `src/core/live/liveStream.test.ts`, `src/features/live/realtimeStage.ui.test.tsx`, `e2e/live-realtime.spec.ts` (real WebRTC in the test browser, through a relay in the page).

## Sign in sends non-members to the main site (`signin_to_front_site`)

A feature of **Onboarding**, in the **Outreach** group (SIGNIN-003, owner Dec 25, 2026). It needs Onboarding on and starts **off**: in `MODULES_OFF_BY_DEFAULT` and the data service's `SEEDED_OFF`, catalog `defaultOn: false`, seeded off by migration `0083_signin_to_front_site.sql`.

- **On, no membership and no live invite:** an emailed code, Google, Facebook (with or without its email step) or Apple makes no account and goes straight into the main site's sign-up (`/?signup=open#join`). Nothing to read or press on the way; Back returns to Sign in.
- **On, a live invite:** on to Join, as before (see `finish_signup_first` below). The Kindness Code and the required profile steps still come first.
- **The three times it only offers the main site and never leaves by itself:** a passkey no account has (only members ever make one, and it proves no address, so it is most likely a member with an old passkey); someone who opened an invite in this browser and then signed in with another address; and Apple's Hide My Email (reason `front_site_ask`), since a member whose account is under their own address looks the same.
- **It decides by itself:** the Join page makes no account for someone with no invite either, whatever `invite_only_join` and `open_join` say. Keep `invite_only_join` on all the same: it also runs the rest of invite-only joining.
- **"New here?" on Sign in** leads to the main site instead of Join.
- **Privacy:** the `front_site` reason is given only once the address is proven, so nobody can find out whether someone else was invited.
- **Off, or before the migration runs:** everything answers exactly as before.
- **Tests:** `cloudflare/data/test/signin-front-site.test.mjs`, `src/features/account/frontSiteStep.ui.test.tsx`.

## Invited people finish the main site's sign-up first (`finish_signup_first`)

A feature of **Onboarding**, in the **Outreach** group (SIGNIN-003, owner Dec 25, 2026). It needs Onboarding on and starts **off**, seeded by the same `0083_signin_to_front_site.sql`. It works on its own or together with `signin_to_front_site`.

- **First:** the main site's own sign-up page with its photo step has to be live and on, and tried once end to end. Without the photo step there, people can't finish.

- **On, invited, something missing** (name, role and place, a photo, or the Kindness Code): no account yet. They go straight to the main site to finish (`/?signup=finish#join`), whichever way they sign in, or as soon as they open the invite link. Then they come back, sign in and join.
- **On, invited, all done:** they join straight away. Their card is used as they join, invite link or not, so the photo, the line about them, pronouns, place and role fill their profile (photo, line and pronouns need `front_door_v2` on).
- **Added in Admin, Members:** that makes the account directly, for someone who may never have seen the main site. The same check comes before their first sign-in and before the emailed link that signs them in; the link still works once they have finished. The sign-in record (`audit_log`, area `auth`) says who has signed in before, so a new address or a disconnected account changes nothing for them. Staff are left alone.
- **Where it looks:** the main site's database (`FRONT_DB`), live and by email, because the 10-minute copy takes each card only once. If it can't be read, nobody is stopped: the community's own steps still come first.
- **Off, or before the migration runs:** an invite is enough, as before.
- **Tests:** the same two files.

## Approve people after they finish signing up (`approve_after_signup`)

A feature of **Onboarding**, in the **Outreach** group (SIGNIN-003, owner Dec 2026: "They have to sign off on the kindness code. They have to upload a photo, and then I have to approve them."). It needs Onboarding and `finish_signup_first` on and starts **off**, seeded by the same `0083_signin_to_front_site.sql`, which also adds `approval_asked_at`, `approved_at` and `approved_by` to `onboarding_signups`.

- **The order:** the invite, the main site's sign-up with the photo and the Kindness Code, the Super Admin's OK, then the account. People added in Admin, Members wait the same way before their first sign-in.
- **The Super Admin:** gets one notification (`member_ready`) when someone has finished, as they come back or from the 10-minute job. The card in Admin, Members, Onboarding says "Waiting for your OK", shows the photo, line and pronouns from the main site, and has **Approve** (`POST /admin/onboarding/approve`, Super Admin only, in the audit log).
- **The person:** sees that their sign-up is complete and that each one is looked at (reason `awaiting_approval`). Approving emails them their join link, once. If that email can't go, the OK stands and the page says to copy the link.
- **Invite as the OK:** pressing Invite on a card that already shows the photo of a finished sign-up approves it too. Invite on any other card, and resending an email, never do.
- **If the main site's database can't be read:** whoever isn't approved yet waits; whoever is joins.
- **When it goes on:** people already invited who haven't joined wait for the OK too, once they have finished.
- **Off, or before the migration runs:** a finished sign-up is enough, and the three columns are neither read nor written.
- **Tests:** the same two files, and `src/features/admin/onboarding.ui.test.tsx`.
