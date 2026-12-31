/**
 * The blank page after a release (RELEASE-001): index.html's recovery script notices that one of the site's files failed
 * to load, swaps the browser's wrong copy for a fresh one and loads the page again, without ever going round for ever.
 * The browser side of it (a real saved wrong copy) is in e2e/fresh-files.spec.ts.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const page = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8');
// Slice by index, not a regex, as in themeBoot.test.ts.
const at = page.lastIndexOf('<script>', page.indexOf('ifcRecoverFiles'));
const script = page.slice(at + '<script>'.length, page.indexOf('</script>', at));

const ORIGIN = 'https://community.example';
const MAIN = `${ORIGIN}/assets/index-1.js`;
const LABELS = `${ORIGIN}/assets/labels-1.js`;
const LAZY = `${ORIGIN}/assets/es-1.js`; // opened later, with no tag in the page
const STYLE = `${ORIGIN}/assets/index-1.css`;
type Answer = { type: string; ok?: boolean };
const js: Answer = { type: 'application/javascript' };
const css: Answer = { type: 'text/css; charset=utf-8' };
const html: Answer = { type: 'text/html; charset=utf-8' };

let listeners: Array<(e: Event) => void> = [];
let store: Map<string, string>;

/** Runs the script as a page load would. `held` is what the browser has saved, `site` what the site answers now. */
function load({ held = {}, site = {}, languages = ['en-US'], storage = true, parsed = true, online = true, past = [] }: {
  held?: Record<string, Answer>; site?: Record<string, Answer>; languages?: string[]; storage?: boolean; parsed?: boolean; online?: boolean; past?: string[];
} = {}) {
  document.head.innerHTML = '';
  document.body.innerHTML = '<div id="root"></div>';
  const tag = (name: 'script' | 'link', attrs: Record<string, string>) => {
    const el = document.createElement(name);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    if (name === 'script') el.setAttribute('type', 'text/plain'); // never fetched by the test page
    document.head.append(el);
    return el;
  };
  const main = tag('script', { src: MAIN });
  tag('link', { rel: 'modulepreload', href: LABELS });
  const style = tag('link', { rel: 'stylesheet', href: STYLE });
  const font = tag('link', { rel: 'stylesheet', href: 'https://fonts.example/css2' });
  const reload = vi.fn();
  const asked: string[] = [];
  const saved = { ...held };
  const fetchFile = vi.fn(async (url: string, init: { cache: string }) => {
    asked.push(`${init.cache} ${url.slice(ORIGIN.length)}`);
    const answer = (init.cache === 'force-cache' && saved[url]) || site[url] || (url.endsWith('.css') ? css : js);
    // Like a browser: a fresh copy is kept only once it has been read to the end.
    const keep = async () => { if (init.cache === 'reload') saved[url] = answer; return new ArrayBuffer(0); };
    return { ok: answer.ok ?? true, headers: { get: () => answer.type }, arrayBuffer: keep };
  });
  const performance = { getEntriesByType: () => past.map((name) => ({ name })) };
  const win = {
    performance,
    // A file's failure doesn't bubble: only a capturing listener hears it.
    addEventListener: (type: string, fn: (e: Event) => void, capture?: boolean) => { if (type === 'error' && capture === true) listeners.push(fn); },
  } as unknown as Window;
  const blocked = () => { throw new Error('blocked'); };
  const session = storage
    ? { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) }
    : { getItem: blocked, setItem: blocked };
  if (!parsed) vi.spyOn(document, 'readyState', 'get').mockReturnValue('loading');
  new Function('window', 'location', 'sessionStorage', 'navigator', 'performance', 'fetch', script)(win, { origin: ORIGIN, reload }, session, { languages, onLine: online }, performance, fetchFile);
  const fail = (el: Element) => { for (const fn of listeners) fn({ target: el } as unknown as Event); };
  return { win, main, style, font, reload, asked, saved, fail };
}
const box = () => document.getElementById('ifc-fresh-files');
const settle = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => { vi.useFakeTimers(); listeners = []; store = new Map(); window.localStorage.clear(); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); document.head.innerHTML = ''; document.body.innerHTML = ''; });

