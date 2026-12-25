/**
 * Languages module: the site's own wording in the member's language. Screens call useT('<namespace>') and
 * t('Component.key'). Members' own posts and messages are NOT in these files: see core/translate for the
 * automatic translation of what members write.
 */
import { useTranslation } from 'react-i18next';

export { Trans } from 'react-i18next';
export { i18next, loadLanguage, showLanguage, currentLanguage, currentLocale, applyDocumentLanguage, NAMESPACES, wordsChanged } from './i18n';
export { LANGUAGES, LANGUAGE_CODES, DEFAULT_LANGUAGE, STARTING_LANGUAGES, languageMeta, isLanguage, matchBrowserLanguage, browserLanguages, type Language } from './languages';
export { fmtDate, fmtTime, fmtDateTime, fmtNumber, fmtMoney, fmtList, fmtAgo } from './format';

/** The translate function for one namespace (or a few; the first is the default). Re-renders when the language changes. */
export function useT(ns: string | readonly string[] = 'common') {
  return useTranslation(ns as string | string[]);
}

import { i18next as engine } from './i18n';
/**
 * The translate function outside React (hooks, toasts, validation). Call it when the words are shown, never at
 * module level: a constant made at import time stays in English.
 */
export const t = ((...args: unknown[]) => (engine.t as unknown as (...a: unknown[]) => string)(...args)) as unknown as typeof engine.t;
