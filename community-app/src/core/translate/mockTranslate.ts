/**
 * The preview has no translation service. It knows the translations of its few demo posts written in Spanish,
 * French and Portuguese (core/demo/foreignPosts.ts), so the "Translated from … · See original" line can be tried;
 * anything else answers "unavailable" and shows the Translate button, as the live site does when its free daily
 * allowance runs out.
 */
import { DEMO_TRANSLATIONS } from '../demo/foreignPosts';
import { detectLanguage } from '../../../supabase/functions/_shared/translate';
import type { TranslateAnswer, TranslateItem } from './types';

/** Texts the preview "knows" by item id, set by the screens as they show them (the preview has no database to read). */
const texts = new Map<string, string>();
export function rememberText(item: TranslateItem, text: string) {
  texts.set(`${item.kind}:${item.id}:${item.field}`, text);
}

/**
 * What the preview answers for a text it has no translation of: "off" (no Translate button, since the preview has no
 * service to ask) by default; tests set "unavailable" to see the live site's fallback.
 */
export const mockTranslateSettings: { unknown: 'off' | 'unavailable' } = { unknown: 'off' };

export async function translateBatch(items: TranslateItem[], to: string): Promise<TranslateAnswer[]> {
  await new Promise((r) => setTimeout(r, 120));
  return items.map((item) => {
    const known = DEMO_TRANSLATIONS[item.id];
    const text = texts.get(`${item.kind}:${item.id}:${item.field}`) ?? '';
    const from = known?.from ?? detectLanguage(text) ?? undefined;
    if (!from) return { ...item, status: 'unknown' };
    if (from === to) return { ...item, status: 'same', from };
    const translated = known?.[to as 'en' | 'es' | 'fr' | 'pt'];
    return translated ? { ...item, status: 'ok', text: translated, from } : { ...item, status: mockTranslateSettings.unknown, from };
  });
}