describe('recovering from a file that failed to load', () => {
  it('runs before the app and before any of the site’s files', () => {
    expect(at).toBeGreaterThan(0);
    expect(page.indexOf('ifcRecoverFiles')).toBeLessThan(page.indexOf('src="/src/main.tsx"'));
  });

  it('replaces only the wrong saved copy, says so meanwhile, then loads the page again once', async () => {
    const t = load({ held: { [LABELS]: html } });
    t.fail(t.main);
    t.fail(t.main);
    expect(box()?.textContent).toBe('Getting the newest version of the site…');
    await settle();
    expect(t.asked.filter((a) => a.startsWith('reload'))).toEqual(['reload /assets/labels-1.js']);
    expect(t.saved[LABELS]).toBe(js);
    expect(t.reload).toHaveBeenCalledTimes(1);
  });

  it('waits longer each time, asking again only for the wrong file, then stops with a button that still works', async () => {
    const bad = { site: { [LABELS]: html } };
    for (const wait of [0, 4_000, 10_000, 20_000]) {
      listeners = [];
      const t = load(bad);
      t.fail(t.main);
      if (wait) { await settle(wait - 1); expect(t.asked).toEqual([]); }
      await settle(1);
      expect(t.reload).toHaveBeenCalledTimes(1);
      expect(t.asked.filter((a) => a.startsWith('reload'))).toEqual(['reload /assets/labels-1.js']);
    }
    listeners = [];
    const t = load(bad);
    t.fail(t.main);
    await settle(60_000);
    expect(t.reload).not.toHaveBeenCalled();
    expect(box()?.textContent).toContain('The page did not load.');
    expect(document.activeElement).toBe(box()!.querySelector('button'));
    box()!.querySelector('button')!.click();
    await settle();
    expect(t.asked).toEqual(['reload /assets/index-1.js', 'reload /assets/labels-1.js', 'reload /assets/index-1.css']);
    expect(t.reload).toHaveBeenCalledTimes(1);
  });

  it('counts afresh after ten quiet minutes', async () => {
    store.set('ifc-fresh-files', JSON.stringify({ n: 4, t: Date.now() - 600_001 }));
    const t = load();
    t.fail(t.main);
    await settle();
    expect(t.reload).toHaveBeenCalledTimes(1);
  });

  it('never reloads by itself when the browser blocks storage', async () => {
    const t = load({ storage: false });
    t.fail(t.main);
    await settle(60_000);
    expect(t.reload).not.toHaveBeenCalled();
    expect(box()?.querySelector('button')?.textContent).toBe('Try again');
  });

  it('offers the button at once when the phone is offline, instead of the browser’s own error page', async () => {
    const t = load({ online: false });
    t.fail(t.main);
    await settle(60_000);
    expect(t.reload).not.toHaveBeenCalled();
    expect(box()?.querySelector('button')).not.toBeNull();
  });

  it('with the app running, replaces a later file that has no tag, at once, and never leaves the app covered', async () => {
    store.set('ifc-fresh-files', JSON.stringify({ n: 4, t: Date.now() })); // the start-up tries are used up
    for (const how of ['named', 'seen'] as const) {
      const t = load({ held: { [LAZY]: html }, past: how === 'seen' ? [LAZY, `${ORIGIN}/api/x`, `${ORIGIN}/assets/logo.webp`] : [] });
      document.getElementById('root')!.append('app');
      t.win.ifcRecoverFiles!(how === 'named' ? LAZY : undefined);
      await settle();
      expect(t.asked.filter((a) => a.startsWith('reload'))).toEqual(['reload /assets/es-1.js']);
      expect(t.asked.some((a) => a.includes('logo') || a.includes('/api/'))).toBe(false);
      expect(t.saved[LAZY]).toBe(js);
      expect(box()?.querySelector('button')).toBeNull();
      expect(t.reload).toHaveBeenCalledTimes(1);
    }
  });

  it('leaves the app uncovered when it came up with only its style missing, and can still repair a later file', async () => {
    store.set('ifc-fresh-files', JSON.stringify({ n: 4, t: Date.now() }));
    const t = load();
    t.fail(t.style);
    document.getElementById('root')!.append('app');
    await settle(60_000);
    expect(box()).toBeNull();
    expect(t.reload).not.toHaveBeenCalled();
    t.win.ifcRecoverFiles!(LAZY);
    await settle();
    expect(t.reload).toHaveBeenCalledTimes(1);
  });

  it.each(['{"n":"x","t":9e15}', '{}', '[]', '7', 'not json'])('never goes round for ever on a spoilt count: %s', async (spoilt) => {
    store.set('ifc-fresh-files', spoilt);
    let reloads = 0;
    for (let i = 0; i < 12; i++) {
      listeners = [];
      const t = load({ site: { [LABELS]: html } });
      t.fail(t.main);
      await settle(21_000);
      reloads += t.reload.mock.calls.length;
    }
    expect(reloads).toBeLessThanOrEqual(4);
    expect(box()?.querySelector('button')).not.toBeNull();
  });

  it('does not hang when the site never answers', async () => {
    const slow = load();
    vi.spyOn(Promise, 'all').mockReturnValue(new Promise(() => {}) as never);
    slow.fail(slow.main);
    await settle(14_999);
    expect(slow.reload).not.toHaveBeenCalled();
    await settle(1);
    expect(slow.reload).toHaveBeenCalledTimes(1);
  });

  it('acts on the site’s own style file, and leaves other sites’ files and a running app alone', async () => {
    const t = load();
    t.fail(t.font);
    t.fail(document.body);
    document.getElementById('root')!.append('app');
    t.fail(t.main);
    await settle();
    expect(box()).toBeNull();
    expect(t.reload).not.toHaveBeenCalled();
    document.getElementById('root')!.textContent = '';
    t.fail(t.style);
    await settle();
    expect(t.reload).toHaveBeenCalledTimes(1);
  });

  it('waits for the page to be read when a file fails very early', async () => {
    const t = load({ parsed: false });
    t.fail(t.style);
    await settle();
    expect(box()).toBeNull();
    document.dispatchEvent(new Event('DOMContentLoaded'));
    await settle();
    expect(t.reload).toHaveBeenCalledTimes(1);
  });

  it.each([
    [['es-MX'], null, 'es', 'Cargando la versión más reciente del sitio…'],
    [['fr-CA', 'en'], null, 'fr', 'Chargement de la dernière version du site…'],
    [['en-US'], 'pt', 'pt', 'Carregando a versão mais recente do site…'],
    [['ja-JP'], null, 'en', 'Getting the newest version of the site…'], // Japanese starts switched off
    [['en-US'], 'fa', 'fa', 'در حال دریافت تازه‌ترین نسخهٔ سایت…'],
    [['en-US'], 'zh', 'zh-Hans', '正在获取网站的最新版本…'],
    [['en-US'], 'tl', 'fil', 'Kinukuha ang pinakabagong bersyon ng site…'],
  ])('speaks the member’s language: %s, picked %s', (languages, picked, code, words) => {
    if (picked) window.localStorage.setItem('ifc-language', picked);
    const t = load({ languages });
    t.fail(t.main);
    expect(box()?.lang).toBe(code);
    expect(box()?.dir).toBe(code === 'fa' ? 'rtl' : 'ltr');
    expect(box()?.textContent).toBe(words);
  });
});
