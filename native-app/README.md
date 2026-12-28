# indie film collective, the phone app

One React Native app for iPhone, Android, the iPhone Duo and the Samsung Fold. It is one app that fits itself to the window it is given; there are no separate phone, Duo and Fold versions. It keeps no copy of the community's data: everything comes from, and goes back to, the community's own data service (`community-app/cloudflare/data`).

Status: first working version, on its own branch. Not merged, not released, not in any store, and **not yet run on a real phone or simulator** (see "Not checked").

## What is in it

Sign-in with an emailed code, Home (posts, comments, reactions, writing a post), Rooms, Messages, Members and You. Chosen from what members used most when this was built (counts only, no names). Events are the natural next screen.

## How it fits the window

`src/core/layout.ts` decides from width, height, the fold and text size, and nothing else does. `test/sizes.ts` lists the sizes it is held to.

- Closed phone: one page at a time, menu at the bottom.
- Open phone: list and item side by side, with the seam on the fold.
- Half folded like a book or a laptop: nothing sits on the bend.
- Folding keeps half-typed words, the reader's place in a list, and the item they chose or touched (`src/navigation/ListDetail.tsx`, `src/ui/PlaceList.tsx`).

## Run it

    npm ci
    npm run web             # in a browser, with made-up members
    npm run ios             # needs a Mac with Xcode
    npm run android         # needs Android Studio
    npm run build:preview   # the preview page with the phone buttons, into dist-preview/

With no settings it uses **made-up sample members** (`src/core/api/sample.ts`); the sign-in code is 123456. To use a real data service, set `EXPO_PUBLIC_DATA_URL` and `EXPO_PUBLIC_MEDIA_URL`. Use staging first. There are no keys in this app, and none belong here: anything named `EXPO_PUBLIC_` is readable by anyone who has the app.

`npm run sync` copies roles, colors, icons and sample people from `community-app`, so they are written in one place.

## Its switch

The app has its own module switch, `native_app`, and it starts off. The switch does not exist in the community's list yet. Until a Super Admin area has it and turns it on, only Super Admins get past sign-in; everyone else is told the app isn't open yet. A missing switch counts as off. The app reads its switches when it starts and each time it comes back to the front.

## Signing in

The data service knows a member by the session token it hands out (`Authorization: Bearer ...`). The emailed six-digit code already works for this app with **no change to the service**; `test/contract` proves it against the service's real code. The token is kept in the phone's own keychain. Signing out clears it, the drafts, the loaded data and the saved pictures.

These would need a change to the service. None has been made, and each needs the owner's yes:

1. The `native_app` switch, in the module catalog and by migration.
2. Google, Facebook and Apple sign-in: a way back into the app after their page. Apple's store rules also ask for a privacy-friendly choice beside them; check the current rule first.
3. Live messages and "online now": the live connection only accepts known website addresses. For now the app asks for new messages every 20 seconds while a conversation is open, and shows no green dots with real data.
4. Notifications on the phone: the service sends browser notifications only.
5. The "I'm human" check has no phone version. While it is on, codes can't be asked for from the app.
6. Passkeys: a file on the website that names the app.

New members join on the website for now.

## Fold position on a real phone

Closed, open and turned come from the window's size. Where a *half*-folded phone bends comes from the phone itself, through `react-native-reserved-regions` (exactly 0.2.0, MIT, by App & Flow, first published September 2026, one maintainer; added with the owner's yes on Dec 28, 2026). It only reports positions; it has no install scripts and sends nothing anywhere.

- One file uses it: `src/state/bend.native.tsx`. To take it out, delete that file and run `npm uninstall react-native-reserved-regions`; every phone then counts as flat.
- `foldIn` in `src/core/layout.ts` decides what to do with the answer: at least 24 points clear beside a bend held like a book, 48 for one held like a laptop, and no split at all when a half would be too small to use.
- The phone answers only while it is half folded. A flat phone, open or closed, and one that can't fold give nothing and are laid out exactly as before. On iPhone it needs iOS 27.1 and an app built with that version's tools; on Android, 7 or later.
- Updating it: read the new version's code first, then run every check. It is young and may change.

## Checks

    npm run typecheck
    npm test                # layouts, switches, sample data
    npm run test:contract   # against the real data service, run on this machine; needs npm ci in community-app/cloudflare/data
    npm run check:sizes     # every screen at every size, and half folded, in Chromium; needs CHROMIUM set to its path

## Not checked

- Any real phone, simulator or emulator. The code bundles for iPhone and Android, the add-on is found and its connecting code is generated for both, and the native projects are created without error. Neither project has been compiled.
- The bend: that a real Duo or Fold reports it, how quickly, and how it looks in the hand. The tests use a pretend bend.
- On iPhone: the system's own menu, the safe edges, the keyboard, and the strip at the side of an open Duo.
- On Android: the back gesture, the keyboard, and the Fold's own window changes.
- Voice readers on a phone, and the keychain.
- iPad: turned off (`supportsTablet`) until the page tops have been seen there, because newer iPads draw the menu at the top.
- Live use against staging or production.

## Not in it yet

Events, notifications, search across everything, polls, video, more than one picture in a post, photos in messages, connection requests, saved items, member themes, and languages other than English. Where a post or message holds something the app can't show, it says so and points to the website.
