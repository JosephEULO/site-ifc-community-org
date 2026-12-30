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

/**
 * A role to view the site as (SA-001, owner, Dec 22, 2026: "In my Profile VIEW AS, I need a View as Moderator, and a View
 * as Sponsor, and a View as Space Admin"). Read-only previews, like the levels; they never grant anything.
 *   moderator   - a community Moderator (platform_role 'moderator'): the team's moderation rights, no Admin.
 *   sponsor     - a member who picked the Sponsor role category (ROLES-002). That role carries no rights of its own, so
 *                 the site treats a Sponsor as a plain free member; this view shows exactly that.
 *   space_admin - a Space's own moderator (the owner's "Room Admin", space_moderators): previewed as the admin of every
 *                 Space, so a Space's admin tools show on whichever Space is opened. No community-wide rights.
 * Each is viewed at the free member tier (Community) for tier rules: roles and tiers are separate.
 */
export type ViewAsRole = 'moderator' | 'sponsor' | 'space_admin';

/** A level to view the site as: Visitor (signed out; Joey, Nov 29: "add a view as a visitor to the view as list"), one
 *  of the five member tiers, or one of the roles. */
export type ViewAsTier = Tier['id'] | 'visitor' | ViewAsRole;

/** The roles, in the menu's order. */
export const VIEW_AS_ROLES: readonly ViewAsRole[] = ['moderator', 'sponsor', 'space_admin'];

/** Visitor, then the five tiers lowest first (the same order and ids as TIERS), then the roles. */
export const VIEW_AS_TIERS: readonly ViewAsTier[] = ['visitor', 'community', 'storyteller', 'talent', 'filmmaker', 'studio', ...VIEW_AS_ROLES];

export const isViewAsRole = (v: unknown): v is ViewAsRole => typeof v === 'string' && (VIEW_AS_ROLES as readonly string[]).includes(v);

/** The paths that read who is really signed in. Viewing as a Visitor leaves them alone, so the session and the way back stay. */
const REAL_SESSION_PATHS = new Set(['/viewer', '/me', '/auth/sign-out', '/auth/sign-out-everywhere']);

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
      // A stored value that isn't one of the levels or roles (or has no account) is dropped.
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

/** The level being viewed for a data call to this path (the X-View-As header), or null. Calls that read who is really
 *  signed in carry no Visitor level, so a Super Admin viewing as a Visitor stays signed in. */
export function viewAsLevelForCall(path: string): ViewAsTier | null {
  const tier = activeViewAs();
  // Logging View as itself (audit M4) is the real Super Admin speaking, never the level being viewed.
  if (path.startsWith('/admin/view-as/')) return null;
  if (tier === 'visitor' && REAL_SESSION_PATHS.has(path.split('?')[0]!)) return null;
  return tier;
}

/** The level this member is being viewed as (Visitor included), or null. Only the Super Admin who picked it. */
export function viewAsLevelFor(memberId: string | null | undefined): ViewAsTier | null {
  const { tier, memberId: who } = useViewAsStore.getState();
  return tier && memberId && who === memberId ? tier : null;
}

/** The member tier this member is treated as while viewing, or null. A Visitor counts as the free tier here, though the
 *  site shows a Visitor no member at all (asViewedBy). */
export function viewAsTierFor(memberId: string | null | undefined): Tier['id'] | null {
  const level = viewAsLevelFor(memberId);
  return level === 'visitor' || isViewAsRole(level) ? 'community' : level;
}

/** The role this member is being viewed as (Moderator, Sponsor, Space Admin), or null. Only the Super Admin who picked it. */
export function viewAsRoleFor(memberId: string | null | undefined): ViewAsRole | null {
  const level = viewAsLevelFor(memberId);
  return isViewAsRole(level) ? level : null;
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
  const level = m ? viewAsLevelFor(m.id) : null;
  if (!m || !level) return viewer;
  // Visitor: signed out, as the site shows someone who isn't signed in.
  if (level === 'visitor') return { member: null, spaceIds: [], labApplication: 'not_applied', moderatedSpaceIds: [] };
  // Moderator: the team role, never Super Admin. Space Admin: a plain member who looks after Spaces (permissions treat
  // them as the admin of every Space while viewing). Sponsor and the tiers: a plain member.
  const platformRole = level === 'moderator' ? 'moderator' : 'member';
  return { ...viewer, member: { ...m, platformRole, moderatesRoom: level === 'space_admin' }, moderatedSpaceIds: [] };
}
