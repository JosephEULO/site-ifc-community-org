/**
 * View as a member level (Joey, Nov 28, 2026: "as a Super Admin, to be able to view the site as a Free Member, Emerging
 * Member, Talent Member, and Studio Member", then "Yes, all five"). Behind the view_as switch, which starts off.
 *
 * A Super Admin picks a level in the profile menu; until they exit, the site treats them as a plain member of that tier
 * for everything it decides in the browser: tier checks (membership/tiers.ts tierFor, moduleAccess.ts accessFor) and role
 * checks (permissions: isSuperAdmin, canModerate and the rest answer as a member, so admin links and buttons go away).
 * Every call to the data service carries X-View-As (api/cloudflareClient.ts), so it answers as that tier and refuses
 * changes. The choice lasts across pages and reloads in this tab (sessionStorage) and ends on Exit, on sign-out, and when
 * the signed-in account isn't a Super Admin (ViewAsSync).
 *
 * The switcher and the banner read the REAL role (isRealSuperAdmin, useRealViewer), so Exit always stays in reach.
 * This file imports no app code at run time (types only), so tiers.ts and permissions can use it without a cycle.
 */
import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';
import type { Tier } from '../membership/tiers';
import type { Viewer } from '../types';

export type ViewAsTier = Tier['id'];

/** The five levels, lowest first (the same order and ids as TIERS). */
export const VIEW_AS_TIERS: readonly ViewAsTier[] = ['community', 'storyteller', 'talent', 'filmmaker', 'studio'];

export const isViewAsTier = (v: unknown): v is ViewAsTier => typeof v === 'string' && (VIEW_AS_TIERS as readonly string[]).includes(v);

const safeSession: StateStorage = {
  getItem: (name) => { try { return window.sessionStorage.getItem(name); } catch { return null; } },
  setItem: (name, value) => { try { window.sessionStorage.setItem(name, value); } catch { /* ignore */ } },
  removeItem: (name) => { try { window.sessionStorage.removeItem(name); } catch { /* ignore */ } },
};

interface ViewAsState {
  /** The level being viewed, or null when not viewing. */
  tier: ViewAsTier | null;
  /** The Super Admin who picked it: only their own account is treated as that level. */
  memberId: string | null;
  start: (memberId: string, tier: ViewAsTier) => void;
  stop: () => void;
}

export const useViewAsStore = create<ViewAsState>()(
  persist(
    (set) => ({
      tier: null,
      memberId: null,
      start: (memberId, tier) => set(isViewAsTier(tier) && memberId ? { tier, memberId } : { tier: null, memberId: null }),
      stop: () => set({ tier: null, memberId: null }),
    }),
    {
      name: 'ifc-view-as-v1',
      storage: createJSONStorage(() => safeSession),
      partialize: (s) => ({ tier: s.tier, memberId: s.memberId }),
      // A stored value that isn't one of the five levels (or has no account) is dropped.
      merge: (stored, current) => {
        const s = (stored ?? {}) as Partial<ViewAsState>;
        return isViewAsTier(s.tier) && typeof s.memberId === 'string' && s.memberId
          ? { ...current, tier: s.tier, memberId: s.memberId }
          : { ...current, tier: null, memberId: null };
      },
    },
  ),
);

/** The level being viewed, whoever's account (for the X-View-As header; the data service ignores it for anyone but a Super Admin). */
export function activeViewAs(): ViewAsTier | null {
  return useViewAsStore.getState().tier;
}

/** The level this member is being viewed as, or null. Only the Super Admin who picked it is ever treated as a level. */
export function viewAsTierFor(memberId: string | null | undefined): ViewAsTier | null {
  const { tier, memberId: who } = useViewAsStore.getState();
  return tier && memberId && who === memberId ? tier : null;
}

/** Ends View as. */
export function stopViewAs() {
  useViewAsStore.getState().stop();
}

/**
 * The viewer as the site should treat it: while its member is viewed as a level, a plain member (no team role, no
 * Room moderation). Anyone else's viewer comes back unchanged (the same object).
 */
export function asViewedBy(viewer: Viewer): Viewer {
  const m = viewer.member;
  if (!m || !viewAsTierFor(m.id)) return viewer;
  return { ...viewer, member: { ...m, platformRole: 'member', moderatesRoom: false }, moderatedSpaceIds: [] };
}
