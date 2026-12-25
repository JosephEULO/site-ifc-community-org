# Template module (`template_module`)

Made with `pnpm new:module`. Fill in each section before the first review; keep it current as the module changes.

## What it is

One paragraph, in plain words: what members can do with it, and who it is for.

## Switch and level

- Switch: `template_module`, in Admin › Modules and the Super Admin site. Starts **off**; a missing row reads off.
- Parent: see `module.json` (`parent`). While the parent is off, this is off too.
- Member level: `module.json` `level` (the owner can change it in Admin › Modules).

## How it is built

| Part | Where |
|---|---|
| Pages | `ui/` (listed in `ui/index.ts`, mounted by the app behind the switch and level) |
| Calls | `client/` → the data service routes in `worker/routes.js` (all under `/m/template-module/`) |
| Tables | `migrations/` (block in `modules/MIGRATION-BLOCKS.md`), listed in `module.json` `tables` |
| Words | `i18n/<lang>.json` (namespace `mod_template_module`): `en`, `es`, `fr` and `pt` from the start, the site's other languages when translated (`src/locales/README.md`) |
| Tests | `tests/unit`, `tests/ui` (Vitest), `tests/worker`, `tests/e2e` (the real Worker) |

A module uses the app only through `@/core/public` and the data service only through `cloudflare/data/src/public.js`;
`pnpm check:modules` fails the build on any other import.

## With everything off

What happens before the migrations run and while the switch is off (it must be: nothing new is queried, nothing changes).

## Protocol

DEV Master Protocol v2.0.0: impact assessment in BUILD-PLAN.md before the first edit; BUILD-LOG, CHANGELOG, HANDOFF and
VERIFICATION-LOG appended with real outputs; an entry in MODULE-REGISTRY.md; independent review before merge.
