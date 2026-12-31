/**
 * Piece 9 of the move to Cloudflare (App-Switch-Map.md): the site's languages, each member's language and automatic
 * translation, against a stand-in data service, shaped as supabaseLanguages.ts and supabaseTranslate.ts did.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chooseLanguage } from './choose';
import * as cf from './cloudflareLanguages';
import { translateBatch } from '../translate/cloudflareTranslate';
import { setSessionToken } from '../api/cloudflareClient';
import type { Viewer } from '../types';

type Answer = { status?: number; body: unknown };
let calls: { url: string; method: string; body: unknown }[] = [];
let script: Record<string, Answer> = {};
const me = { member: { id: 'p1', platformRole: 'super_admin' }, spaceIds: [], labApplication: 'not_applied' } as unknown as Viewer;

beforeEach(() => {
  vi.stubEnv('VITE_DATA_URL', 'https://api.test');
  calls = [];
  script = {};
  setSessionToken('A'.repeat(43));
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    const path = url.replace('https://api.test', '');
    const method = init.method ?? 'GET';
    calls.push({ url: path, method, body: init.body ? JSON.parse(String(init.body)) : undefined });
    const key = Object.keys(script).sort((a, b) => b.length - a.length).find((k) => `${method} ${path}`.startsWith(k));
    const a = key ? script[key]! : { status: 404, body: { error: 'not_found' } };
    return new Response(JSON.stringify(a.body), { status: a.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); setSessionToken(null); });

const refusal = (words: string): Answer => ({ status: 400, body: { error: 'refused', errors: [words] } });
const config = { module: true, languages: ['en', 'es'], autoTranslate: true, translateOn: true };

describe('languages', () => {
  it('reads the site’s languages, English only when they can’t be read', async () => {
    script['GET /languages/config'] = { body: config };
    expect(await cf.getLanguageConfig()).toEqual(config);
    script['GET /languages/config'] = { status: 500, body: { error: 'server_error' } };
    expect(await cf.getLanguageConfig()).toEqual({ module: false, languages: ['en'], autoTranslate: false, translateOn: false });
  });

  it('saves the site’s languages and a member’s own, passing refusals through as one sentence', async () => {
    script['POST /languages/settings'] = refusal('Only the Super Admin can change the site\'s languages.');
    expect(await cf.setLanguageSettings(me, ['es'], true)).toEqual({ ok: false, error: 'Only the Super Admin can change the site\'s languages.' });
    script['POST /languages/settings'] = { body: config };
    expect(await cf.setLanguageSettings(me, ['es'], true)).toEqual({ ok: true, value: config });
    expect(calls.at(-1)!.body).toEqual({ enabled: ['es'], translate: true });

    script['GET /languages/mine'] = { body: null };
    expect(await cf.getMyLanguage(me)).toBeNull();
    script['GET /languages/mine'] = { body: { language: 'es', autoTranslate: false } };
    expect(await cf.getMyLanguage(me)).toEqual({ language: 'es', autoTranslate: false });
    script['POST /languages/mine'] = refusal('That language isn\'t offered on the site.');
    expect(await cf.setMyLanguage(me, 'de')).toEqual({ ok: false, error: 'That language isn\'t offered on the site.' });
    expect(calls.at(-1)!.body).toEqual({ lang: 'de', auto: null });
    script['POST /languages/mine'] = { body: { language: null, autoTranslate: true } };
    expect(await cf.setMyLanguage(me, null, true)).toEqual({ ok: true, value: { language: null, autoTranslate: true } });
    expect(calls.at(-1)!.body).toEqual({ lang: null, auto: true });
  });

  it('takes all sixteen languages as they come, and shows a chapter site’s own language only while it’s switched on (LANG-015, LANG-016)', async () => {
    const languages = ['ar', 'de', 'en', 'es', 'fa', 'fr', 'hi', 'it', 'ja', 'ko', 'pt', 'ru', 'th', 'tl', 'vi', 'zh'];
    script['POST /languages/settings'] = { body: { ...config, languages } };
    expect(await cf.setLanguageSettings(me, languages, true)).toEqual({ ok: true, value: { ...config, languages } });
    expect(calls.at(-1)!.body).toEqual({ enabled: languages, translate: true });
    expect(chooseLanguage({ module: true, offered: languages, site: 'th', browser: ['en-US'] })).toBe('th');
    const offered = ['en', 'es', 'fr', 'pt'];
    expect(chooseLanguage({ module: true, offered, site: 'th', browser: ['th-TH'] })).toBe('en');
    expect(chooseLanguage({ module: true, offered, site: 'th', browser: ['fr-FR'] })).toBe('fr');
    expect(chooseLanguage({ module: false, offered: languages, site: 'th' })).toBe('en');
  });

  it('reads today’s translation usage for the Super Admin, null otherwise', async () => {
    script['GET /languages/usage'] = { body: { tokens: 10, cap: 300000, memberCap: 20000, translations: 1, refused: 0, failures: 0, saved: 4 } };
    expect(await cf.getTranslationUsage()).toMatchObject({ tokens: 10, saved: 4 });
    script['GET /languages/usage'] = refusal('Only the Super Admin can see this.');
    expect(await cf.getTranslationUsage()).toBeNull();
  });
});

describe('translation', () => {
  it('asks once for a batch, and answers unavailable when the data service can’t', async () => {
    const items = [{ kind: 'post' as const, id: 'x1', field: 'body' }, { kind: 'comment' as const, id: 'x2', field: 'body' }];
    script['POST /translate'] = { body: { items: [{ ...items[0], status: 'ok', text: 'Hola', from: 'en' }, { ...items[1], status: 'same', from: 'es' }] } };
    expect(await translateBatch(items, 'es')).toEqual([{ ...items[0], status: 'ok', text: 'Hola', from: 'en' }, { ...items[1], status: 'same', from: 'es' }]);
    expect(calls.at(-1)).toEqual({ url: '/translate', method: 'POST', body: { to: 'es', items } });
    script['POST /translate'] = { status: 400, body: { error: 'Send a language and 1 to 20 items.' } };
    expect(await translateBatch(items, 'es')).toEqual(items.map((i) => ({ ...i, status: 'unavailable' })));
    // A visitor goes through the same call (the data service answers saved copies only).
    setSessionToken(null);
    script['POST /translate'] = { body: { items: [{ ...items[0], status: 'unavailable' }] } };
    expect(await translateBatch([items[0]!], 'es')).toEqual([{ ...items[0], status: 'unavailable' }]);
  });
});
