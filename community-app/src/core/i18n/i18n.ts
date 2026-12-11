/**
 * The translation engine (i18next with react-i18next). English is built in and always loaded; every other
 * language loads the first time someone picks it. Missing words fall back to English, so a half-translated
 * file never shows a blank or a key.
 *
 * Namespaces: one JSON file per area of the site (src/locales/<code>/<namespace>.json), e.g. "feed", "admin".
 * "common" holds words used everywhere (Save, Cancel, ...).
 */
import i18next, { type Resource, type ResourceLanguage } from 'i18next';
import { initReactI18next } from 'react-i18next';
import { DEFAULT_LANGUAGE, isLanguage, languageMeta } from './languages';

type Bundle = Record<string, unknown>;

const english = import.meta.glob<Bundle>('../../locales/en/*.json', { eager: true, import: 'default' });
const others = import.meta.glob<Bundle>(['../../locales/*/*.json', '!../../locales/en/*.json'], { import: 'default' });

function nsOf(path: string): string {
  return path.split('/').at(-1)!.replace(/\.json$/, '');
}

function bundleOf(files: Record<string, Bundle>): ResourceLanguage {
  const out: ResourceLanguage = {};
  for (const [path, data] of Object.entries(files)) {
    const ns = nsOf(path);
    if (ns !== '_meta') out[ns] = data;
  }
  return out;
}

const englishResources = bundleOf(english);
export const NAMESPACES: readonly string[] = Object.keys(englishResources).sort();

const loaded = new Set<string>([DEFAULT_LANGUAGE]);

void i18next.use(initReactI18next).init({
  lng: DEFAULT_LANGUAGE,
  fallbackLng: DEFAULT_LANGUAGE,
  supportedLngs: false,
  resources: { [DEFAULT_LANGUAGE]: englishResources } as Resource,
  ns: [...NAMESPACES],
  defaultNS: 'common',
  fallbackNS: 'common',
  interpolation: { escapeValue: false },
  returnNull: false,
  returnEmptyString: false,
  initAsync: false,
  react: { useSuspense: false, bindI18n: 'languageChanged loaded' },
});

/** Loads a language's files (once). Unknown codes and failed loads leave English in place. */
export async function loadLanguage(code: string): Promise<boolean> {
  if (!isLanguage(code)) return false;
  if (loaded.has(code)) return true;
  const prefix = `../../locales/${code}/`;
  const entries = Object.entries(others).filter(([path]) => path.startsWith(prefix));
  try {
    const files = await Promise.all(entries.map(async ([path, load]) => [path, await load()] as const));
    for (const [path, data] of files) {
      const ns = nsOf(path);
      if (ns !== '_meta') i18next.addResourceBundle(code, ns, data, true, true);
    }
    loaded.add(code);
    return true;
  } catch {
    return false;
  }
}

/** Shows the site in a language: loads it, switches every screen, and sets the page's lang and direction. */
export async function showLanguage(code: string): Promise<string> {
  const next = isLanguage(code) && (await loadLanguage(code)) ? code : DEFAULT_LANGUAGE;
  if (i18next.language !== next) await i18next.changeLanguage(next);
  applyDocumentLanguage(next);
  return next;
}

export function applyDocumentLanguage(code: string): void {
  try {
    const el = globalThis.document?.documentElement;
    if (!el) return;
    el.lang = code;
    el.dir = languageMeta(code).dir;
  } catch {
    /* no document (server or tests without a DOM) */
  }
}

/** The language on screen now. */
export function currentLanguage(): string {
  return isLanguage(i18next.language) ? i18next.language : DEFAULT_LANGUAGE;
}

/** The locale for dates and numbers in the language on screen ("en-US", "pt-BR", ...). */
export function currentLocale(): string {
  return languageMeta(currentLanguage()).intl;
}

export { i18next };
