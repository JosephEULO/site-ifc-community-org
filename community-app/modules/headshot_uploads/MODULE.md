# Photo uploads on profiles (`headshot_uploads`)

PROFILE-PHOTOS-001. Asked for by Tony on Dec 31, 2026 (the Headshots step of Edit profile showed "Uploads arrive in
milestone 3. A placeholder frame stands in for now."). A switch only: the code lives in the site's profile screens and the
data service, because the profile editor and the media Worker are site code.

## What it is

Members upload their own photos to the **Headshots** and **Gallery** sections in Edit profile, instead of the
placeholder frame. Each headshot also gets a **Photographer** field, shown under the photo on the profile as
"Photo: name". A photo can be replaced or removed; the profile keeps the change when it is saved.

- Files: JPG, PNG or WebP, up to 10 MB, still images only. The page checks the type and size first; the media Worker
  checks again by the file's bytes (`checkPortfolioPhoto` in `supabase/functions/_shared/media.ts`), never by its name.
- Storage: the media Worker keeps `portfolio/{member}/{fileId}.webp` (at most 2560 px) and the untouched original under
  `originals/portfolio/{member}/` (Super Admin only), in the site's one R2 bucket. The profile keeps only the path.
- Who sees them: whoever may see the profile, through signed links that run out (`can_read_media`, bucket `portfolio`).
- Only the member uploads their own photos. Staff editing a profile see them and can remove one, never add one.

## Switch and level

- Switch: `headshot_uploads` (Admin › Modules, "Photo uploads on profiles"), a feature under Profiles and accounts.
  Starts **off**; a missing row reads off.
- Member level: `module.json` `level` (community and up).

## How it is built

| Part | Where |
|---|---|
| Upload control, profile display | `src/features/profiles/portfolio/PortfolioPhoto.tsx`, used by `PortfolioEditor.tsx`, `renderers.tsx` (MediaGrid), `PortfolioView.tsx` |
| Photographer field | `src/core/taxonomy/config.ts` (headshots, `uploadsOnly: true`), words in `src/locales/*/taxonomy.json` |
| Upload permission | `cloudflare/data/src/modules/media.js` `canUploadMedia`: `{member}/portfolio/{file}` only while the switch is on |
| File check | `supabase/functions/_shared/media.ts` `checkPortfolioPhoto`, called by the media Worker and the Edge Function |
| Profile save | `cloudflare/data/src/portfolioPhotos.js`, called by `members.js` `saveProfile` |
| Backup | `cloudflare/data/src/modules/mediaBackup.js` `SKIP_PREFIXES` |
| Words | `src/locales/*/profiles.json` (`PhotoField`, `MediaGrid`, `FieldInput.caption`) |
| Tests | `tests/unit/manifest.test.ts`, `src/features/profiles/portfolio/photos.ui.test.tsx`, `cloudflare/data/test/headshot-uploads.test.mjs`, `media.test.mjs`, `media-backup.test.mjs`, `cloudflare/media/test/worker.test.ts`, `supabase/functions/_shared/media.test.ts` |

## Saving a profile

For each photo a save adds (a `media` value that wasn't on the profile before):

1. the switch must be on ("Photo uploads on profiles are switched off right now.");
2. it must be a path the media Worker gives, `{owner}/{fileId}.webp`, in the profile owner's own folder ("That photo
   can’t be used. Upload it again."), so staff can't add one;
3. the file must be in R2 ("That photo can’t be found. Upload it again.").

Photos already on the profile are kept as they are, whatever the switch. After the save, the files of photos that left
the portfolio (the WebP and its original) are deleted from R2. That runs after the database batch, so a failed save never
loses a photo.

## Deleting and backups

- Removing a photo and saving deletes its files (above). Deleting the account deletes the member's whole
  `portfolio/{member}/` and `originals/portfolio/{member}/` folders (already in `memberActions.js` `mediaPrefixes`).
- The nightly media backup never deletes, so it never copies `portfolio/` or `originals/portfolio/` (the same answer as
  the self-tapes in #202 and the website's sign-up photos): a photo a member removed can't live on in a backup. The
  trade-off: if R2 itself lost a photo, the member uploads it again.
- Known gap: a photo uploaded and then left unsaved (the member closes the page) stays in the member's own private folder
  until they delete their account. Nobody is shown it: the profile never points at it.

## With everything off

The editor shows the placeholder frame and the "Mock media" badge as before, no upload control and no Photographer
field; the profile shows the sample frames; the media Worker refuses portfolio uploads; saves can't add a photo. Photos
already added are kept for when it's back on.

## Turning it on (Tony's step, after the merge and release)

No migration. Switch on "Photo uploads on profiles" in Admin › Modules. To switch back, turn it off.
