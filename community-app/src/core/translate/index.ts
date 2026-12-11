/**
 * Automatic translation of what members write (Languages module). Screens ask for one item at a time; requests made
 * close together go to the server as one call of up to 20 items. Answers are kept for the visit (react-query).
 */
import * as mock from './mockTranslate';
import * as live from './supabaseTranslate';
import { chooseBackend } from '../api/chooseBackend';
import * as cf from './cloudflareTranslate';
import type { TranslateAnswer, TranslateItem } from './types';

export * from './types';
export { detectLanguage } from '../../../supabase/functions/_shared/translate';
// With VITE_BACKEND=cloudflare the data service answers (piece 9).
const api = chooseBackend(mock as typeof mock, live as unknown as typeof mock, cf as unknown as Partial<typeof mock>);
export const rememberText = api.rememberText;

type Waiting = { item: TranslateItem; resolve: (a: TranslateAnswer) => void };
const queues = new Map<string, Waiting[]>();

/** One item's translation into a language, batched with others asked for in the same moment. */
export function translateItem(item: TranslateItem, to: string): Promise<TranslateAnswer> {
  return new Promise((resolve) => {
    const q = queues.get(to) ?? [];
    q.push({ item, resolve });
    queues.set(to, q);
    if (q.length === 1) setTimeout(() => void flush(to), 40);
  });
}

async function flush(to: string) {
  const waiting = queues.get(to) ?? [];
  queues.delete(to);
  for (let i = 0; i < waiting.length; i += 20) {
    const chunk = waiting.slice(i, i + 20);
    let answers: TranslateAnswer[];
    try {
      answers = await api.translateBatch(chunk.map((w) => w.item), to);
    } catch {
      answers = chunk.map((w) => ({ ...w.item, status: 'unavailable' as const }));
    }
    chunk.forEach((w) => w.resolve(answers.find((a) => a.kind === w.item.kind && a.id === w.item.id && a.field === w.item.field) ?? { ...w.item, status: 'unavailable' }));
  }
}
