/** The Support Guide's calls to the data service, through the app's public door. */
import { call } from '@/core/public';

export type Status = 'draft' | 'approved' | 'retired';
export type Action = 'answered' | 'unanswered' | 'handoff' | 'greeting';
export type Reason = 'distress' | 'safety' | 'complaint' | 'money' | 'legal' | 'person';
export type WordsBy = 'rule' | 'answer' | 'ai';
/** id is null when a crisis reply couldn't be saved: the words still show. */
export interface Reply { id: number | null; text: string; action: Action; reason: Reason | null; wordsBy: WordsBy; source: { label: string; url: string } | null; draft: boolean }
export interface Answer { id: number; slug: string; topic: string; question: string; otherWords: string[]; answer: string; sourceLabel: string; sourceUrl: string; isFix: boolean; status: Status; updatedAt: string }
export type AnswerForm = Pick<Answer, 'topic' | 'question' | 'otherWords' | 'answer' | 'sourceLabel' | 'sourceUrl' | 'isFix' | 'status'>;
export interface Entry { id: number; at: string; guide: string; question: string; answer: string; action: Action; reason: Reason | null; wordsBy: WordsBy; usedAnswerIds: number[]; sourceUrl: string | null; helped: boolean | null; handledAt: string | null }
export interface Log { entries: Entry[]; total: number; waiting: number }
export type Done<T> = { ok: true; value: T } | { ok: false; errors: string[] };

export interface Api {
  ask: (question: string) => Promise<Done<Reply>>;
  answers: () => Promise<{ answers: Answer[]; aiReady: boolean } | null>;
  save: (form: Partial<AnswerForm>, id?: number) => Promise<Done<Answer>>;
  log: (waitingOnly: boolean) => Promise<Log | null>;
  mark: (id: number, change: { helped: boolean } | { handled: boolean }) => Promise<Done<Entry>>;
}

const B = '/m/support-guide';
const send = async <T,>(path: string, body: unknown): Promise<Done<T>> => {
  const r = await call<T>(path, { body });
  return r.ok ? r : { ok: false, errors: r.error.errors };
};
const get = async <T,>(path: string): Promise<T | null> => { const r = await call<T>(path); return r.ok ? r.value : null; };

export const api: Api = {
  ask: (question) => send(`${B}/ask`, { question }),
  answers: () => get(`${B}/answers`),
  save: (form, id) => send(id === undefined ? `${B}/answers` : `${B}/answers/${id}`, form),
  log: (waitingOnly) => get(`${B}/log${waitingOnly ? '?waiting=1' : ''}`),
  mark: (id, change) => send(`${B}/log/${id}`, change),
};
