import { create } from 'zustand';
import { persist, createJSONStorage, type StateStorage } from 'zustand/middleware';
import { demoAccounts } from './demoAccounts';

/** localStorage can be missing or blocked (private windows, previews); never let that break the app. */
const safeStorage: StateStorage = {
  getItem: (name) => {
    try { return window.localStorage.getItem(name); } catch { return null; }
  },
  setItem: (name, value) => {
    try { window.localStorage.setItem(name, value); } catch { /* ignore */ }
  },
  removeItem: (name) => {
    try { window.localStorage.removeItem(name); } catch { /* ignore */ }
  },
};

interface SessionState {
  accountId: string;
  setAccount: (id: string) => void;
}

export const useSession = create<SessionState>()(
  persist(
    (set) => ({
      accountId: 'member',
      setAccount: (id) => {
        if (demoAccounts.some((a) => a.id === id)) set({ accountId: id });
      },
    }),
    { name: 'ifc-demo-session', storage: createJSONStorage(() => safeStorage) },
  ),
);

export function currentAccount(accountId: string) {
  return demoAccounts.find((a) => a.id === accountId) ?? demoAccounts[0]!;
}
