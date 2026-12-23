import { create } from 'zustand';
import type { CallKind, MessengerCall } from '@/core/messenger';

/**
 * The one call on this screen (messenger_chat_heads): the window that shows it, and whether it is folded small. One call at
 * a time, the same as the data service allows.
 */
interface CallState {
  call: MessengerCall | null;
  /** What to tell the member after a call ends (declined, no answer...), shown briefly in the call window. */
  ending: string | null;
  /** A call the member asked to start, before the data service has answered. */
  starting: { memberId: string; kind: CallKind } | null;
  /** How far the member has moved this call's window from where it opened (MSG-004); a new call starts at nothing. */
  moved: { x: number; y: number };
  show: (call: MessengerCall) => void;
  update: (call: MessengerCall) => void;
  setStarting: (s: { memberId: string; kind: CallKind } | null) => void;
  finish: (note: string | null) => void;
  setMoved: (moved: { x: number; y: number }) => void;
  clear: () => void;
}

export const useCallStore = create<CallState>((set) => ({
  call: null,
  ending: null,
  starting: null,
  moved: { x: 0, y: 0 },
  show: (call) => set((s) => ({ call, ending: null, starting: null, moved: s.call?.id === call.id ? s.moved : { x: 0, y: 0 } })),
  update: (call) => set((s) => (s.call?.id === call.id ? { call } : s)),
  setStarting: (starting) => set({ starting }),
  finish: (ending) => set({ ending }),
  setMoved: (moved) => set({ moved }),
  clear: () => set({ call: null, ending: null, starting: null, moved: { x: 0, y: 0 } }),
}));
