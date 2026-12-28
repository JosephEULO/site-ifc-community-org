import { create } from 'zustand';

/**
 * Report a Bug (Joey, 2026-11-28): what the form adds for the member, so the team can find the problem without asking.
 * Only the page's address (never its ?query or #part, which can hold codes), a short browser and device line and the
 * site version. Never a password, a card number or anything the member typed elsewhere.
 */

/** Addresses whose last part is a private link: kept out of the report. */
const PRIVATE_LINKS = [/^\/invite\/[^/]+/, /^\/r\/[^/]+/];

/** The page as the team should see it: the path only, with private links hidden ("/invite/…"). */
export function safePagePath(pathname: string): string {
  let path = pathname.split(/[?#]/)[0] || '/';
  for (const re of PRIVATE_LINKS) path = path.replace(re, (m) => `${m.slice(0, m.lastIndexOf('/') + 1)}…`);
  return path.slice(0, 250);
}

/** "Chrome 131 on macOS", from the browser's own description; falls back to a shortened copy of it. */
export function describeBrowser(ua: string): string {
  const browser =
    /Edg\/(\d+)/.exec(ua) ? `Edge ${/Edg\/(\d+)/.exec(ua)![1]}`
      : /OPR\/(\d+)/.exec(ua) ? `Opera ${/OPR\/(\d+)/.exec(ua)![1]}`
        : /SamsungBrowser\/(\d+)/.exec(ua) ? `Samsung Internet ${/SamsungBrowser\/(\d+)/.exec(ua)![1]}`
          : /Firefox\/(\d+)/.exec(ua) ? `Firefox ${/Firefox\/(\d+)/.exec(ua)![1]}`
            : /CriOS\/(\d+)/.exec(ua) ? `Chrome ${/CriOS\/(\d+)/.exec(ua)![1]}`
              : /Chrome\/(\d+)/.exec(ua) ? `Chrome ${/Chrome\/(\d+)/.exec(ua)![1]}`
                : /Version\/(\d+).*Safari/.exec(ua) ? `Safari ${/Version\/(\d+).*Safari/.exec(ua)![1]}`
                  : '';
  const os =
    /iPhone|iPod/.test(ua) ? 'iPhone'
      : /iPad/.test(ua) ? 'iPad'
        : /Android/.test(ua) ? 'Android'
          : /Windows/.test(ua) ? 'Windows'
            : /Mac OS X|Macintosh/.test(ua) ? 'macOS'
              : /CrOS/.test(ua) ? 'ChromeOS'
                : /Linux/.test(ua) ? 'Linux'
                  : '';
  if (browser && os) return `${browser} on ${os}`;
  return (browser || os || ua.trim()).slice(0, 120);
}

/** The device line saved with the report: browser, screen size and site version, under the 300 characters it allows. */
export function deviceLine(ua: string, width: number, height: number, info: { env: string; version: string; commit: string }): string {
  const screen = width > 0 && height > 0 ? `${width}×${height}` : '';
  const version = [info.env, info.version && `v${info.version}`, info.commit].filter(Boolean).join(' ');
  return [describeBrowser(ua), screen, version && `site ${version}`].filter(Boolean).join(' · ').slice(0, 300);
}

/** "What I expected: …", saved with the report's steps so the team sees it under the report. */
export function stepsWithExpected(expected: string): string {
  const e = expected.trim();
  return e ? `What I expected: ${e}`.slice(0, 2000) : '';
}

/** The last page the member was on before opening Report a Bug (this tab only; nothing is stored). Empty if they came straight to it. */
export const useLastPage = create<{ path: string; remember: (path: string) => void }>((set) => ({
  path: '',
  remember: (path) => set({ path: safePagePath(path) }),
}));
