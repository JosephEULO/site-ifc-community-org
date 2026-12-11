/**
 * Language settings on the Cloudflare data service (piece 9 of App-Switch-Map.md): language_config(),
 * set_language_settings(), my_language(), set_my_language() and translation_usage_today(), ported in
 * data-worker/src/modules/translate.js with the same words and the same answers as ./supabaseLanguages.ts reads.
 */
import { call } from '../api/cloudflareClient';
import type * as Mock from './mockLanguages';
import type { LanguageConfig, MyLanguage, TranslationUsage } from './types';

const ENGLISH_ONLY: LanguageConfig = { module: false, languages: ['en'], autoTranslate: false, translateOn: false };

export const getLanguageConfig: typeof Mock.getLanguageConfig = async () => {
  const r = await call<LanguageConfig | null>('/languages/config');
  // If it can't be read, the site is English only and nothing is translated.
  return r.ok && r.value ? r.value : ENGLISH_ONLY;
};

export const setLanguageSettings: typeof Mock.setLanguageSettings = async (_claimed, enabled, autoTranslate) => {
  const r = await call<LanguageConfig>('/languages/settings', { body: { enabled, translate: autoTranslate } });
  return r.ok ? { ok: true, value: r.value } : { ok: false, error: r.error.errors[0] ?? 'Something went wrong. Try again.' };
};

export const getMyLanguage: typeof Mock.getMyLanguage = async () => {
  const r = await call<MyLanguage | null>('/languages/mine');
  return r.ok && r.value ? r.value : null;
};

export const setMyLanguage: typeof Mock.setMyLanguage = async (_claimed, language, autoTranslate) => {
  const r = await call<MyLanguage>('/languages/mine', { body: { lang: language, auto: autoTranslate ?? null } });
  return r.ok ? { ok: true, value: r.value } : { ok: false, error: r.error.errors[0] ?? 'Something went wrong. Try again.' };
};

export const getTranslationUsage: typeof Mock.getTranslationUsage = async () => {
  const r = await call<TranslationUsage | null>('/languages/usage');
  return r.ok && r.value ? r.value : null;
};
