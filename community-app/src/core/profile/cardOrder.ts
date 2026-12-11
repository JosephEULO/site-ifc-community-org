/**
 * The order of the cards on a profile's Overview in the Studio layout (Joey, Nov 16: "Yes, draggable"). Two columns,
 * each an ordered list; everyone who views the profile sees the member's order. A saved order that misses a card, names
 * one twice or one we don't know is mended here. The database's private.profile_card_order_ok() accepts the same shape.
 */
import { t } from '@/core/i18n';

export type CardId = 'about' | 'work' | 'projects' | 'glance' | 'roles' | 'links';
export interface CardOrder { main: CardId[]; side: CardId[] }

/** The card names, in the viewer's language (studioProfile:CardOrder.cards), read when shown. */
export const PROFILE_CARDS: { id: CardId; label: string }[] = (['about', 'work', 'projects', 'glance', 'roles', 'links'] as const).map((id) => ({
  id,
  get label() { return t(`studioProfile:CardOrder.cards.${id}`); },
}));
export const DEFAULT_CARD_ORDER: CardOrder = { main: ['about', 'work', 'projects'], side: ['glance', 'roles', 'links'] };
const KNOWN = new Set<string>(PROFILE_CARDS.map((c) => c.id));
export const cardLabel = (id: string) => PROFILE_CARDS.find((c) => c.id === id)?.label ?? id;

export function normalizeCardOrder(raw: unknown): CardOrder {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<'main' | 'side', unknown>>;
  const seen = new Set<string>();
  const take = (list: unknown): CardId[] => (Array.isArray(list) ? list : []).filter((x): x is CardId => typeof x === 'string' && KNOWN.has(x) && !seen.has(x) && Boolean(seen.add(x)));
  const main = take(r.main);
  const side = take(r.side);
  for (const col of ['main', 'side'] as const) for (const id of DEFAULT_CARD_ORDER[col]) if (!seen.has(id)) { seen.add(id); (col === 'main' ? main : side).push(id); }
  return { main, side };
}
export const sameCardOrder = (a: CardOrder, b: CardOrder) => a.main.join() === b.main.join() && a.side.join() === b.side.join();
export const isDefaultCardOrder = (o: CardOrder) => sameCardOrder(o, DEFAULT_CARD_ORDER);

export function moveCardWithin(o: CardOrder, id: CardId, by: -1 | 1): CardOrder {
  const col = o.main.includes(id) ? 'main' : 'side';
  const list = [...o[col]];
  const i = list.indexOf(id);
  const j = i + by;
  if (i < 0 || j < 0 || j >= list.length) return o;
  [list[i], list[j]] = [list[j]!, list[i]!];
  return { ...o, [col]: list };
}
export const moveCardAcross = (o: CardOrder, id: CardId): CardOrder => (o.main.includes(id)
  ? { main: o.main.filter((x) => x !== id), side: [...o.side, id] }
  : { main: [...o.main, id], side: o.side.filter((x) => x !== id) });

export function cardOrderProblems(o: unknown): string[] {
  const r = o as Partial<CardOrder> | null;
  if (!r || !Array.isArray(r.main) || !Array.isArray(r.side)) return [t('studioProfile:CardOrder.unreadable')];
  const all = [...r.main, ...r.side];
  return all.length !== KNOWN.size || new Set(all).size !== all.length || all.some((x) => !KNOWN.has(x)) ? [t('studioProfile:CardOrder.once')] : [];
}
