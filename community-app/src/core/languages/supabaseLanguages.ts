/** Language settings on the live site (file 60): language_config(), set_language_settings(), my_language(), set_my_language(). */
import { supabase } from '../api/supabaseClient';
import type * as Mock from './mockLanguages';
import type { LanguageConfig, MyLanguage, TranslationUsage } from './types';

const ENGLISH_ONLY: LanguageConfig = { module: false, languages: ['en'], autoTranslate: false, translateOn: false };

export const getLanguageConfig: typeof Mock.getLanguageConfig = async () => {
  const { data, error } = await supabase().rpc('language_config');
  // Before file 60 runs (or if it can't be read), the site is English only and nothing is translated.
  if (error || !data) return ENGLISH_ONLY;
  return data as LanguageConfig;
};

export const setLanguageSettings: typeof Mock.setLanguageSettings = async (_claimed, enabled, autoTranslate) => {
  const { data, error } = await supabase().rpc('set_language_settings', { enabled, translate: autoTranslate });
  return error ? { ok: false, error: error.message } : { ok: true, value: data as LanguageConfig };
};

export const getMyLanguage: typeof Mock.getMyLanguage = async () => {
  const { data, error } = await supabase().rpc('my_language');
  if (error || !data) return null;
  return data as MyLanguage;
};

export const setMyLanguage: typeof Mock.setMyLanguage = async (_claimed, language, autoTranslate) => {
  const { data, error } = await supabase().rpc('set_my_language', { lang: language, auto: autoTranslate ?? null });
  return error ? { ok: false, error: error.message } : { ok: true, value: data as MyLanguage };
};

export const getTranslationUsage: typeof Mock.getTranslationUsage = async () => {
  const { data, error } = await supabase().rpc('translation_usage_today');
  return error || !data ? null : (data as TranslationUsage);
};
