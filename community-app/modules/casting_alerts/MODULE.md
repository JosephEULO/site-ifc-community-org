# Casting alerts (`casting_alerts`)

CAST-001, Dec 30, 2026 (Tony: "Start casting now"). Spec: `docs/collective-plus/modules/09-casting-alerts` (branch
`claude/beta-program-docs-1797569802`).

## What it is

On **Casting alerts** (`/casting-alerts`, linked from the casting pages) a member says what calls they want to hear about:
kinds of role, kinds of production, a place (a town, city or region; remote calls too if they like), union, paid only. When
a new casting call matches, they get a notification (kind `casting_alert`, linking to the call), with its push unless they
turn push off. They can pause, change or stop it; the last 30 alerts are listed.

## Switch and level

- Switch: `casting_alerts`, a feature of Casting calls (`casting`), in Admin › Modules and the Super Admin site, group Gigs.
  Starts **off**; a missing row reads off and the module answers 404 to everyone until the row exists.
- Level: Collective+ Talent and up; below that a look-only preview ("Part of Collective+ …"). Checked again when sending.

## How it is built

| Part | Where |
|---|---|
| Page | `ui/Screen.tsx` (`/casting-alerts`) |
| Calls | `client/api.ts` → `worker/routes.js` under `/m/casting-alerts/` |
| Matching | `worker/match.js` (no database; tested on its own) |
| Job | `worker/jobs.js` (`every10Minutes`, run by senders.js `kit-jobs-10m`) |
| Tables | `migrations/0250_casting_alerts.sql`: `casting_alert_rules`, `casting_alerts_sent` |
| Words | `i18n/{en,es,fr,pt}.json`; the notification's line in `src/locales/*/notifications.json` (`Text.castingAlert`) and its push words in `push.js` |
| Tests | `tests/unit`, `tests/ui`, `tests/worker`, `tests/e2e` |

Rules of the job (every 10 minutes, nothing while off):
- Calls posted in the last 3 days, open, not past their closing day, not demo, poster still here, project and its Space readable.
- Then, for each member, the casting listing's own read rules (`canSeeCallAs`): a call on a project that waits on a report,
  in a private Space, or behind the Projects switch alerts no one who can't open it; once cleared, it alerts.
- Only the run that writes the `casting_alerts_sent` row sends the notice, so two runs at once never alert twice.
- Only calls posted **after** the member saved their alert; a call alerts a member once however often it is edited
  (`casting_alerts_sent`).
- Never the poster, never across a block either way, never a deleted, trashed, hibernated, AI or demo account, never a member
  whose level no longer includes it.
- At most 10 alerts a member in 24 hours; the rest wait while their call is still fresh.
- What a call doesn't say never rules it out (a role with no kind, no union status, no production type).
- "Where" is a match on the call's location words (accents and case ignored), not a distance: casting calls have no map
  position yet. A radius needs a geocoder, which is a new service.

## Emails

Not built. The spec asks for at most one alert email a day; this module sends none. Building it means a new email template
and its words, which wait for Tony's OK on the wording (the site's approval pattern), then a separate switch.

## Open question

The spec says alerts respect "who can message me". The job checks blocks both ways but not that setting, because the member
asked for the alerts and the poster doesn't write them. To confirm with the spec owner.

## With everything off

Before migration 0250 nothing reads the tables. While the switch is off every route answers 404 and the job does nothing.
Turning it off keeps every alert; turning it on again only alerts about calls still fresh.

## Protocol

DEV protocol 3.2.0: impact in BUILD-PLAN.md, an entry in MODULE-REGISTRY.md, independent review before merge.
