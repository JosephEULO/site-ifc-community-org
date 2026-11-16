/**
 * Translations on the live site. Signed-in members ask the translate function (it translates once and saves the
 * copy); visitors read saved copies only (content_translations, readable like the original), so a visitor never
 * spends the free daily allowance.
 */
import { supabase } from '../api/supabaseClient';
import type { TranslateAnswer, TranslateItem } from './types';

export function rememberText(): void { /* the live site reads the item itself */ }

export async function translateBatch(items: TranslateItem[], to: string): Promise<TranslateAnswer[]> {
  const db = supabase();
  const { data: auth } = await db.auth.getSession();
  if (auth.session) {
    const { data, error } = await db.functions.invoke('translate', { body: { to, items } });
    const answers = (data as { items?: TranslateAnswer[] } | null)?.items;
    if (!error && Array.isArray(answers)) return answers;
    return items.map((i) => ({ ...i, status: 'unavailable' }));
  }
  const ids = [...new Set(items.map((i) => i.id))];
  const { data } = await db.from('content_translations').select('kind, item_id, field, body, source_lang').in('item_id', ids).eq('lang', to);
  const rows = (data ?? []) as { kind: string; item_id: string; field: string; body: string; source_lang: string | null }[];
  return items.map((i) => {
    const row = rows.find((r) => r.kind === i.kind && r.item_id === i.id && r.field === i.field);
    return row ? { ...i, status: 'ok', text: row.body, from: row.source_lang ?? undefined } : { ...i, status: 'unavailable' };
  });
}
