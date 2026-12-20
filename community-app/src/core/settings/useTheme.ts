import { useEffect, useState } from 'react';
import { useViewer } from '../auth/useViewer';
import { resolveTheme, settingsFor, settingsKey, useSettingsStore, type ThemeChoice } from './settingsStore';
import { themeById, useActiveTheme } from '../themes';

const darkQuery = () => {
  try { return typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: dark)') : null; } catch { return null; }
};

/** Whether the device asks for a dark appearance, kept up to date. */
function useDeviceDark(): boolean {
  const [dark, setDark] = useState(() => darkQuery()?.matches ?? true);
  useEffect(() => {
    const q = darkQuery();
    if (!q) return;
    const onChange = () => setDark(q.matches);
    q.addEventListener?.('change', onChange);
    return () => q.removeEventListener?.('change', onChange);
  }, []);
  return dark;
}

/**
 * The current member's theme choice and the theme actually shown. While the member_themes switch is on and they have
 * chosen a colour theme (src/core/themes), the theme shown is that theme's mode (dark or light).
 */
export function useTheme(): { choice: ThemeChoice; theme: 'dark' | 'light' } {
  const { viewer } = useViewer();
  const byMember = useSettingsStore((s) => s.byMember);
  const choice = settingsFor(byMember, settingsKey(viewer.member?.id)).theme;
  const deviceTheme = resolveTheme(choice, useDeviceDark());
  const palette = useActiveTheme();
  return { choice, theme: palette ? themeById(palette).mode : deviceTheme };
}

/** Puts the current theme on <html> so every token switches at once. */
export function ThemeController() {
  const { theme } = useTheme();
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  return null;
}
