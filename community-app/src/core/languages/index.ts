/** Languages module: what the site offers, each member's language, and the one place that decides what's shown. */
import { BACKEND } from '../api/backend';
import * as mock from './mockLanguages';
import * as live from './supabaseLanguages';

export * from './types';
export * from './choose';
export { readVisitorLanguage, saveVisitorLanguage } from './visitorChoice';
const api = (BACKEND === 'supabase' ? live : mock) as typeof mock;
export const getLanguageConfig = api.getLanguageConfig;
export const setLanguageSettings = api.setLanguageSettings;
export const getMyLanguage = api.getMyLanguage;
export const setMyLanguage = api.setMyLanguage;
export const getTranslationUsage = api.getTranslationUsage;
export { resetDemoLanguages } from './mockLanguages';

import { showLanguage } from '../i18n/i18n';
import { saveVisitorLanguage as saveChoice } from './visitorChoice';
/** Shows a language and keeps it as this browser's choice (what the picker does for a visitor). */
export async function chooseLanguageNow(code: string): Promise<string> {
  saveChoice(code);
  return showLanguage(code);
}
