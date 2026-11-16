/**
 * Card layouts (Joey, 2026-11-15: "I want the user to be able to drag and drop cards to where they want them, and the
 * site remembers that when they log in"). A page has named columns, each an ordered list of card ids. A member's
 * saved order is applied over the page's defaults, so cards added later still show, and cards that are gone drop out.
 */
import { t } from '@/core/i18n';
export type CardColumns = Record<string, string[]>;

/** The pages members can arrange, with their columns and default order. */
export const CARD_PAGES = {
  home: { middle: ['featured-projects', 'community-glance', 'featured-members', 'your-spaces'], right: ['members-online', 'upcoming-events', 'lab-card'] },
} as const satisfies Record<string, CardColumns>;
export type CardPageId = keyof typeof CARD_PAGES;

export const MAX_CARDS_PER_COLUMN = 30;
const ID = /^[a-z0-9-]{1,40}$/;

/** The member's order over the defaults: every default card exactly once, in the column and place they chose. */
export function arrangeCards(defaults: CardColumns, saved: unknown): CardColumns {
  const known = new Set(Object.values(defaults).flat());
  const placed = new Set<string>();
  const out: CardColumns = {};
  const savedCols = saved && typeof saved === 'object' && !Array.isArray(saved) ? (saved as Record<string, unknown>) : {};
  for (const col of Object.keys(defaults)) {
    const list = Array.isArray(savedCols[col]) ? (savedCols[col] as unknown[]) : [];
    out[col] = list.filter((id): id is string => typeof id === 'string' && known.has(id) && !placed.has(id) && (placed.add(id), true));
  }
  for (const [col, ids] of Object.entries(defaults)) for (const id of ids) if (!placed.has(id)) { out[col]!.push(id); placed.add(id); }
  return out;
}

/** What's wrong with a layout before it's saved (the database checks the same). */
export function cardLayoutProblems(page: string, layout: CardColumns): string[] {
  const defaults = (CARD_PAGES as Record<string, CardColumns>)[page];
  if (!defaults) return [t('core:CardLayout.page')];
  const cols = Object.keys(layout);
  if (cols.some((c) => !(c in defaults))) return [t('core:CardLayout.column')];
  if (cols.some((c) => !Array.isArray(layout[c]) || layout[c]!.length > MAX_CARDS_PER_COLUMN || layout[c]!.some((id) => typeof id !== 'string' || !ID.test(id)))) return [t('core:CardLayout.save')];
  return [];
}

/** Moves a card to a new place, within its column or into another. */
export function moveCard(layout: CardColumns, id: string, toColumn: string, toIndex: number): CardColumns {
  const out: CardColumns = {};
  for (const [c, ids] of Object.entries(layout)) out[c] = ids.filter((x) => x !== id);
  const target = out[toColumn] ?? [];
  target.splice(Math.max(0, Math.min(toIndex, target.length)), 0, id);
  out[toColumn] = target;
  return out;
}

export const columnOf = (layout: CardColumns, id: string) => Object.keys(layout).find((c) => layout[c]!.includes(id));
