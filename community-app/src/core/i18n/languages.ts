/**
 * The site's languages (Languages module, Joey 2026-11-16). Each language is one folder in src/locales/<code>/ with
 * a _meta.json (its names, writing direction and the locale used for dates and numbers) and one JSON file per
 * namespace. Adding a language is dropping in a folder: nothing here lists them by hand.
 *
 * Sixteen languages ship (LANG-015, Dec 23 2026; Persian, LANG-016, Dec 31 2026). The first four are offered from the start; the others wait, switched
 * off, until a Super Admin turns them on in Admin, Modules (the live site keeps that list in language_settings).
 * Arabic and Persian are right-to-left: dir "rtl" sets <html dir>, and layouts mirror through logical classes (ms-, pe-, start-, ...).
 */
export interface LanguageMeta {
  /** The language's name in English, e.g. "Spanish". */
  name: string;
  /** The language's name in itself, e.g. "Español": what the picker shows. */
  native: string;
  dir: 'ltr' | 'rtl';
  /** The locale for dates, times and numbers, e.g. "pt-BR". */
  intl: string;
  /** The page's lang when the folder's code isn't precise enough: "zh-Hans" for Simplified Chinese, "fil" for Tagalog. */
  tag?: string;
}

export interface Language extends LanguageMeta {
  code: string;
}

export const DEFAULT_LANGUAGE = 'en';

/** The languages offered before a Super Admin chooses: the original four. A new language always starts switched off. */
export const STARTING_LANGUAGES: readonly string[] = ['en', 'es', 'fr', 'pt'];

const metas = import.meta.glob<LanguageMeta>('../../locales/*/_meta.json', { eager: true, import: 'default' });

/** Every language with a folder, English first, then by code. */
export const LANGUAGES: readonly Language[] = Object.entries(metas)
  .map(([path, meta]) => ({ code: path.split('/').at(-2)!, ...meta }))
  .sort((a, b) => (a.code === DEFAULT_LANGUAGE ? -1 : b.code === DEFAULT_LANGUAGE ? 1 : a.code.localeCompare(b.code)));

export const LANGUAGE_CODES: readonly string[] = LANGUAGES.map((l) => l.code);

export function languageMeta(code: string): Language {
  return LANGUAGES.find((l) => l.code === code) ?? LANGUAGES.find((l) => l.code === DEFAULT_LANGUAGE)!;
}

export function isLanguage(code: unknown): code is string {
  return typeof code === 'string' && LANGUAGE_CODES.includes(code);
}

/** Other names browsers use for a language the site has: Tagalog is "fil" in most of them. */
const ALIASES: Readonly<Record<string, string>> = { fil: 'tl', cmn: 'zh' };

/** The first of the browser's languages the site has (and that's switched on), matching on the base code ("es-MX" is Spanish). */
export function matchBrowserLanguage(preferred: readonly string[], available: readonly string[] = LANGUAGE_CODES): string | null {
  for (const tag of preferred) {
    const first = tag.toLowerCase().split(/[-_]/)[0] ?? '';
    const base = ALIASES[first] ?? first;
    if (available.includes(base)) return base;
  }
  return null;
}

/** The browser's language list, safely. */
export function browserLanguages(): readonly string[] {
  try {
    const nav = globalThis.navigator;
    if (!nav) return [];
    return nav.languages?.length ? nav.languages : nav.language ? [nav.language] : [];
  } catch {
    return [];
  }
}
