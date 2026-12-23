import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { hasHint, hintsOn } from '@/core/tour';
import { useViewer } from '@/core/auth/useViewer';
import { useT } from '@/core/i18n';
import { useTourState } from './TourHost';
import { isRtl } from '@/design-system';

const HOLD_MS = 500;

/**
 * Link descriptions (switch link_hints, owner, Dec 2026) for one main menu link: a short line about where it goes. On a
 * computer it shows while the link is pointed at or has keyboard focus (Escape hides it); on a touch screen, press and
 * hold the link. Screen readers read it as the link's description. Members can turn it off in Settings.
 *
 * Spread `props` on the link and render `node` next to it. Every link also gets data-tour={id}, which the guided tour
 * uses to find it.
 */
export function useNavHint(id: string) {
  const { t } = useT('tour');
  const { viewer } = useViewer();
  const { data } = useTourState();
  const descId = useId();
  const [open, setOpen] = useState(false);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const held = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const on = hintsOn() && Boolean(viewer.member) && (data?.showHints ?? true) && hasHint(id);

  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    const away = () => setOpen(false);
    window.addEventListener('keydown', esc);
    window.addEventListener('scroll', away, true);
    return () => { window.removeEventListener('keydown', esc); window.removeEventListener('scroll', away, true); };
  }, [open]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  if (!on) return { props: { 'data-tour': id }, node: null };
  const text = t(`hints.${id}`);
  const show = (el: Element) => { setRect(el.getBoundingClientRect()); setOpen(true); };
  const props = {
    'data-tour': id,
    'aria-describedby': descId,
    onMouseEnter: (e: React.MouseEvent) => show(e.currentTarget),
    onMouseLeave: () => { if (!held.current) setOpen(false); },
    onFocus: (e: React.FocusEvent) => show(e.currentTarget),
    onBlur: () => setOpen(false),
    onTouchStart: (e: React.TouchEvent) => {
      const el = e.currentTarget;
      held.current = false;
      timer.current = setTimeout(() => { held.current = true; show(el); }, HOLD_MS);
    },
    onTouchEnd: () => { if (timer.current) clearTimeout(timer.current); },
    onTouchMove: () => { if (timer.current) clearTimeout(timer.current); },
    // A long press shows the description instead of following the link or opening the browser's menu.
    onContextMenu: (e: React.MouseEvent) => { if (held.current) e.preventDefault(); },
    onClickCapture: (e: React.MouseEvent) => { if (held.current) { e.preventDefault(); e.stopPropagation(); held.current = false; } },
  };
  const style: React.CSSProperties = rect
    ? (typeof window !== 'undefined' && window.innerWidth >= 768
      ? { top: rect.top + rect.height / 2, ...(isRtl() ? { right: window.innerWidth - rect.left + 8 } : { left: rect.right + 8 }), transform: 'translateY(-50%)' }
      : { top: Math.max(8, rect.top - 8), left: 12, right: 12, transform: 'translateY(-100%)' })
    : {};
  const node = createPortal(
    <div id={descId} role="tooltip" hidden={!open} style={style}
      className="pointer-events-none fixed z-[80] max-w-xs border border-line bg-surface px-3 py-2 text-xs leading-snug text-text shadow-lg">
      {text}
    </div>,
    document.body,
  );
  return { props, node };
}
