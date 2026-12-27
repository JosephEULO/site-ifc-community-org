/** What must survive folding, turning and changing tabs: the open item in each tab, half-typed words, and the color choice. */
import { create } from 'zustand';
import type { TabId } from '@/core/switches';

export type Item =
  | { kind: 'post'; id: string; roomId?: string }
  | { kind: 'room'; id: string }
  | { kind: 'member'; id: string }
  | { kind: 'thread'; memberId: string }
  | { kind: 'compose'; roomId?: string }
  | { kind: 'me' };
export const itemKey = (i: Item) => `${i.kind}:${'id' in i ? i.id : 'memberId' in i ? i.memberId : 'roomId' in i ? i.roomId ?? '' : ''}`;

export type ThemeChoice = 'system' | 'light' | 'dark';
interface AppState {
  /** Per tab: what is open, oldest first. The last one shows; back takes it off. Empty: only the list was looked at. */
  open: Partial<Record<TabId, Item[]>>;
  /** Choosing from the list replaces what was open; choosing inside an open item goes one step deeper. */
  show: (tab: TabId, item: Item) => void;
  deeper: (tab: TabId, item: Item) => void;
  back: (tab: TabId) => void;
  drafts: Record<string, string>;
  setDraft: (key: string, words: string) => void;
  search: string; setSearch: (words: string) => void;
  roomsView: 'all' | 'mine'; setRoomsView: (v: 'all' | 'mine') => void;
  theme: ThemeChoice; setTheme: (t: ThemeChoice) => void;
  /** Signing out leaves nothing of one member's for the next. */
  clear: () => void;
}
const nothing = { open: {}, drafts: {}, search: '', roomsView: 'all' as const };
export const useApp = create<AppState>()((set) => ({
  ...nothing,
  theme: 'dark', // as the website opens
  show: (tab, item) => set((s) => ({ open: { ...s.open, [tab]: [item] } })),
  deeper: (tab, item) => set((s) => {
    const before = s.open[tab] ?? [];
    const at = before.findIndex((i) => itemKey(i) === itemKey(item));
    return { open: { ...s.open, [tab]: at < 0 ? [...before, item] : before.slice(0, at + 1) } };
  }),
  back: (tab) => set((s) => ({ open: { ...s.open, [tab]: (s.open[tab] ?? []).slice(0, -1) } })),
  setDraft: (key, words) => set((s) => ({ drafts: { ...s.drafts, [key]: words } })),
  setSearch: (search) => set({ search }),
  setRoomsView: (roomsView) => set({ roomsView }),
  setTheme: (theme) => set({ theme }),
  clear: () => set(nothing),
}));
