# Photos on profiles (`profile_photos`)

Task PHOTOS-001. On December 31, 2026 the owner asked for profile sections like another site's, saw a mock-up of them, and
picked the part to build first: "Photos".

## What it is

A Photos section on a member's profile. A member adds up to 40 photos, sorts them into **Headshots**, **Stills** and
**On set**, puts them in order, describes them, and chooses who sees each one.

- **Studio profile:** a short row on the Overview (the first photo large), and every photo in **Reels & Work**.
- **Classic profile:** every photo, under the other sections.
- **The viewer:** one photo at a time with its details beside it. Swipe, buttons, arrow keys or the row of small pictures. On an
  open foldable the photo and the details take one half each, so the hinge falls between them.
- **Moderation page:** reported photos, each hidden or left up in one tap.

With the switch off nothing shows anywhere, and no route answers.

## Who sees a photo

The data service decides, in one place (`cloudflare/data/src/modules/profilePhotos.js`), and both the list and the media
service's file check ask it, so a photo that isn't listed can't be fetched by its address either.

| Who | Sees |
|---|---|
| The member | all of their own |
| A signed-in member | photos for everyone and for members; none across a block, in either direction; not one they reported |
| A visitor | photos for everyone, and only when the member opened their whole profile to everyone |
| A moderator | the same as a member (a block doesn't stop them), and any photo that is hidden or has an open report |
| The Super Admin | all of them (owner rule R-003), except while viewing the site as someone else |

A signed link that was already handed out can work for up to an hour after a photo is hidden or its audience changes.
Removing a photo deletes the file, so its link stops within minutes.

## Location data

A phone writes where a photo was taken into the file. The photo is drawn again from its pixels on the member's device before
anything is sent (`src/features/profiles/photos/cleanPhoto.ts`), which leaves that behind along with the camera's details and the
file's name. Browsers that can't save WebP (Safari) save a JPG. If a photo can't be drawn, nothing is sent and the member is told.

This is done by the page. Someone who bypasses it and calls the upload address directly can still store a file with its own
details in it: the service makes a clean WebP for showing, and keeps the upload as it came in `originals/`, which only the Super
Admin can open. That is how every upload on the site already works.

## Reports and removing

- One report per member per photo. The reporter stops seeing the photo at once; it stays up for others until a moderator
  looks, as reported posts do. Reporters are never named, and aren't told the outcome.
- Hide or leave up closes every open report and goes in the audit log. A moderator can't decide on their own photo.
- The member, or the Super Admin (audited), removes a photo: the shown file, the original and the row. If the storage
  refuses, the photo stays listed and can be removed again.
- The private nightly media backup keeps what it has already copied, as it does for every deleted upload. The question before
  removing says so.
- A stored photo keeps its picture: every upload has a name of its own, and a name that is taken is refused.
- When an account is deleted, by its member, by the Super Admin or from the trash, its photos go: the rows with the account, the
  files right after. What the storage refuses is written down (`media_removals`) and tried again every ten minutes. Just before
  each deletion it is asked again whether the member's account is there or the file is a photo on a profile; then it stays.

## Switch, database and level

- Switch: `profile_photos`, starts **off**; a missing row reads off.
- A new photo starts as **Signed-in members**; the other two choices are beside it, one tap each.
- **Apply `0480_profile_photos.sql` and `0078_media_removals.sql` before switching it on, and release both
  services first: the data service, then the media service** (`cloudflare/media`), which keeps a stored file from being
  written over. Without the tables the section stays empty and adding is refused.
- Member level: `{ "min": "community" }`.

## How it is built

| Part | Where |
|---|---|
| Screens | `src/features/profiles/photos/`, `src/features/moderation/PhotoReports.tsx` |
| Calls | `src/core/profilePhotos/` → `worker/routes.js` (`/m/profile-photos/…`) |
| Who sees what, files | `cloudflare/data/src/modules/profilePhotos.js`; `media.js` asks it for every portfolio file |
| Tables | `profile_photos`, `profile_photo_reports`: deleted with the member |
| Tests | `tests/worker/routes.test.mjs`, `tests/unit/manifest.test.ts`, `src/features/profiles/photos/*.test.ts(x)`, `e2e/profile-photos.spec.ts` |

## Not in this build

Comments on photos, choosing a photo from your posts, telling a reporter what was decided, and smaller copies for the small
pictures (they use the full photo, at most 2560 pixels).
