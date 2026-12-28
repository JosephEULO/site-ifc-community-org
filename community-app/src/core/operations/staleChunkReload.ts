/**
 * After a new version of the site goes live, a tab that was already open still asks for the old version's page files,
 * which are gone, so opening another page showed the "Something went wrong" screen (Joey, Nov 28, on Challenges right
 * after a deploy). Vite tells us with the `vite:preloadError` event: reload once to pick up the new version instead.
 * The guard stops a reload loop if the file is missing for some other reason; the error screen shows then, as before.
 *
 * A plain reload keeps a wrong copy the browser saved during a release (RELEASE-001), so the page's own recovery in
 * index.html does the reload: it asks for the files again first and says what is happening meanwhile.
 */
const KEY = 'ifc-stale-chunk-reload';
const WINDOW_MS = 60_000;

declare global {
  interface Window {
    /** Set by the recovery script in index.html. */
    ifcRecoverFiles?: (failed?: string) => void;
  }
}

export function installStaleChunkReload(win: Window = window, now: () => number = Date.now) {
  win.addEventListener('vite:preloadError', (event) => {
    let last = 0;
    try { last = Number(win.sessionStorage.getItem(KEY)) || 0; } catch { return; } // storage blocked: no guard, no reload
    if (now() - last < WINDOW_MS) return;
    try { win.sessionStorage.setItem(KEY, String(now())); } catch { return; } // no guard, no reload: the error screen shows, as before
    event.preventDefault();
    // Chrome and Firefox end the message with the file's address; Safari doesn't, and the recovery then goes by what it saw loaded.
    if (win.ifcRecoverFiles) win.ifcRecoverFiles(/https?:\/\/\S+$/.exec(String((event as Event & { payload?: Error }).payload?.message ?? ''))?.[0]);
    else win.location.reload();
  });
}
