# Example hello (`example_hello`): test-only sample

Made with `pnpm new:module example_hello --label "Example hello" --sample` to prove the module kit end to end. It is a
**sample**: it exists only while the tests run. It is never in the shipped Super Admin catalog
(`cloudflare/data/src/moduleCatalog.js`), its page is never mounted in the app, its route answers only when the Worker
has `KIT_SAMPLES = "on"` (the tests), and its migration is in the test-only block 9900–9909, never copied into
`cloudflare/data/migrations/`. Members never see it.

## What it is

One page that shows a greeting read from its own table, for Collective+ Emerging and up.

## Switch and level

- Switch: `example_hello`, off (a missing row reads off). In the tests it is listed in Admin › Modules and in the
  catalog the app builds for the Super Admin site.
- Level: `{ "min": "emerging" }`, below it locked. The owner's setting in `module_access` wins when there is one.

## How it is built

| Part | Where |
|---|---|
| Page | `ui/Screen.tsx` (path `example-hello`, listed in `ui/index.ts`) |
| Call | `client/api.ts` → `GET /m/example-hello/greeting` in `worker/routes.js` |
| Table | `example_hello_greetings`, `migrations/9900_example_hello.sql` |
| Words | `i18n/{en,es,fr,pt}.json` (namespace `mod_example_hello`) |
| Tests | `tests/unit` and `tests/ui` (Vitest project `example_hello`), `tests/worker` and `tests/e2e` (the real Worker) |

## With everything off

Nothing: no route is mounted outside the tests, no table exists outside the tests, and the app lists no switch.

## Protocol

DEV Master Protocol v2.0.0, as part of KIT-001 (see BUILD-LOG.md).
