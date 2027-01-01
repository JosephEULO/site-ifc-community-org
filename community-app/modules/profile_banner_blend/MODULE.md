# Profile banner: badge row and connections (`profile_banner_blend`)

Task BANNER-001. The owner liked another site's member banner, asked to see it combined with ours, and on December 31, 2026
chose: "Build it, show all faces".

## What it is

A second layout for the profile banner v2 (`profile_banner_v2`). With both switches on:

- **One badge row** along the bottom: the featured badge, Founding Member, the badges the member pinned (with the month they
  earned them) and their festival laurels, then "See all". The pills beside the name and the separate Badges row on the
  profile step aside, so a badge shows once. "See all" opens the same badge pop-up, now with Founding Member and laurels.
- **A connections line**: how many accepted connections a member has, and up to 8 of their faces (6 on a phone), each opening
  that member's profile.
- **One gold button**: Connect, or Message once connected; Invite friends on your own banner. Share sits beside it; staff
  links are in ⋯.
- A visitor who isn't signed in sees the same facts as before in the new look: no badges, laurels, count or faces.

With this switch off, nothing changes: banner v2 (or the banner before it) shows exactly as it did.

## Who sees a member's connections

Until now only the two people in a connection could see it. The owner decided to show them. The data service decides, never
the screen (`cloudflare/data/src/modules/bannerBlend.js`):

- signed-in members only, and only while Connections (`connections`) is on;
- nothing when the reader and the member have blocked each other, and nobody the reader has a block with;
- no hibernated member, on anyone's banner or their own, except for staff;
- each member can switch off **Settings › Privacy › Show my connections**. Then nobody else sees theirs (the team
  included), and they aren't shown or counted on anyone else's banner. It starts on, as the owner asked;
- a member always sees all of their own, marked "Only you see this" when hidden;
- a picture a member switched off is not sent: their initials show.

## Laurels

Read from what is already on the site; nothing new is typed in: the festivals on listed Screening Room films a member
submitted or is credited on (`screening_film_details`), awards the Super Admin gave their listed films, and the awards their
challenge entries won once results are published. Only from films this reader may watch.

A credit from someone they have a block with, in either direction, gives none.

**Checked by the team first (LAUREL-001).** A moderator sees a film's awards and credits before listing it. Whatever the
filmmaker adds after that is stored with `unchecked: true` on that one award or credit (`filmDetails.js`), and gives nobody
else a laurel until a moderator other than the filmmaker opens the film and presses **They're right**. Awards already
checked stay on the banners meanwhile. The film's page and the filmmaker's own banner show everything, as before. The film
waits under "Waiting for your review" on the Screening Room page; only the team and the filmmaker are told.

## The buttons

Share and ⋯ are one piece (`data-banner-pair`), so ⋯ is always right beside Share on the same line. On a phone Share is
inside ⋯, so ⋯ stays beside the last button. `e2e/blended-banner.spec.ts` checks it for every kind of profile, in every live
language, from 320 to 1600 px.

## Switch, database and level

- Switch: `profile_banner_blend`, starts **off**; a missing row reads off. It needs `profile_banner_v2` on, which the app
  checks; its parent in the catalog is Profiles, because a feature can't be the parent of another.
- **Apply `0470_profile_banner_blend.sql` before switching it on.** Without the table the data service refuses, and the
  banner shows with no connections and no laurels rather than guessing.
- Member level: `{ "min": "community" }`.

## How it is built

| Part | Where |
|---|---|
| Layout | `src/features/profiles/banner/BlendedBanner.tsx`; `ProfileBannerV2.tsx` hands it the pictures, menu and pop-ups; `VisitorBanner.tsx` for signed-out readers |
| Setting | `src/features/settings/ShowConnectionsRow.tsx` |
| Calls | `src/core/profileBanner/blend/` → `worker/routes.js`: `GET /m/profile-banner-blend/members/:id`, `GET` and `PUT …/settings` |
| Table | `profile_banner_blend_settings`: a row only for members who changed the setting; deleted with the member |
| Tests | `tests/worker/routes.test.mjs`, `tests/unit/manifest.test.ts`, `src/features/profiles/blendedBanner.ui.test.tsx` |

## Turning it off again

Switch it off: the banner and the profile go back at once. The table can stay; it holds only the setting.
