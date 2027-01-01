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
import { loadScriptFont } from './fonts';
import { DEFAULT_LANGUAGE, isLanguage, languageMeta } from './languages';
import { withLevelNames } from '../membership/levelWords';

type Bundle = Record<string, unknown>;

const english = import.meta.glob<Bundle>('../../locales/en/*.json', { eager: true, import: 'default' });
const others = import.meta.glob<Bundle>(['../../locales/*/*.json', '!../../locales/en/*.json'], { import: 'default' });
/**
 * Kit modules' words (community-app/modules/<folder>/i18n/<lang>.json, KIT-001): each module is its own namespace,
 * `mod_<id>` (core/public.ts moduleNamespace), and its `module.label` and `module.description` also become its switch's
 * words in Admin › Modules (admin: modules.<id>). English is built in; other languages load with the rest.
 */
const moduleEnglish = import.meta.glob<Bundle>(['../../../modules/*/i18n/en.json', '!../../../modules/_template/**'], { eager: true, import: 'default' });
const moduleOthers = import.meta.glob<Bundle>(['../../../modules/*/i18n/*.json', '!../../../modules/*/i18n/en.json', '!../../../modules/_template/**'], { import: 'default' });

/** The module id a module's words belong to: its folder, without a sample's leading _. */
const moduleIdOf = (path: string) => path.split('/').at(-3)!.replace(/^_/, '');
/** A module's words as i18next bundles: its own namespace, and its switch's label and description for Admin. */
function moduleBundles(path: string, data: Bundle): [ns: string, bundle: Bundle][] {
  const id = moduleIdOf(path);
  const m = (data.module ?? {}) as { label?: string; description?: string };
  return [[`mod_${id}`, data], ['admin', { modules: { [id]: { label: m.label, description: m.description } } }]];
}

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
for (const [path, data] of Object.entries(moduleEnglish)) {
  for (const [ns, bundle] of moduleBundles(path, data)) {
    if (ns === 'admin') {
      const admin = (englishResources.admin ?? {}) as { modules?: Record<string, unknown> };
      englishResources.admin = { ...admin, modules: { ...admin.modules, ...(bundle.modules as Record<string, unknown>) } };
    } else englishResources[ns] = bundle;
  }
}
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

/**
 * A level's name edited by the Super Admin (MOD-001) shows inside sentences too: the built-in Collective+ names are swapped as
 * a sentence is read from its file, before anything is filled into it, so a name filled in is never changed. The names
 * themselves (core: Tiers) stay as they are here; tiers.ts tierName decides those. With nothing edited every sentence is as is.
 */
type Words = { getResource: (lng: string, ns: string, key: string | string[], options?: object) => unknown };
const words = i18next.services.resourceStore as unknown as Words;
const readWords = words.getResource.bind(words);
words.getResource = (lng, ns, key, options) => {
  const value = readWords(lng, ns, key, options);
  return typeof value === 'string' && !(ns === 'core' && String(key).startsWith('Tiers.')) ? withLevelNames(value) : value;
};
/** Shows every screen's words again after a level's name changed. */
export function wordsChanged(): void {
  i18next.emit('loaded', {});
}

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
    const mods = Object.entries(moduleOthers).filter(([path]) => path.endsWith(`/i18n/${code}.json`));
    for (const [path, load] of mods) for (const [ns, bundle] of moduleBundles(path, await load())) i18next.addResourceBundle(code, ns, bundle, true, true);
    loaded.add(code);
    return true;
  } catch {
    return false;
  }
}

/** Shows the site in a language: loads it, switches every screen, and sets the page's lang, direction and letters. */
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
    const meta = languageMeta(code);
    el.lang = meta.tag ?? meta.code;
    el.dir = meta.dir;
    loadScriptFont(code);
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
