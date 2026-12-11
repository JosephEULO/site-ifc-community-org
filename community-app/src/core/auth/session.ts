import { create } from 'zustand';
import { persist, createJSONStorage, type StateStorage } from 'zustand/middleware';
import { demoAccounts, type DemoAccount } from './demoAccounts';
import { t } from '@/core/i18n';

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

export const JOINED_ACCOUNT_ID = 'joined';

/**
 * storeVersion counts from a big base so the query client can tell it apart from any other number in a query key
 * (pages and limits never get near it). See core/queryClient.ts: the version part of a key is left out of the key's
 * identity, so a write refreshes the data in place instead of blanking the screen (code check H1, the blink).
 */
export const STORE_VERSION_BASE = 1_000_000_000;
export const isStoreVersion = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x) && x >= STORE_VERSION_BASE;

interface SessionState {
  accountId: string;
  /** Member created through the demo join flow in this browser, if any. */
  joinedMemberId: string | null;
  /** Increments whenever the demo store changes, so screens re-read profiles. Not persisted. */
  storeVersion: number;
  bumpStore: () => void;
  setAccount: (id: string) => void;
  signInAsJoined: (memberId: string) => void;
  clearJoined: () => void;
}

export const useSession = create<SessionState>()(
  persist(
    (set, get) => ({
      accountId: 'member',
      joinedMemberId: null,
      storeVersion: STORE_VERSION_BASE,
      bumpStore: () => set((st) => ({ storeVersion: st.storeVersion + 1 })),
      setAccount: (id) => {
        if (demoAccounts.some((a) => a.id === id) || (id === JOINED_ACCOUNT_ID && get().joinedMemberId)) set({ accountId: id });
      },
      signInAsJoined: (memberId) => set({ joinedMemberId: memberId, accountId: JOINED_ACCOUNT_ID }),
      clearJoined: () => set({ joinedMemberId: null, accountId: 'member' }),
    }),
    {
      name: 'ifc-demo-session',
      storage: createJSONStorage(() => safeStorage),
      partialize: (st) => ({ accountId: st.accountId, joinedMemberId: st.joinedMemberId }),
    },
  ),
);

export function joinedAccount(memberId: string): DemoAccount {
  return { id: JOINED_ACCOUNT_ID, label: t('core:DemoAccounts.joined.label'), description: t('core:DemoAccounts.joined.description'), memberId };
}

export function currentAccount(accountId: string, joinedMemberId: string | null = null): DemoAccount {
  if (accountId === JOINED_ACCOUNT_ID && joinedMemberId) return joinedAccount(joinedMemberId);
  return demoAccounts.find((a) => a.id === accountId) ?? demoAccounts[0]!;
}
