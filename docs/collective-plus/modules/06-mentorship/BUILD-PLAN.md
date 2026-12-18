# Mentorship

**Status:** planned, not built. **Size:** L. **Build phase:** 2 (Emerging: learning).

| | |
|---|---|
| Switch (R-001) | `mentorship`, off by default, in both Super Admin areas |
| Level | module |
| Parent / gate | none |
| Group | learn |
| Collective+ option | Emerging and Talent (listed twice in the request; it is one module) |
| Depends on modules | 01 |

## Why
Experienced members offer mentoring; newer members request it.

## Merged or redundant items
- "Mentorship" appeared twice (under Emerging and Talent): one module serves both

## Reuse what's already built
- Member profiles and roles, Messages, Connections, Events for group sessions

## What to build
- Members opt in as mentors with topics, roles and how many mentees they take.
- Mentees browse mentors and send a request with a short note; the mentor accepts or declines.
- Accepted pairs get a shared message thread and simple check-in reminders.
- Moderators can see and end a pairing; reports go to Moderation.

## Data
- `mentor_profiles`, `mentorship_requests`, `mentorships`

## Routes (data service)
- `GET /mentors`, `POST /mentors/me`, `POST /mentorships`, `POST /mentorships/:id/accept|decline|end`

## Screens
- Level-Up › Mentors, Settings › Be a mentor

## Rules every module follows
- Off by default; a missing switch reads as off. Turning it off hides the feature and keeps the data.
- Access is checked against Collective+ `ENTITLEMENTS` (module 01), never level names.
- Hidden, trashed, deleted and hibernated members never appear; blocks and "who can message me" are respected.
- Every staff action is in the Audit log. No secrets in code. No billing changes.
- Words in English, Spanish, French and Portuguese.

## Questions for the owner
- Can any member be a mentor, or only ones the team approves?
