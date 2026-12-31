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
