# Type of video (`video_types`)

A member picks what each video in Featured Work is, from a menu, or writes their own (owner, Dec 31, 2026: "Allow the Member
to Pick from a drop down menu and chose the type of video listed in Featured Work Area. Examples are Demo Reel, Edit Reel,
Acting Reel, etc. also give allow them to write in thier own description"). Task REEL-002.

## Switch and level

- Switch: `video_types`, a feature of Profiles. Starts **off**; a missing row reads off. No migration, no tables, no route.
- Level: every member. Off: no menu, and every video shows its section's name, as before. What members picked stays saved and
  comes back when the switch does.

## How a choice is kept

- One more text beside the video's link, title and length: `values.kind`, in the profile's saved portfolio. The data service
  already keeps any text there, so the database doesn't change, and older code ignores it. On saving, the service makes the
  type one line and cuts it at 40 characters (`cleanVideoKind` in `cloudflare/data/src/rules/profile.js`).
- A menu choice is saved as its English name and shown in the reader's language. The member's own words show as written, up to
  40 characters. While the form is open, picking another menu line keeps them, so "Write your own…" brings them back.
- Nothing picked, or "Write your own" left empty: the video shows its section's name ("Demo reel", "Acting reel"). Every video
  saved before this has nothing picked, so none changes its label.

## How it is built

| Part | Where |
|---|---|
| The list | `VIDEO_KINDS` in `src/core/taxonomy/config.ts`; words in `taxonomy.json`, `videoKinds` (en, es, fr, pt) |
| What to show | `reelKindText` in `src/core/taxonomy/text.ts` |
| Menu and box | `src/features/profiles/portfolio/ReelKindField.tsx`, used by `PortfolioEditor.tsx` in reel sections |
| On the profile | `ProfileOverview.tsx` (Featured Work), `portfolio/renderers.tsx` (Reels tab and classic page: only a picked type, since the section's name is the heading there) |
| On saving | `cleanPortfolio` in `cloudflare/data/src/rules/profile.js` (test: `cloudflare/data/test/members.test.mjs`) |
| Tests | `tests/unit`, `src/core/taxonomy/videoKinds.test.ts`, `portfolio/reelKind.ui.test.tsx`, `studio/profile/featuredWork.ui.test.tsx`, `e2e/featured-work.spec.ts` |

Layout, whether this switch is on or off: the smaller title, the length in parentheses, "(7:18)", and the type on its own
line below, in smaller letters and in the reader's language.

## Turning it on

One switch in Admin › Modules, after a release with this code. Nothing else to set up.
