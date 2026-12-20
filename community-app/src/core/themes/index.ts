/**
 * Member themes (THEMES-001, owner Dec 2026: "I want to create a set of appearance choices with colors that complement each
 * other for users to choose from", then "Give me two more light options" and "Can we make the clapperboard in the logo
 * change color too depending on what the user chooses?"). Behind the member_themes switch, which starts off.
 *
 * Switch off: nothing here does anything; the dark / light / system choice and the accent picker work as before.
 * Switch on: a member's chosen theme (./themes.ts) sets the colour tokens on <html> (inline, so they win over the
 * layout and accent rules) and data-theme to the theme's mode; the accent picker is hidden while a theme other than
 * Golden Hour is chosen, and the logo uses that theme's recoloured files. "Not chosen" (null) keeps the old choice.
 *
 * The choice is kept in this browser (so the first paint is right, via index.html's script and THEME_BOOT_KEY) and on
 * the member's account (GET and PUT /me/theme on the Cloudflare data service).
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect } from 'react';
import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';
import { adminStore } from '../api/adminStore';
import { chooseBackend } from '../api/chooseBackend';
import { useSession } from '../auth/session';
import { useViewer } from '../auth/useViewer';
import { settingsKey } from '../settings/settingsStore';
import * as cf from './cloudflareThemes';
import * as mock from './mockThemes';
import * as live from './supabaseThemes';
import { DEFAULT_THEME, THEME_BOOT_KEY, isThemeId, themeById, themeTokens, type ThemeBoot, type ThemeId } from './themes';

export * from './themes';
export { resetDemoThemes } from './mockThemes';

const api = chooseBackend({ getMyTheme: mock.getMyTheme, saveMyTheme: mock.saveMyTheme }, live, cf);
export const { getMyTheme, saveMyTheme } = api;

const safeStorage: StateStorage = {
  getItem: (name) => { try { return window.localStorage.getItem(name); } catch { return null; } },
  setItem: (name, value) => { try { window.localStorage.setItem(name, value); } catch { /* ignore */ } },
  removeItem: (name) => { try { window.localStorage.removeItem(name); } catch { /* ignore */ } },
};

/** Each person's chosen theme in this browser (key: member id or "visitor"); missing means not chosen. */
export const useThemeChoiceStore = create<{ byMember: Record<string, ThemeId | null>; set: (key: string, id: ThemeId | null) => void; reset: () => void }>()(
  persist(
    (set) => ({
      byMember: {},
      set: (key, id) => set((st) => ({ byMember: { ...st.byMember, [key]: id } })),
      reset: () => set({ byMember: {} }),
    }),
    { name: 'ifc-member-themes-v1', storage: createJSONStorage(() => safeStorage) },
  ),
);

/** Whether members can choose a theme now (the member_themes switch). */
export function useThemesModuleOn(): boolean {
  useSession((s) => s.storeVersion); // re-read the switch when Admin changes it
  return adminStore.isModuleOn('member_themes');
}

/** The current person's chosen theme in this browser, whatever the switch says (null: not chosen). */
export function useChosenTheme(): ThemeId | null {
  const { viewer } = useViewer();
  const saved = useThemeChoiceStore((s) => s.byMember[settingsKey(viewer.member?.id)]);
  return isThemeId(saved) ? saved : null;
}

/** The theme to show now: the chosen one while the switch is on, otherwise null (the app as it was). */
export function useActiveTheme(): ThemeId | null {
  const on = useThemesModuleOn();
  const chosen = useChosenTheme();
  return on ? chosen : null;
}

/** Chooses a theme: shown at once, kept in this browser, then saved to the account (put back if the save fails). */
export function useChooseTheme() {
  const { viewer, account } = useViewer();
  const qc = useQueryClient();
  const key = settingsKey(viewer.member?.id);
  const setChoice = useThemeChoiceStore((s) => s.set);
  return useCallback(async (id: ThemeId) => {
    const before = useThemeChoiceStore.getState().byMember[key] ?? null;
    setChoice(key, id);
    if (!viewer.member) return { ok: true as const, value: id };
    // The account copy says the same from now on, so a refetch while saving can't put the old theme back.
    qc.setQueryData(['my-theme', account.id], { theme: id });
    const r = await saveMyTheme(viewer, id);
    if (!r.ok) {
      const back = isThemeId(before) ? before : null;
      setChoice(key, back);
      qc.setQueryData(['my-theme', account.id], { theme: back });
    }
    return r;
  }, [viewer, account.id, qc, key, setChoice]);
}

/** Reads the member's saved theme from their account once the switch is on, so another browser shows it too. */
export function ThemeSync() {
  const { viewer, account } = useViewer();
  const on = useThemesModuleOn();
  const setChoice = useThemeChoiceStore((s) => s.set);
  const { data } = useQuery({
    queryKey: ['my-theme', account.id],
    queryFn: async () => ({ theme: await getMyTheme(viewer) }), // react-query needs a value; undefined means "nothing read"
    enabled: on && Boolean(viewer.member),
    staleTime: 5 * 60_000,
  });
  useEffect(() => {
    const theme = data?.theme;
    if (!viewer.member || theme === undefined) return;
    const key = settingsKey(viewer.member.id);
    if ((useThemeChoiceStore.getState().byMember[key] ?? null) !== theme) setChoice(key, theme);
  }, [data, viewer.member, setChoice]);
  return null;
}

const THEMED_VARS = new Set(Object.keys(themeTokens('noir')));

/** Puts the active theme's tokens on <html>, and keeps this browser's first-paint copy (index.html) in step. */
export function applyTheme(id: ThemeId | null) {
  const root = document.documentElement;
  const had = Boolean(root.dataset.palette);
  for (const name of THEMED_VARS) root.style.removeProperty(name);
  if (id && id !== DEFAULT_THEME) {
    const vars = themeTokens(id);
    for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value);
    root.dataset.palette = id;
    try { window.localStorage.setItem(THEME_BOOT_KEY, JSON.stringify({ id, mode: themeById(id).mode, vars } satisfies ThemeBoot)); } catch { /* ignore */ }
  } else {
    delete root.dataset.palette;
    try { window.localStorage.removeItem(THEME_BOOT_KEY); } catch { /* ignore */ }
  }
  // The browser bar colour: the theme's page colour, and back to the default once a theme is let go of. Untouched otherwise.
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta && (id || had)) meta.setAttribute('content', id ? themeById(id).bg : '#0b0b0d');
}

/** Applies the active theme's colours (data-theme itself follows useTheme, in ThemeController). */
export function PaletteController() {
  const active = useActiveTheme();
  useEffect(() => { applyTheme(active); }, [active]);
  return null;
}
