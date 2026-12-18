# Casting alerts

**Status:** planned, not built. **Size:** M. **Build phase:** 1 (Talent: the casting set).

| | |
|---|---|
| Switch (R-001) | `casting_alerts`, off by default, in both Super Admin areas |
| Level | feature |
| Parent / gate | `casting` (needs it on) |
| Group | work |
| Collective+ option | Talent |
| Depends on modules | 01 |

## Why
Tells performers when a new casting call matches them, so they don't have to keep checking.

## Merged or redundant items
- None

## Reuse what's already built
- Casting calls (roles, union status, production type, location), member roles and location, notifications, push, email digest

## What to build
- Members save alert rules: roles, location radius, union status, paid only.
- When a casting call is posted, matching members get a notification (and push or email, by their settings).
- At most one alert email a day (digest).

## Data
- `casting_alert_rules`, `casting_alerts_sent`

## Routes (data service)
- `GET/PUT /casting/alerts`

## Screens
- Casting › Alerts; Settings › Notifications

## Rules every module follows
- Off by default; a missing switch reads as off. Turning it off hides the feature and keeps the data.
- Access is checked against Collective+ `ENTITLEMENTS` (module 01), never level names.
- Hidden, trashed, deleted and hibernated members never appear; blocks and "who can message me" are respected.
- Every staff action is in the Audit log. No secrets in code. No billing changes.
- Words in English, Spanish, French and Portuguese.

## Questions for the owner
- None
