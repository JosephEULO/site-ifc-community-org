# BIMI logo (owner's choice: the free route, no certificate)

BIMI lets mail apps show the Collective's logo next to our emails. The owner chose the free route: a self-asserted
record with no certificate (no `a=`). DMARC is already `p=quarantine; pct=100` (the coordinator set it on Dec 14,
2026), and Brevo, Cloudflare Email and iCloud all DKIM-sign aligned with theindiefilmcollective.org.

## The logo

- **File:** `community-app/public/bimi/logo.svg`. It is the full clapper logo (`src/assets/brand/ifc-logo-clapper-original-gold.svg`, the same two paths) centred on a square near-black (`#0B0B0D`) tile.
  - The logo fills about 72% of the height, so the circle crop that mail apps use doesn't clip it.
- **Profile:** SVG Tiny Portable/Secure. It has:
  - `version="1.2"` and `baseProfile="tiny-ps"`;
  - one `<title>`;
  - a square `viewBox` and a solid background;
  - only paths, a rect and a group.

  It has no scripts, animation, images, text, fonts, external references or event attributes. It is 16,621 bytes, under the 32 KB limit.
- **URL:** `https://community.theindiefilmcollective.org/bimi/logo.svg`.
  - The community app (the `ifc-community-prod` Pages project) is served at community.theindiefilmcollective.org.
  - The main domain, theindiefilmcollective.org, is a different Pages project (`ifc-front-site`, in another repository), so the logo is not served there. BIMI allows the logo on any HTTPS host.
  - Vite copies `public/` into `dist/` unchanged, and Pages serves a file that exists before its single-page-app fallback. So the path answers with the file, over HTTPS, as `image/svg+xml`.
    - A path with no file behind it would get `index.html` (`text/html`) from the fallback.
  - `cloudflare/data/test/bimi-logo.test.mjs` serves the real `public/` folder through Cloudflare's local asset server, with the same single-page-app fallback. It checks that `/bimi/logo.svg` comes back as `image/svg+xml` with the file's bytes, while an app route still gets `index.html`.
  - To check it live: `curl -sI https://community.theindiefilmcollective.org/bimi/logo.svg` should show `content-type: image/svg+xml`.

## Validation

`python3 scripts/bimi/check_svg_tiny_ps.py public/bimi/logo.svg` checks the SVG Tiny PS rules. It is our own check of the rules in the BIMI Group's draft (draft-svg-tiny-ps-abrotman), not their RelaxNG schema. This environment's network blocks bimigroup.org, so the official `SVG_PS-latest.rnc` couldn't be fetched. Run the official schema or the BIMI Group's inspector once the file is live.

Output on Dec 14, 2026:

```
PASS size 16621 bytes, at most 32 KB
PASS no DOCTYPE or entity declarations
PASS the root is <svg> in the SVG namespace
PASS version="1.2"
PASS baseProfile="tiny-ps"
PASS no x or y on the root <svg>
PASS a square viewBox (0 0 1620 1620)
PASS exactly one non-empty <title> as a child of the root
PASS every element is in the SVG namespace
PASS only allowed elements (found not allowed: none)
PASS no event attributes (onload, onclick, ...)
PASS no external references (href only to #ids in the file)
PASS no url(...) pointing outside the file
PASS no javascript: or data: URIs
PASS a solid, opaque background covering the whole square
15/15 rules pass
```

`xmllint --noout` also reads it as well-formed XML. As a control, the original brand SVG fails 5 of the rules (no `version`/`baseProfile`, not square, no `<title>`, no background).

## The DNS record (added by the coordinator, Dec 14, 2026)

| Name | Type | Value |
|---|---|---|
| `default._bimi.theindiefilmcollective.org` | TXT | `v=BIMI1; l=https://community.theindiefilmcollective.org/bimi/logo.svg;` |

There is no `a=`, because there is no certificate. It went in after the ifc-community-prod deploy that ships this file (138eddd). Our mail goes out from support@ and hello@ on theindiefilmcollective.org, and the `default` selector covers both.

## What to expect

- **Gmail and Apple Mail** show BIMI logos only with a certificate (a VMC or CMC in `a=`), so on the free route they won't show ours.
- **Mail apps that accept self-asserted BIMI** (Yahoo and AOL among them, once a sender has enough volume and reputation, and some smaller providers) can show it.
- The record is harmless either way. Adding a certificate later is just adding `a=` to the same record.
