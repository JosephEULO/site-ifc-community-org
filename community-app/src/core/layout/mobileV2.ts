/**
 * Consistent phone and tablet layout (mobile_layout_v2, owner's OK Dec 13, 2026, from the mobile audit in
 * docs/audits/mobile-2026-12-13). One set of rules for iPhones and the iPad mini:
 *   - one page title size per screen size (32 / 40 / 48px), from the shared page headers;
 *   - photo headers capped at 220px on a phone and 300px on an iPad, and no empty picture blocks;
 *   - filter and tab rows on one line that scrolls sideways (ChipRow, TabList, StudioTabs);
 *   - three button heights (36 / 44 / 52px) and a 44pt hit area for everything you tap;
 *   - the chat button kept clear of the page, hidden in Messages and while typing;
 *   - an upright iPad mini (744px) gets two-column grids and a centred 680px reading column;
 *   - Live now becomes a slim strip on every page but Home.
 *
 * The rules themselves are CSS in styles.css under [data-m2] on <html>; the shared pieces only add class names
 * (ifc-page-title, ifc-hero, ifc-chip-row, ifc-hit, ifc-btn-*) that do nothing while the switch is off, so the site
 * looks exactly as before until a Super Admin turns it on. Light and dark themes and accents are untouched.
 */
import { useEffect } from 'react';
import { useLocation } from 'react-router';
import { adminStore } from '../api/adminStore';
import { useSession } from '../auth/session';

/** Whether the consistent phone and tablet layout is on (the mobile_layout_v2 switch). */
export function useMobileLayoutV2(): boolean {
  useSession((s) => s.storeVersion); // re-read the switch when Admin changes it
  return adminStore.isModuleOn('mobile_layout_v2');
}

/** Something you type in: while focus is in one, the chat button steps aside. */
export function isTypingTarget(el: Element | null): boolean {
  if (!el) return false;
  if (el instanceof HTMLTextAreaElement || el.getAttribute('contenteditable') === 'true' || (el as HTMLElement).isContentEditable) return true;
  if (el instanceof HTMLInputElement) return !['button', 'checkbox', 'radio', 'range', 'submit', 'reset', 'file', 'color', 'image'].includes(el.type);
  return false;
}

/**
 * Puts the switch on <html> (data-m2), with data-m2-page (home, messages or other) and data-m2-typing while the
 * person is typing, so the CSS rules switch on everywhere at once. Removes all three when the switch is off.
 */
export function MobileLayoutController() {
  const on = useMobileLayoutV2();
  const { pathname } = useLocation();
  const page = pathname === '/' ? 'home' : pathname === '/messages' || pathname.startsWith('/messages/') ? 'messages' : 'other';
  useEffect(() => {
    const root = document.documentElement;
    if (!on) {
      delete root.dataset.m2;
      delete root.dataset.m2Page;
      delete root.dataset.m2Typing;
      return;
    }
    root.dataset.m2 = 'on';
    root.dataset.m2Page = page;
  }, [on, page]);
  useEffect(() => {
    if (!on) return;
    const root = document.documentElement;
    const sync = () => {
      if (isTypingTarget(document.activeElement)) root.dataset.m2Typing = 'on';
      else delete root.dataset.m2Typing;
    };
    // Focus leaving one field for another fires focusout first, so check once focus has landed.
    const later = () => { setTimeout(sync, 0); };
    document.addEventListener('focusin', sync);
    document.addEventListener('focusout', later);
    sync();
    return () => {
      document.removeEventListener('focusin', sync);
      document.removeEventListener('focusout', later);
      delete root.dataset.m2Typing;
    };
  }, [on]);
  return null;
}
