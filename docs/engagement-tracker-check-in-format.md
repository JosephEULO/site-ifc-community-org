# Engagement Tracker: check-in and card-share format (for the IFC member card app)

Version 2.1, Dec 2, 2026 (no location; card-share form details; a typed email never reveals whose account it is). Data service: `cloudflare/data/src/modules/engagement.js`. Migration `0028_engagement_tracker.sql`.

Everything here is behind the community switch **engagement_tracker** (Admin, Modules, Meetups), off to start. While it is
off, every call below answers `403` with `reason: "switched_off"`.

## Addresses

| | Staging | Live (later) |
|---|---|---|
| Data service (API) | `https://api-staging.theindiefilmcollective.org` | set when live |
| Community site (QR links) | `https://community.theindiefilmcollective.org` | same |

## 1. What the QR code holds

A plain https link, one per in-person event:

```
https://community.theindiefilmcollective.org/check-in/{token}
```

- `{token}`: exactly 32 characters, `A–Z a–z 0–9 - _` (24 random bytes, base64url). It is not the event id and can't be guessed.
- The host can swap it for a new one at any time; the old token then answers `bad_code`.
- The card app reads the token with this pattern and ignores anything else:
  `/\/check-in\/([A-Za-z0-9_-]{32})(?:[/?#]|$)/`
- A phone camera opens the same link in the browser, and the community site checks the member in itself
  (signing them in first if needed). So scanning works before the card app exists.

## 2. Who the member is (sign-in)

The card app uses the member's own community session, the same one the site uses. No new kind of account or key.

1. `POST /auth/email/start` with `{ "email": "member@example.com" }` → `{ "result": "sent" }` (a six-digit code is emailed).
   (While the community's "I'm human" check is on, an address that isn't a member's also needs `"token"` from Cloudflare
   Turnstile; members' addresses don't.)
2. `POST /auth/email/verify` with `{ "email": "...", "code": "123456" }` → `{ "result": "ok", "token": "<session>", "expiresAt": "...", "isNew": false }`.
   `{ "result": "no_account" }` (404) means there is no member with that address: send them to Join on the site.
3. Every call after that sends the header `Authorization: Bearer <session>`. Sessions last 30 days and roll forward with use.
   `GET /me` → `{ "me": { "id", "display_name", "platform_role" } }` says who is signed in.
4. Sign out: `POST /auth/sign-out` with the same header.

Keep the session token in the phone's secure storage (Keychain / Keystore). A `401` with `error: "sign_in_needed"` means the
session ended: sign in again.

Browser apps: calls from a web page only work from the community's allowed sites. A native app is not affected. If the card
app is a web app on its own address, that address has to be added to the data service's allowed list first.

## 3. Check in

`POST /engagement/check-in`

Headers: `Authorization: Bearer <session>`, `Content-Type: application/json`

```json
{ "token": "AbCdEfGhIjKlMnOpQrStUvWxYz012345", "source": "card_app" }
```

| Field | Required | Notes |
|---|---|---|
| `token` | yes | From the QR link. |
| `source` | no | `"card_app"` from the card app; anything else is recorded as `"site"`. |

No location is sent or kept: don't ask for the phone's location. The time is the data service's own clock (UTC), not the
phone's.

Answers (`200`):

```json
{ "result": "checked_in", "event": { "id": "...", "title": "Brooklyn Mixer", "starts_at": "2026-12-05T23:00:00.000Z", "ends_at": null,
  "location": "Brooklyn, NY", "opens_at": "...", "closes_at": "..." }, "checked_in_at": "2026-12-05T23:04:11.120Z" }
```

`"result": "already"` when this member was already checked in to this event (same `checked_in_at` as the first time). Safe to
send again after a dropped connection.

Optional, before checking in: `GET /engagement/check-in/{token}` → `{ "event": {...}, "open": true, "reason": null, "message": null,
"checked_in_at": null }` to show "Check in to Brooklyn Mixer?" first. (The event's `location` is its address, not the phone's.)

## 4. Card shares

When the member shares their contact card in the card app:

`POST /engagement/card-shares` (same headers)

To a member:

```json
{ "recipient_id": "9ad389d9-553d-43cd-a803-d82c257adcb1", "event_id": "…", "shared_at": "2026-12-05T23:20:00Z", "client_ref": "share-7f3a9c" }
```

To someone who isn't a member and filled out the card's form:

```json
{ "recipient_name": "Priya Shah", "recipient_email": "priya@example.com", "recipient_role": "Director of Photography",
  "event_id": "…", "client_ref": "share-8b21d0" }
```

| Field | Required | Notes |
|---|---|---|
| `recipient_id` **or** `recipient_handle` **or** `recipient_name` | one of them | A member: their profile id, or their handle (with or without @). Someone who isn't a member: their name, 1–80 characters (a name with an @ or 7 or more digits is refused, `name_only`; phone numbers are never kept). |
| `recipient_email` | no | From the card's form: their email (up to 254 characters; `bad_email` if it doesn't look like one). Stored in lower case. The answer is the same whether or not the email belongs to a member. |
| `recipient_role` | no | From the card's form: their role, like "Editor", up to 80 characters (`bad_role`). |
| `event_id` | no | The event they are at. Only accepted once the member has checked in to it (else `not_checked_in`). |
| `shared_at` | no | When it happened, if the app saved it while offline: up to 7 days ago, never ahead of now. Default: now. |
| `client_ref` | no, but recommended | The app's own id for this share, 1–64 of `A–Z a–z 0–9 - _`. The same `client_ref` again is saved once, so retries are safe. |

