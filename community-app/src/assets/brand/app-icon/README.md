# IFC app icons (ICON-001)

Made from `../ifc-logo-hero.webp` (the sidebar logo), used as is: centred on its visible edges, on the app's background `#0b0b0d`. Nothing redrawn. Owner's pick, Dec 29, 2026: B5 for Apple, with separate Android versions.

| File | Use | Logo height |
| --- | --- | --- |
| `ifc-app-icon-apple-1024.png` | Apple master (square, opaque, sRGB; iOS rounds the corners) | 77% |
| `ifc-app-icon-google-play-512.png` | Google Play listing (32-bit PNG, full square, opaque) | 75% |
| `public/apple-touch-icon.png` | iPhone home screen, 180x180, from the Apple master | 77% |
| `public/icons/ifc-icon-192.png`, `-512.png` | Web app manifest, purpose `any` | 75% |
| `public/icons/ifc-icon-maskable-192.png`, `-512.png` | Web app manifest, purpose `maskable` (Android crops these) | 64%, the largest size that keeps the whole logo inside the 40% circle; same look as the Play icon (owner, Dec 29: the Play version for Android circle and rounded) |

Guidelines checked Dec 29, 2026: Apple HIG App icons, Google Play icon design specifications, Android adaptive icons, web.dev maskable icons.

## Browser tab icon (FAV-002)

Joseph's own finished artwork, Dec 31, 2026: "tifc" with a red dot on a black square. Nothing redrawn; every size is his SVG scaled down.

| File | Use |
| --- | --- |
| `public/favicon.svg` | His file, byte for byte |
| `public/favicon.ico` | 16, 24, 32, 48, 64, 128 and 256 pixels |
| `public/favicon-16.png`, `-32.png`, `-48.png` | Browser tabs, bookmarks |
| `superadmin/public/` | The same files, plus `apple-touch-icon.png` at 180 (that site's home screen icon was the old "ifc" mark) |

When the picture changes, change `?v=` in `index.html` and `superadmin/index.html` too: browsers keep a tab icon by its address. The clapperboard icons above are a different picture and did not change.
