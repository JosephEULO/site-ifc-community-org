/**
 * Translations on the Cloudflare data service (piece 9 of App-Switch-Map.md). One call for everyone: signed-in members
 * get a translation made once and saved (data-worker/src/modules/translate.js, the translate function's port); visitors
 * get saved copies only, of what they may read, so a visitor never spends the free daily allowance (the Supabase twin
 * read content_translations itself for them).
 */
import { call } from '../api/cloudflareClient';
import type { TranslateAnswer, TranslateItem } from './types';

export function rememberText(): void { /* the data service reads the item itself */ }

export async function translateBatch(items: TranslateItem[], to: string): Promise<TranslateAnswer[]> {
  const r = await call<{ items?: TranslateAnswer[] }>('/translate', { body: { to, items } });
  if (r.ok && Array.isArray(r.value?.items)) return r.value.items;
  return items.map((i) => ({ ...i, status: 'unavailable' }));
}
