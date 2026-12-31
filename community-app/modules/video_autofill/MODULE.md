# Fill in video details (`video_autofill`)

When a member pastes a YouTube or Vimeo link into a reel in **Edit profile**, the reel's title and length fill in (owner,
Dec 31, 2026: "have the length of the video and the title of the video automatically entered"). Task REEL-002.

## Switch and level

- Switch: `video_autofill`, a feature of Profiles. Starts **off**; a missing row reads off. No migration, no tables.
- Level: every member. Off: the form is exactly as before, and the route answers 404 to everyone.

## Where each detail comes from

| | Title | Length |
|---|---|---|
| Vimeo | its public details address (oEmbed) | the same |
| YouTube | its public details address (oEmbed) | its own player, shown in the form once the link is pasted: YouTube's address has no length. The player may say nothing until it starts, so the form asks for a press of play, or to type it |

No key, no account, no cost. A Google API key would give the length without the player and is free, but YouTube's
developer policies (III.E.4) don't let details fetched that way be kept over 30 days without asking again, which doesn't fit a
length saved on a profile. If the owner ever wants it, read those policies first.

## Rules it keeps

- Only an empty box, or one still holding what was filled in, is changed. What a member typed stays; the site's words are
  offered beside it ("Use these").
- It runs when a link changes, never for reels that were already there, and ignores a late answer for an older link.
- A private, removed or restricted video, or a site that doesn't answer: a line says so and the member types as before.
- Profile reels only (sections with a video, a title and a length). Casting and audition forms don't use it, so a private
  self-tape is never looked up.
- An uploaded file or a direct file link is never looked up.

## How it is built

| Part | Where |
|---|---|
| Route | `worker/routes.js`: `POST /m/video-autofill/lookup` (members) |
| Which links, which address | `worker/video.js`: the pasted link is never fetched, only an address rebuilt from the video's id on a fixed list of two. Redirects refused, 4 seconds and 64 KB at most, nothing stored or logged, 30 tries in 10 minutes for one member (per running copy of the service) |
| Call | `src/core/api/videoLookup.ts` (the preview answers with sample details) |
| Rules for the boxes | `src/core/profile/videoDetails.ts` |
| Form | `src/features/profiles/portfolio/ReelAutofill.tsx`, used by `PortfolioEditor.tsx` |
| Words | namespace `profiles`, `ReelAutofill.*` (en, es, fr, pt) |
| Tests | `tests/unit`, `tests/worker/lookup.test.mjs`, `cloudflare/data/test/video-autofill.test.mjs` (the real Worker), `src/core/profile/videoDetails.test.ts`, `reelAutofill.ui.test.tsx`, `e2e/featured-work.spec.ts` |

## Turning it on

One switch in Admin › Modules, after a release with this code. Nothing else to set up. `APP_ORIGIN` (already set) is sent to
Vimeo as the page's address, which a video allowed only on chosen sites needs.
