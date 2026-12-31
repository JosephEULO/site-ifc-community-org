/**
 * The site's sixteen languages (LANG-015, LANG-016): each folder's _meta.json, which ones start switched on, which one a browser
 * gets, the page's lang, direction and letters, and counts, dates and "5 min ago" in each. Whether every word is there
 * is the languages check's job (src/test/i18n.test.ts).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getLanguageConfig, setLanguageSettings } from '@/core/languages';
import { buildViewer } from '@/core/api/mockApi';
import { DEFAULT_LANGUAGE, fmtAgo, fmtDate, fmtList, fmtMoney, fmtNumber, fmtTime, i18next, LANGUAGE_CODES, LANGUAGES, loadLanguage, matchBrowserLanguage, showLanguage, STARTING_LANGUAGES, t } from '.';
import { scriptFontUrl } from './fonts';

const ALL = ['ar', 'de', 'en', 'es', 'fa', 'fr', 'hi', 'it', 'ja', 'ko', 'pt', 'ru', 'th', 'tl', 'vi', 'zh'];
const fontLinks = () => [...document.head.querySelectorAll<HTMLLinkElement>('link[data-script-font]')];

beforeEach(() => fontLinks().forEach((l) => l.remove()));
afterEach(() => showLanguage(DEFAULT_LANGUAGE));

describe('the languages', () => {
  it('are the sixteen, English first', () => {
    expect(LANGUAGE_CODES[0]).toBe('en');
    expect([...LANGUAGE_CODES].sort()).toEqual(ALL);
  });

  it.each(LANGUAGES.map((l) => [l.code, l] as const))('%s has its names, its direction and locales the browser knows', (code, l) => {
    expect(l.name.trim()).not.toBe('');
    expect(l.native.trim()).not.toBe('');
    expect(l.dir).toBe(['ar', 'fa'].includes(code) ? 'rtl' : 'ltr');
    expect(Intl.DateTimeFormat.supportedLocalesOf(l.intl)).toHaveLength(1);
    expect(Intl.PluralRules.supportedLocalesOf(l.intl)).toHaveLength(1);
    // The page's lang is a language tag in its usual form, and the same language as the folder.
    const tag = l.tag ?? code;
    expect(Intl.getCanonicalLocales(tag)).toEqual([tag]);
    expect(new Intl.Locale(tag).language).toBe(new Intl.Locale(Intl.getCanonicalLocales(code)[0]!).language);
    // i18next picks plural forms by the folder's code, the languages check by the locale: they must agree.
    const [byCode, byLocale] = [new Intl.PluralRules(code), new Intl.PluralRules(l.intl)];
    for (let n = 0; n <= 200; n++) expect(byCode.select(n), `${code} ${n}`).toBe(byLocale.select(n));
  });

  it('no two share a name', () => {
    expect(new Set(LANGUAGES.map((l) => l.native)).size).toBe(LANGUAGES.length);
    expect(new Set(LANGUAGES.map((l) => l.name)).size).toBe(LANGUAGES.length);
  });
});

describe('which languages are offered', () => {
  it('the original four until a Super Admin turns others on; English can’t be turned off', async () => {
    expect(STARTING_LANGUAGES).toEqual(['en', 'es', 'fr', 'pt']);
    expect((await getLanguageConfig()).languages).toEqual(['en', 'es', 'fr', 'pt']);
    expect(await setLanguageSettings(buildViewer('m-maya'), ['ar'], true)).toMatchObject({ ok: false });
    expect((await getLanguageConfig()).languages).toEqual(['en', 'es', 'fr', 'pt']);
    expect(await setLanguageSettings(buildViewer('m-joseph'), ['es', 'ar', 'th'], true)).toMatchObject({ ok: true });
    expect((await getLanguageConfig()).languages).toEqual(['en', 'ar', 'es', 'th']);
  });

  it('a browser gets its language under any of its names, and only when it is switched on', () => {
    for (const [asked, code] of [['fil-PH', 'tl'], ['tl', 'tl'], ['zh-CN', 'zh'], ['zh-Hans', 'zh'], ['zh-TW', 'zh'], ['cmn-Hans-CN', 'zh'], ['de-AT', 'de'], ['ar-EG', 'ar'], ['fa-IR', 'fa'], ['fa', 'fa'], ['th-TH', 'th'], ['pt_BR', 'pt'], ['es-419', 'es']] as const) {
      expect(matchBrowserLanguage([asked], ALL), asked).toBe(code);
      expect(matchBrowserLanguage([asked], ['en']), `${asked} switched off`).toBeNull();
    }
    expect(matchBrowserLanguage(['de-DE', 'pt-BR'], STARTING_LANGUAGES)).toBe('pt');
    expect(matchBrowserLanguage(['xx', 'ar'], STARTING_LANGUAGES)).toBeNull();
  });
});

describe('showing a language', () => {
  it.each([['ar', 'حفظ'], ['fa', 'ذخیره']])('%s turns the page right-to-left, and going back to English turns it round again', async (code, save) => {
    expect(await showLanguage(code)).toBe(code);
    expect(document.documentElement).toHaveAttribute('lang', code);
    expect(document.documentElement).toHaveAttribute('dir', 'rtl');
    expect(t('common:save')).toBe(save);
    await showLanguage('en');
    expect(document.documentElement).toHaveAttribute('lang', 'en');
    expect(document.documentElement).toHaveAttribute('dir', 'ltr');
    expect(t('common:save')).toBe('Save');
  });

  it.each(LANGUAGES.map((l) => [l.code, { zh: 'zh-Hans', tl: 'fil' }[l.code] ?? l.code] as const))('%s sets the page’s lang to %s and adds its letters once, only if the site’s own fonts lack them', async (code, tag) => {
    await showLanguage(code);
    expect(document.documentElement).toHaveAttribute('lang', tag);
    await showLanguage('en');
    await showLanguage(code);
    const needs = ['ar', 'fa', 'hi', 'ja', 'ko', 'th', 'zh'].includes(code);
    expect(scriptFontUrl(code) !== null).toBe(needs);
    expect(fontLinks().map((l) => [l.dataset.scriptFont, l.getAttribute('href')])).toEqual(needs ? [[code, scriptFontUrl(code)]] : []);
  });
});

/** The plural form each number takes. A language with one form isn't listed: every number is `other` there. */
const PLURALS: Record<string, Record<number, string>> = {
  en: { 0: 'other', 1: 'one', 2: 'other' },
  es: { 0: 'other', 1: 'one', 2: 'other' },
  fr: { 0: 'one', 1: 'one', 2: 'other' },
  pt: { 0: 'one', 1: 'one', 2: 'other' },
  it: { 0: 'other', 1: 'one', 2: 'other' },
  de: { 0: 'other', 1: 'one', 2: 'other' },
  hi: { 0: 'one', 1: 'one', 2: 'other' },
  fa: { 0: 'one', 1: 'one', 2: 'other' },
  tl: { 1: 'one', 2: 'one', 3: 'one', 4: 'other', 5: 'one', 6: 'other', 9: 'other', 10: 'one', 14: 'other' },
  ru: { 0: 'many', 1: 'one', 2: 'few', 5: 'many', 11: 'many', 21: 'one', 22: 'few' },
  ar: { 0: 'zero', 1: 'one', 2: 'two', 3: 'few', 11: 'many', 100: 'other' },
};

