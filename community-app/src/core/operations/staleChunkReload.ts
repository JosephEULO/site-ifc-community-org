/**
 * After a new version of the site goes live, a tab that was already open still asks for the old version's page files,
 * which are gone, so opening another page showed the "Something went wrong" screen (Joey, Nov 28, on Challenges right
 * after a deploy). Vite tells us with the `vite:preloadError` event: reload once to pick up the new version instead.
 * The guard stops a reload loop if the file is missing for some other reason; the error screen shows then, as before.
 */
const KEY = 'ifc-stale-chunk-reload';
const WINDOW_MS = 60_000;

export function installStaleChunkReload(win: Window = window, now: () => number = Date.now) {
  win.addEventListener('vite:preloadError', (event) => {
    let last = 0;
    try { last = Number(win.sessionStorage.getItem(KEY)) || 0; } catch { return; } // storage blocked: no guard, no reload
    if (now() - last < WINDOW_MS) return;
    try { win.sessionStorage.setItem(KEY, String(now())); } catch { return; } // no guard, no reload: the error screen shows, as before
    event.preventDefault();
    win.location.reload();
  });
}
