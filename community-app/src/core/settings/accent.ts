/**
 * Accent colours (Joey, 2026-11-27: "allowing members to choose their own colors to make the Indie Film Collective
 * community their own"). A short set, so every colour is checked for readability in both themes
 * (src/test/accent.test.ts). A member's pick changes only what they see: buttons, links, the selected menu item and
 * tab, highlights and switches. The logo, badges, passes and role colours keep the brand gold.
 *
 * The colours themselves are in styles.css ([data-accent=...]); this list must match it. Gold is the default and puts
 * no attribute on <html>. Behind the member_accent module, which starts off: while it's off everyone sees gold and the
 * picker is hidden, and saved picks come back when it's switched on.
 */
import { useEffect } from 'react';
import { adminStore } from '../api/adminStore';
import { useSession } from '../auth/session';
import { useViewer } from '../auth/useViewer';
import { settingsFor, settingsKey, useSettingsStore } from './settingsStore';
import { DEFAULT_ACCENT, isAccent, type AccentChoice } from './accentColors';

export { ACCENTS, ACCENT_IDS, DEFAULT_ACCENT, isAccent, type AccentChoice } from './accentColors';

/** Whether members can pick a colour now (the member_accent switch). */
export function useAccentModuleOn(): boolean {
  useSession((s) => s.storeVersion); // re-read the switch when Admin changes it
  return adminStore.isModuleOn('member_accent');
}

/** The accent to show for the current person: their pick while the module is on, gold otherwise. */
export function useAccent(): AccentChoice {
  const { viewer } = useViewer();
  const on = useAccentModuleOn();
  const choice = useSettingsStore((s) => settingsFor(s.byMember, settingsKey(viewer.member?.id)).accent);
  return on && isAccent(choice) ? choice : DEFAULT_ACCENT;
}

/** Puts the accent on <html> (data-accent), so the accent tokens in styles.css switch everywhere at once. */
export function AccentController() {
  const accent = useAccent();
  useEffect(() => {
    const root = document.documentElement;
    if (accent === DEFAULT_ACCENT) delete root.dataset.accent;
    else root.dataset.accent = accent;
  }, [accent]);
  return null;
}