describe('counts', () => {
  it.each([...LANGUAGE_CODES])('%s: "2 comments" takes the right form for each number, in its own words', async (code) => {
    await loadLanguage(code);
    const say = i18next.getFixedT(code, 'feed');
    for (const [n, form] of Object.entries(PLURALS[code] ?? { 0: 'other', 1: 'other', 2: 'other', 21: 'other' })) {
      const words = i18next.getResource(code, 'feed', `PostCard.comments_${form}`) as string | undefined;
      expect(words, `${code} has comments_${form}`).toBeTruthy();
      const shown = say('PostCard.comments', { count: Number(n) });
      expect(shown, `${code} ${n}`).toBe(words!.replace('{{count}}', n));
      // The number is always there, except where Arabic says it with the noun (0, 1 and 2).
      if (!(code === 'ar' && Number(n) <= 2)) expect(shown).toContain(n);
    }
  });
});

describe('dates and numbers', () => {
  const noon = '2026-11-16T12:00:00';

  it.each([...LANGUAGE_CODES])('%s: this year is 2026, in the digits everyone on the site uses', async (code) => {
    await showLanguage(code);
    const shown = [fmtDate(noon), fmtDate(noon, { month: 'long', day: 'numeric', year: 'numeric' }), fmtTime(noon), fmtNumber(1234567), fmtMoney(25)];
    expect(shown[0]).toContain('2026');
    expect(shown[0]).toContain('16');
    expect(shown[4]).toContain('25');
    expect(shown[4]).toMatch(/\$|USD/); // Italian writes "25,00 USD"
    // Arabic-Indic, Thai and Devanagari digits never mix with the 0-9 in translated words ("300,000 tokens").
    for (const s of shown) expect(s).not.toMatch(/[\u0660-\u0669\u06f0-\u06f9\u0e50-\u0e59\u0966-\u096f]/);
  });

  it('Thai counts years as the rest of the site does (2026, not 2569), and Arabic and Persian use the Gregorian months', async () => {
    await showLanguage('th');
    expect(fmtDate(noon)).toBe('16 พ.ย. 2026');
    expect(fmtNumber(1234.5)).toBe('1,234.5');
    await showLanguage('ar');
    expect(fmtDate(noon)).toMatch(/^16 نوفمبر 2026$/);
    expect(fmtNumber(1234.5)).toBe('1,234.5');
    expect(fmtList(['Maya', 'Sam', 'Lena'])).toBe('Maya وSam وLena');
    await showLanguage('fa');
    expect(fmtDate(noon)).toBe('16 نوامبر 2026');
    expect(fmtNumber(1234.5)).toBe('1,234.5');
    expect(fmtList(['Maya', 'Sam', 'Lena'])).toBe('Maya،\u200f Sam، و Lena');
  });

  const AGO: Record<string, [string, string, string]> = {
    en: ['5m ago', '2h ago', '3d ago'],
    es: ['hace 5 min', 'hace 2 h', 'hace 3 d'],
    fr: ['il y a 5 min', 'il y a 2 h', 'il y a 3 j'],
    pt: ['há 5 min.', 'há 2 h', 'há 3 dias'],
    ar: ['قبل 5 دقائق', 'قبل ساعتين', 'قبل 3 أيام'],
    fa: ['5 دقیقه پیش', '2 ساعت پیش', '3 روز پیش'],
    th: ['5 นาทีที่แล้ว', '2 ชม. ที่แล้ว', '3 วันที่แล้ว'],
    zh: ['5分钟前', '2小时前', '3天前'],
    ja: ['5 分前', '2 時間前', '3 日前'],
    ko: ['5분 전', '2시간 전', '3일 전'],
    hi: ['5 मि॰ पहले', '2 घं॰ पहले', '3 दिन पहले'],
    it: ['5 min fa', '2 h fa', '3 gg fa'],
    de: ['vor 5 Min.', 'vor 2 Std.', 'vor 3 Tagen'],
    tl: ['5 min. ang nakalipas', '2 oras ang nakalipas', '3 araw ang nakalipas'],
    ru: ['5 мин. назад', '2 ч назад', '3 дн. назад'],
    vi: ['5 phút trước', '2 giờ trước', '3 ngày trước'],
  };
  it.each([...LANGUAGE_CODES])('%s says how long ago in its own short form', async (code) => {
    await showLanguage(code);
    const now = Date.parse('2026-11-16T12:00:00Z');
    const ago = [5 * 60_000, 2 * 3_600_000, 3 * 86_400_000].map((ms) => fmtAgo(now - ms, now).replace(/[\u00a0\u202f]/g, ' '));
    expect(ago).toEqual(AGO[code]);
  });
});
