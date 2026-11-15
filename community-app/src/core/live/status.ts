/**
 * The one LIVE status every avatar reads (Joey, 2026-11-15: "Global LIVE Avatar System"). The server decides who is
 * live (live_status(), which also ends stale sessions); LiveStatusSync (src/features/live/LiveStatusSync.tsx) loads it
 * once, keeps it current from the realtime feed and refetches on reconnect. A member, an event and a Space each show
 * LIVE while any of their sessions is live: a host is live even when the session is hosted inside a Space, and an
 * entity with two sessions stays live until both end. Kept free of other app code so the design system can read it.
 */
import { create } from 'zustand';

export interface LiveStatusEntry { id: string; spaceId: string; hostId: string; eventId: string | null; title: string; startedAt: string }
export type LiveTargetType = 'member' | 'event' | 'space';
export interface LiveTarget { type: LiveTargetType; id: string }

interface LiveStatusState {
  sessions: Record<string, LiveStatusEntry>;
  /** Sessions this page was told have ended. Ending is final, so a fetch that was already on its way can't bring one back. */
  ended: Record<string, true>;
  /** Opens a session's page (set by LiveStatusSync, which sits inside the router). */
  open: ((sessionId: string) => void) | null;
  replace: (list: LiveStatusEntry[]) => void;
  end: (sessionId: string) => void;
  setOpen: (open: ((sessionId: string) => void) | null) => void;
  clear: () => void;
}

export const useLiveStatus = create<LiveStatusState>((set) => ({
  sessions: {},
  ended: {},
  open: null,
  replace: (list) => set((s) => ({ sessions: Object.fromEntries(list.filter((e) => !s.ended[e.id]).map((e) => [e.id, e])) })),
  end: (sessionId) => set((s) => {
    const { [sessionId]: _gone, ...rest } = s.sessions;
    return { sessions: rest, ended: { ...s.ended, [sessionId]: true } };
  }),
  setOpen: (open) => set({ open }),
  clear: () => set({ sessions: {}, ended: {} }),
}));

const matches = (e: LiveStatusEntry, t: LiveTarget) =>
  t.type === 'member' ? e.hostId === t.id : t.type === 'event' ? e.eventId === t.id : e.spaceId === t.id;

/** The newest live session for a member, event or Space, or null. */
export function liveSessionFor(sessions: Record<string, LiveStatusEntry>, t: LiveTarget | null | undefined): LiveStatusEntry | null {
  if (!t?.id) return null;
  let best: LiveStatusEntry | null = null;
  for (const e of Object.values(sessions)) if (matches(e, t) && (!best || e.startedAt > best.startedAt)) best = e;
  return best;
}

/** Re-renders only when this entity's live session changes. */
export function useLiveFor(t: LiveTarget | null | undefined): LiveStatusEntry | null {
  const type = t?.type;
  const id = t?.id;
  return useLiveStatus((s) => liveSessionFor(s.sessions, type && id ? { type, id } : null));
}

/** Is this session still live, as far as this page knows? */
export function useSessionStillLive(sessionId: string): boolean {
  return useLiveStatus((s) => !s.ended[sessionId]);
}
