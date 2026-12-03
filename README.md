# ifc festivals site: static prototype

A clickable design prototype of the indie film collective online festival site
(festivals.theindiefilmcollective.org). Sample festivals, films and people only.
Nothing here is wired to a database, payments, FilmFreeway or email.

This branch holds only the prototype, not the community app, so it is not meant to be
merged or deployed as is.

## Open it

- `festivals-site/site/build/index.html` starts on the site map with every page.
- `home.html` (Festival Home) and `portal.html` (Filmmaker Portal) sit beside it and link back.

## Folders

- `festivals-site/site/src/` source: `build.py` builds `site/build/` (`python3 festivals-site/site/src/build.py`).
- `festivals-site/site/header-logo-mockup.html` header logo options A, B, C (no pick yet).
- `festivals-site/sketches/` Festival Home sketch versions (v1 to v10).
- `festivals-site/portal/` Filmmaker Portal sketch versions (v1 to v3).
- `festivals-site/laurels/` laurel generator (`ifc-laurel.js`), logo pieces and laurel sheets.
- `festivals-site/brand/` ifc logo files. Use them as they are; never redraw the logo.

Challenges lives on its own branches and in its own channel; it is not in this branch.
