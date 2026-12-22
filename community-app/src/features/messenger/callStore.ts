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
  show: (call: MessengerCall) => void;
  update: (call: MessengerCall) => void;
  setStarting: (s: { memberId: string; kind: CallKind } | null) => void;
  finish: (note: string | null) => void;
  clear: () => void;
}

export const useCallStore = create<CallState>((set) => ({
  call: null,
  ending: null,
  starting: null,
  show: (call) => set({ call, ending: null, starting: null }),
  update: (call) => set((s) => (s.call?.id === call.id ? { call } : s)),
  setStarting: (starting) => set({ starting }),
  finish: (ending) => set({ ending }),
  clear: () => set({ call: null, ending: null, starting: null }),
}));
