import { describe, expect, it, vi } from 'vitest';
import { installStaleChunkReload } from './staleChunkReload';

function fakeWindow() {
  const target = new EventTarget();
  const store = new Map<string, string>();
  const reload = vi.fn();
  const win = Object.assign(target, {
    sessionStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) },
    location: { reload },
  }) as unknown as Window;
  return { win, reload };
}

describe('reload once when a page file from an older version is gone', () => {
  it('reloads on the first failure and not again within a minute', () => {
    const { win, reload } = fakeWindow();
    let t = 1_000_000;
    installStaleChunkReload(win, () => t);
    const first = new Event('vite:preloadError', { cancelable: true });
    win.dispatchEvent(first);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(first.defaultPrevented).toBe(true);
    t += 5_000;
    const second = new Event('vite:preloadError', { cancelable: true });
    win.dispatchEvent(second);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(second.defaultPrevented).toBe(false);
    t += 120_000;
    win.dispatchEvent(new Event('vite:preloadError', { cancelable: true }));
    expect(reload).toHaveBeenCalledTimes(2);
  });
  it('hands the reload to the page’s own recovery when it is there, so a wrong saved copy is replaced first', () => {
    const { win, reload } = fakeWindow();
    const recover = vi.fn();
    win.ifcRecoverFiles = recover;
    installStaleChunkReload(win, () => 1_000_000);
    const failed = 'https://community.example/assets/es-1.js';
    win.dispatchEvent(Object.assign(new Event('vite:preloadError', { cancelable: true }), { payload: new TypeError(`Failed to fetch dynamically imported module: ${failed}`) }));
    win.dispatchEvent(new Event('vite:preloadError', { cancelable: true }));
    expect(recover).toHaveBeenCalledTimes(1);
    expect(recover).toHaveBeenCalledWith(failed);
    expect(reload).not.toHaveBeenCalled();
  });
  it('does not reload when the browser blocks storage, so a missing file can never loop', () => {
    const target = new EventTarget();
    const reload = vi.fn();
    const blocked = () => { throw new Error('blocked'); };
    const win = Object.assign(target, { sessionStorage: { getItem: blocked, setItem: blocked }, location: { reload } }) as unknown as Window;
    installStaleChunkReload(win, () => 1_000_000);
    const event = new Event('vite:preloadError', { cancelable: true });
    win.dispatchEvent(event);
    win.dispatchEvent(new Event('vite:preloadError', { cancelable: true }));
    expect(reload).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });
});
