/**
 * The preview's language settings: the site's (Super Admin) and each demo member's, saved in this browser.
 * The live site keeps them in the database (file 60).
 */
import { adminStore } from '../api/adminStore';
import { buildViewer } from '../api/mockApi';
import { LANGUAGE_CODES, STARTING_LANGUAGES } from '../i18n/languages';
import type { Viewer } from '../types';
import type { LangResult, LanguageConfig, MyLanguage, TranslationUsage } from './types';

const KEY = 'ifc-demo-languages-v1';
interface Stored {
  enabled: string[];
  autoTranslate: boolean;
  byMember: Record<string, MyLanguage>;
}
const DEFAULTS: Stored = { enabled: [...STARTING_LANGUAGES], autoTranslate: true, byMember: {} };
let memory: Stored | null = null;
const read = (): Stored => {
  if (memory) return memory;
  try { return { ...DEFAULTS, ...(JSON.parse(window.localStorage.getItem(KEY) ?? '{}') as Partial<Stored>) }; } catch { return DEFAULTS; }
};
const write = (s: Stored) => { memory = null; try { window.localStorage.setItem(KEY, JSON.stringify(s)); } catch { memory = s; } };
const delay = <T,>(v: T) => new Promise<T>((r) => setTimeout(() => r(v), 30));

export function resetDemoLanguages() {
  memory = null;
  try { window.localStorage.removeItem(KEY); } catch { /* ignore */ }
}

export function getLanguageConfig(): Promise<LanguageConfig> {
  const s = read();
  const module = adminStore.isModuleOn('languages');
  const languages = module ? LANGUAGE_CODES.filter((c) => c === 'en' || s.enabled.includes(c)) : ['en'];
  return delay({ module, languages, autoTranslate: s.autoTranslate, translateOn: module && s.autoTranslate });
}

export function setLanguageSettings(claimed: Viewer, enabled: string[], autoTranslate: boolean): Promise<LangResult<LanguageConfig>> {
  const me = buildViewer(claimed.member?.id ?? null).member;
  if (me?.platformRole !== 'super_admin') return delay({ ok: false, error: 'Only the Super Admin can change the site’s languages.' });
  const s = read();
  write({ ...s, enabled: LANGUAGE_CODES.filter((c) => c === 'en' || enabled.includes(c)), autoTranslate });
  return getLanguageConfig().then((value) => ({ ok: true as const, value }));
}

export function getMyLanguage(claimed: Viewer): Promise<MyLanguage | null> {
  const me = buildViewer(claimed.member?.id ?? null).member;
  if (!me) return delay(null);
  return delay(read().byMember[me.id] ?? { language: null, autoTranslate: true });
}

export async function setMyLanguage(claimed: Viewer, language: string | null, autoTranslate?: boolean): Promise<LangResult<MyLanguage>> {
  const me = buildViewer(claimed.member?.id ?? null).member;
  if (!me) return { ok: false, error: 'Sign in to save your language.' };
  const config = await getLanguageConfig();
  if (language !== null && !config.languages.includes(language)) return { ok: false, error: 'That language isn’t offered on the site.' };
  const s = read();
  const before = s.byMember[me.id] ?? { language: null, autoTranslate: true };
  const value = { language, autoTranslate: autoTranslate ?? before.autoTranslate };
  write({ ...s, byMember: { ...s.byMember, [me.id]: value } });
  return { ok: true, value };
}

export function getTranslationUsage(): Promise<TranslationUsage | null> {
  return delay(null);
}
