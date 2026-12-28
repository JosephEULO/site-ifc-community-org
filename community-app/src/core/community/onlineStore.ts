/**
 * Who is online right now, and whether every member photo shows it. One presence connection feeds this list for the
 * whole app (<OnlinePresence /> in the app shell), so a page full of photos reads one set and makes no extra requests.
 * Members who switched off "Show when I'm online" are never in it.
 */
import { create } from 'zustand';
import { adminStore } from '../api/adminStore';
import { useSession } from '../auth/session';

export const useOnline = create<{ ids: Set<string>; set: (ids: Set<string>) => void }>((set) => ({ ids: new Set(), set: (ids) => set({ ids }) }));

/**
 * The online_dots switch (Joey, 2026-11-27: "the green dot needs to show on the profile photo every one its shown").
 * While it's on, the shared member photo draws the dot itself, and the hand-placed dots beside some photos step aside.
 * Starts off. Re-checked whenever an Admin change bumps the session.
 */
export function useOnlineDotsOn(): boolean {
  useSession((s) => s.storeVersion);
  return adminStore.isModuleOn('online_dots');
}
