import { useEffect, useState } from 'react';
import { useViewer } from '../auth/useViewer';
import { resolveTheme, settingsFor, settingsKey, useSettingsStore, type ThemeChoice } from './settingsStore';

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

/** The current member's theme choice and the theme actually shown. */
export function useTheme(): { choice: ThemeChoice; theme: 'dark' | 'light' } {
  const { viewer } = useViewer();
  const byMember = useSettingsStore((s) => s.byMember);
  const choice = settingsFor(byMember, settingsKey(viewer.member?.id)).theme;
  const theme = resolveTheme(choice, useDeviceDark());
  return { choice, theme };
}

/** Puts the current theme on <html> so every token switches at once. */
export function ThemeController() {
  const { theme } = useTheme();
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  return null;
}
