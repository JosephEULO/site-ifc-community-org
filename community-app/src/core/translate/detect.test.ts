/**
 * The app's language detector (detect.ts) against the data service's (cloudflare/data/src/rules/content.js, detectLang),
 * which has its own tests of the answers: the two must always say the same (LANG-015, LANG-016).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS module from the data service
import * as worker from '../../../cloudflare/data/src/rules/content.js';
import samples from '../../../cloudflare/data/test/fixtures/language-samples.json';
import { detectLanguage } from './detect';

const detectLang = (worker as { detectLang: (text: string) => string | null }).detectLang;
const words = (x: unknown): string[] => (typeof x === 'string' ? [x] : Object.values(x as object).flatMap(words));

describe('which language a text is in', () => {
  it('answers as the data service does, for every sample post and the site’s own wording in every language', () => {
    const texts = Object.entries(samples).flatMap(([k, v]) => (k === 'about' ? [] : (v as string[])));
    for (const lang of readdirSync('src/locales', { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== 'review')) {
      for (const ns of ['feed', 'community', 'collab', 'lab', 'insight']) {
        try { texts.push(...words(JSON.parse(readFileSync(`src/locales/${lang.name}/${ns}.json`, 'utf8')))); } catch { /* that language doesn't have this file yet */ }
      }
    }
    expect(texts.length).toBeGreaterThan(1000);
    expect(texts.filter((t) => detectLanguage(t) !== detectLang(t))).toEqual([]);
  });

  it('knows a post in each of the sixteen languages, and says so when it can’t tell', () => {
    for (const [lang, posts] of Object.entries(samples)) {
      if (lang !== 'about' && lang !== 'null') expect(detectLanguage((posts as string[])[0]), lang).toBe(lang);
    }
    for (const text of ['', 'ok!', 'Wow 🎬', null, undefined]) expect(detectLanguage(text)).toBeNull();
  });
});