Answers (`200`): `{ "result": "saved", "id": "<share id>" }`, or `{ "result": "already", "id": "<first share's id>" }` for a repeated `client_ref`.

"Who they met" is worked out from these: everyone a member shared with, and every member who shared with them. Each person
in it carries a `status`:

- `"member"` (shown as a gold star): the card went to someone who was already a member.
- `"joined"` (shown as a green check): someone who filled out the form signed up later with that same email; their member
  card comes with it.
- `null`: not a member (yet), or not something the reader may know.

The form's `name`, `email` and `role` come back only to the member who shared the card and to the Super Admin.

Privacy (Code check H1): a typed email never tells the sharer whose account it is. For the sharer, a share made through
the form always comes back with `member: null` and `status: null`, with just what they typed, even when the email belongs
to a member or someone joins with it later. The gold star the sharer sees is only for a member they picked by id or handle.
The Super Admin sees the matched member, the gold star and the green check.

## 5. A member's own activity (for a "My activity" screen in the app, optional)

- `GET /engagement/me` → `{ "show_card": false, "check_ins": [...], "shares": [...], "shares_count": 3, "received_count": 1, "joined_count": 0, "met": [...] }`
  - each of `shares` and `met`: `{ "member": {…} | null, "name", "email", "role", "status": "member" | "joined" | null, … }`
- `POST /engagement/me/settings` with `{ "show_card": true }` → `{ "show_card": true }`
  (show the member's Engagement Card numbers to other members on their profile; off to start)

## 5b. The Engagement Card (on a member's profile, optional for the app)

`GET /engagement/profiles/{member id}` → numbers only, never names, emails or which events:

```json
{ "member_id": "…", "own": true, "shown_to_members": false, "check_ins": 4, "cards_shared": 12, "cards_received": 3,
  "people_met": 9, "joined": 2, "first_check_in_at": "2026-12-05T23:04:11.120Z", "last_check_in_at": "2027-01-14T00:10:02.000Z" }
```

The member and the Super Admin always get it. Another signed-in member gets it only when the member turned on `show_card`;
otherwise the answer is `null` (show nothing). `check_ins` is the number of in-person events they checked in to; `joined`,
how many people they shared their card with signed up afterwards, comes only to the Super Admin (`null` for everyone else,
the member included).

Each check-in also counts toward the member's SparkScore (a "Check-ins" part: 3 points each, up to 5 in the last 90 days),
while the Engagement Tracker and the SparkScore are both switched on.

## 6. Refusals

Every refusal is JSON: `{ "error": "refused", "reason": "<code>", "errors": ["Words to show the member."] }`. Show `errors[0]`;
act on `reason`.

| HTTP | reason | When |
|---|---|---|
| 401 | (`error: "sign_in_needed"`, no reason) | No session or it ended. Sign in again. |
| 403 | `switched_off` | The Engagement Tracker (or Events) is switched off. |
| 403 | `account` | The account is deleted or paused. |
| 403 | `viewing_as` (as `error`) | A Super Admin is using View as; changes are refused. |
| 404 | `bad_code` | Unknown, replaced or malformed token, or the event was removed. |
| 400 | `online_event` | The event is online: nothing to check in to. |
| 410 | `cancelled` | The event was cancelled. |
| 409 | `not_open_yet` | More than 12 hours before the start. |
| 410 | `closed` | More than 12 hours after the end (or the start, with no end). |
| 429 | `slow_down` | Over 30 check-ins an hour, or 300 card shares a day. |
| 404 | `unknown_member` | Card share: no such member (or deleted). |
| 400 | `self` | Card share with yourself. |
| 400 | `no_recipient` | Card share with no member and no name (or a name over 80 characters). |
| 400 | `bad_time` | `shared_at` not in the last 7 days. |
| 400 | `name_only` | Card share name looks like an email or phone number (put the email in `recipient_email`). |
| 400 | `bad_email` | `recipient_email` doesn't look like an email address. |
| 400 | `bad_role` | `recipient_role` is over 80 characters. |
| 400 | `bad_client_ref` | `client_ref` isn't 1–64 letters, digits, - or _. |
| 409 | `not_checked_in` | Card share names an event the member hasn't checked in to. |
| 400 | `bad_setting` | `show_card` isn't true or false. |

Other answers the app may meet: `400 bad_json`, `413 too_large`, `500 server_error` (try again later).

## 7. Who sees what

- The member: their own check-ins, shares and who they met (with the form's name, email and role, but never which member an email belongs to or whether that person joined); Settings, Your event activity. Their Engagement
  Card (numbers only) on their profile.
- Other members: a member's Engagement Card numbers, only if that member turned on `show_card`.
- The event's hosts (its creator, its Room's moderators, community moderators): who checked in to their event and when.
- The Super Admin: everything, by event, member and month, with the form details, gold stars and green checks (Admin, Engagement).
- No location is ever kept.
- Deleting an account deletes its check-ins and shares; shares others made to it keep only a count.
- Settings, Download my data includes the member's check-ins, cards shared (with the form details), every card received, and the Engagement Card setting.
- When someone deletes their account, the form details others kept about them (by that email) go too; only a count stays.
- Hosts only get a check-in code once the event is approved (`not_approved`, 409, otherwise).
