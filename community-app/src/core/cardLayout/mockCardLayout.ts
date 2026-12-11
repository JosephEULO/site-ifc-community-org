/** The preview's card layouts: saved in this browser, per account. The live site keeps them on the account. */
import { buildViewer } from '../api/mockApi';
import type { WriteResult } from '../profile/schema';
import type { Viewer } from '../types';
import { cardLayoutProblems, type CardColumns, type CardPageId } from './layout';

const KEY = 'ifc-card-layouts-v1';
type Stored = Record<string, Partial<Record<CardPageId, CardColumns>>>;
const read = (): Stored => { try { return JSON.parse(window.localStorage.getItem(KEY) ?? '{}') as Stored; } catch { return {}; } };
const write = (s: Stored) => { try { window.localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private window: kept for this visit only */ memory = s; } };
let memory: Stored | null = null;
const current = () => memory ?? read();
const delay = <T,>(v: T) => new Promise<T>((r) => setTimeout(() => r(v), 60));

export function getCardLayout(claimed: Viewer, page: CardPageId): Promise<CardColumns | null> {
  const me = buildViewer(claimed.member?.id ?? null).member;
  return delay(me ? current()[me.id]?.[page] ?? null : null);
}

/** Saves the member's order for a page; null goes back to the page's default order. */
export function saveCardLayout(claimed: Viewer, page: CardPageId, layout: CardColumns | null): Promise<WriteResult<true>> {
  const me = buildViewer(claimed.member?.id ?? null).member;
  if (!me) return delay({ ok: false, errors: ['Join the Collective to arrange your pages.'] });
  if (layout) { const problems = cardLayoutProblems(page, layout); if (problems.length) return delay({ ok: false, errors: problems }); }
  const all = current();
  const mine = { ...all[me.id] };
  if (layout) mine[page] = layout; else delete mine[page];
  write({ ...all, [me.id]: mine });
  return delay({ ok: true, value: true });
}
