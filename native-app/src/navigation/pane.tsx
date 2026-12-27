/** The part of the window a list or an open item is drawn in. Screens size themselves by their pane, never by the window. */
import { createContext, useContext } from 'react';
import type { TabId } from '@/core/switches';
import type { Item } from '@/state/store';

export interface Pane {
  tab: TabId; width: number; margin: number; top: number; right: number; bottom: number;
  /** False while an open item covers this pane. It stays mounted, but it can't scroll until it shows again. */
  shown: boolean;
  /** Set where there is a step back to take; an item beside its list has none. */
  back: (() => void) | null;
  /** From a list: opens the item in place of what was open. From an open item: one step deeper, so back returns here. */
  open: (item: Item) => void;
  /** The item shown beside this list, so its row can be marked. Empty when the list is alone. */
  marked: string | null;
}
const Ctx = createContext<Pane | null>(null);
export const PaneProvider = Ctx.Provider;
export function usePane(): Pane { const p = useContext(Ctx); if (!p) throw new Error('usePane needs ListDetail'); return p; }
