/**
 * The layout module (Joey, 2026-11-15: the site felt "cluttered" and "busy"). Three layouts share every page and
 * feature; only how they look and how much is on screen at once changes:
 *   studio  - Joey's own mockups: charcoal and gold, photo headers, a top bar with search, messages and the
 *             user menu. The default.
 *   calm    - grouped side menu, quieter labels, fewer frames and lines, a lighter Home page.
 *   classic - the earlier look: every menu item listed, uppercase labels, framed cards, the big Home banner.
 * UI-001 (owner, 2026-12-22): Settings > Appearance no longer offers a layout choice; everyone sees the site default
 * (Studio). A choice saved in this browser before then is dropped (store version 1). The site-wide default can still
 * be changed at build time with VITE_DEFAULT_LAYOUT=calm or =classic, so another look comes back without a code change.
 */
import { useEffect } from 'react';
import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';

export type LayoutChoice = 'studio' | 'calm' | 'classic';
export const LAYOUTS: readonly LayoutChoice[] = ['studio', 'calm', 'classic'];

export function defaultLayout(): LayoutChoice {
  const fromBuild = (import.meta.env?.VITE_DEFAULT_LAYOUT as string | undefined)?.trim();
  return fromBuild === 'classic' || fromBuild === 'calm' ? fromBuild : 'studio';
}

const safeStorage: StateStorage = {
  getItem: (name) => { try { return window.localStorage.getItem(name); } catch { return null; } },
  setItem: (name, value) => { try { window.localStorage.setItem(name, value); } catch { /* ignore */ } },
  removeItem: (name) => { try { window.localStorage.removeItem(name); } catch { /* ignore */ } },
};

interface LayoutState {
  /** null: the site default applies. Not saved and not set by the app any more (UI-001); tests set it directly. */
  choice: LayoutChoice | null;
  /** Which side-menu groups are open, by group id (calm layout). */
  openGroups: Record<string, boolean>;
  setGroupOpen: (id: string, open: boolean) => void;
}

export const useLayoutStore = create<LayoutState>()(
  persist(
    (set) => ({
      choice: null,
      openGroups: {},
      setGroupOpen: (id, open) => set((s) => ({ openGroups: { ...s.openGroups, [id]: open } })),
    }),
    {
      name: 'ifc-layout-v1',
      storage: createJSONStorage(() => safeStorage),
      // Version 1 (UI-001): only the open menu groups are kept; a Calm or Classic pick saved earlier is dropped.
      version: 1,
      partialize: (s) => ({ openGroups: s.openGroups }),
      migrate: (old) => ({ openGroups: (old as Partial<LayoutState> | null)?.openGroups ?? {} }),
    },
  ),
);

/** The layout to show now. */
export function useLayout(): LayoutChoice {
  return useLayoutStore((s) => s.choice) ?? defaultLayout();
}

/** Puts the layout on <html> (data-layout), so the calm styles in styles.css switch on everywhere at once. */
export function LayoutController() {
  const layout = useLayout();
  useEffect(() => {
    document.documentElement.dataset.layout = layout;
  }, [layout]);
  return null;
}
