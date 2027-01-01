import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation } from 'react-router';
import { create } from 'zustand';
import { activeStops, getTourState, hintsOn, pathSkipsTour, saveTourState, tourOn, type TourPatch } from '@/core/tour';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { useT } from '@/core/i18n';
import { Button, isRtl } from '@/design-system';
import { useWelcomeGates } from '@/features/welcome/useWelcomeGates';

/** Whether the tour is showing, and at which stop. Help's "Replay the tour" opens it. */
export const useTour = create<{ open: boolean; index: number; show: (index?: number) => void; close: () => void; go: (index: number) => void }>((set) => ({
  open: false, index: 0,
  show: (index = 0) => set({ open: true, index }),
  close: () => set({ open: false }),
  go: (index) => set({ index }),
}));

export const tourStateKey = (accountId: string) => ['tour-me', accountId];

/**
 * The member's tour place and Settings choices, shared by the tour, the link descriptions and Settings. Read only while
 * guided_tour or link_hints is on: with both off nothing asks the server (no GET /tour/me), as before either existed.
 */
export function useTourState() {
  const { viewer, account } = useViewer();
  useSession((s) => s.storeVersion); // follow the switches
  const enabled = Boolean(viewer.member) && (tourOn() || hintsOn());
  return useQuery({ queryKey: tourStateKey(account.id), queryFn: () => getTourState(viewer), enabled, staleTime: 60_000 });
}

/** Saves a change to the tour place or a Settings choice and keeps the shared copy in step. */
export function useSaveTour() {
  const { viewer, account } = useViewer();
  const qc = useQueryClient();
  return useCallback(async (patch: TourPatch) => {
    const r = await saveTourState(viewer, patch);
    if (r.ok) qc.setQueryData(tourStateKey(account.id), r.value);
    return r;
  }, [viewer, account.id, qc]);
}

/**
 * Guided tour (switch guided_tour, owner, Dec 2026). Order (WELCOME-001, Dec 19, 2026): the Kindness Code, then the
 * required profile, then the tour. Being mounted inside the welcome gate is not enough for that: the gate shows its
 * pages unchanged on the pages it leaves open (the join page, Settings, Help ...), and a member is signed in while still
 * on the join page. So the tour reads the gates itself (useWelcomeGates): it starts, and is drawn, only once both are done
 * and never on the welcome, join or sign-in pages (pathSkipsTour). A tour already open waits, hidden, while the member is
 * on such a page. It starts by itself once for a member who hasn't finished or skipped it and hasn't turned it off in
 * Settings, and picks up at the stop they reached.
 */
export function TourHost() {
  const { viewer } = useViewer();
  useSession((s) => s.storeVersion); // follow the switches
  const { pathname } = useLocation();
  const { inGates } = useWelcomeGates();
  const { data } = useTourState();
  const { open, show } = useTour();
  const started = useRef(false);
  const on = tourOn() && Boolean(viewer.member);
  const clear = !inGates && !pathSkipsTour(pathname);
  // A tour opened from Help or the profile menu counts as started too: otherwise Skip closed it and, until that was
  // saved, it started by itself again (TOUR-002).
  useEffect(() => { if (open) started.current = true; }, [open]);
  useEffect(() => {
    if (!on || !clear || started.current || !data || open) return;
    if (data.finished || data.skipped || !data.showTour) return;
    started.current = true;
    show(Math.min(data.step, activeStops().length - 1));
  }, [on, clear, data, open, show]);
  if (!on || !open || !clear) return null;
  return <TourOverlay />;
}

/** Whether the guided tour is on screen right now (the welcome extras step aside while it is). */
export function useTourShowing(): boolean {
  const { viewer } = useViewer();
  useSession((s) => s.storeVersion);
  const open = useTour((s) => s.open);
  return open && tourOn() && Boolean(viewer.member);
}

/** The first menu item named by a stop that is on screen right now. */
function findTarget(ids: readonly string[]): HTMLElement | null {
  for (const id of ids) {
    for (const el of Array.from(document.querySelectorAll<HTMLElement>(`[data-tour="${id}"]`))) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return el;
    }
  }
  return null;
}

function TourOverlay() {
  const { t } = useT('tour');
  const { index, close, go } = useTour();
  const save = useSaveTour();
  const stops = activeStops();
  const stop = stops[Math.min(index, stops.length - 1)]!;
  const last = index >= stops.length - 1;
  const titleId = useId();
  const bodyId = useId();
  const dialog = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const returnTo = useRef<Element | null>(null);
  const [rect, setRect] = useState<DOMRect | null>(null);

  // Where the highlighted menu item is, kept up to date as the page scrolls or resizes.
  useLayoutEffect(() => {
    const measure = () => setRect(findTarget(stop.targets)?.getBoundingClientRect() ?? null);
    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => { window.removeEventListener('resize', measure); window.removeEventListener('scroll', measure, true); };
  }, [stop]);

  // Focus moves to each stop's heading, and back to where it was when the tour closes.
  useEffect(() => { returnTo.current = document.activeElement; return () => { (returnTo.current as HTMLElement | null)?.focus?.(); }; }, []);
  useEffect(() => { heading.current?.focus(); }, [index]);

  const move = (to: number) => { go(to); void save({ step: to }); };
  const finish = () => { close(); void save({ step: index, finished: true }); };
  const skip = () => { close(); void save({ step: index, skipped: true }); };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); skip(); return; }
    if (e.key !== 'Tab' || !dialog.current) return;
    // Keep keyboard focus inside the tour while it is open.
    const items = Array.from(dialog.current.querySelectorAll<HTMLElement>('button, a[href], [tabindex="0"]')).filter((el) => !el.hasAttribute('disabled'));
    if (!items.length) return;
    const first = items[0]!; const lastItem = items[items.length - 1]!;
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); lastItem.focus(); }
    else if (!e.shiftKey && document.activeElement === lastItem) { e.preventDefault(); first.focus(); }
  };

  // On wide screens the card sits beside the highlighted item; otherwise it is a sheet at the bottom of the screen.
  const wide = typeof window !== 'undefined' && window.innerWidth >= 768;
  const place: React.CSSProperties = rect && wide
    ? { top: Math.max(16, Math.min(rect.top, window.innerHeight - 320)), ...(isRtl() ? { right: Math.min(window.innerWidth - rect.left + 16, window.innerWidth - 400) } : { left: Math.min(rect.right + 16, window.innerWidth - 400) }) }
    : {};

  return createPortal(
    <div className="fixed inset-0 z-[90]" onKeyDown={onKeyDown}>
      {rect ? (
        <div aria-hidden className="pointer-events-none fixed rounded-lg ring-2 ring-tungsten motion-safe:transition-all motion-safe:duration-200"
          style={{ top: rect.top - 4, left: rect.left - 4, width: rect.width + 8, height: rect.height + 8, boxShadow: '0 0 0 9999px rgb(0 0 0 / 0.55)' }} />
      ) : <div aria-hidden className="fixed inset-0 bg-black/55" />}
      <div ref={dialog} role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={bodyId}
        className={rect && wide ? 'fixed w-[min(24rem,calc(100vw-2rem))] border border-line bg-surface p-5 shadow-xl' : 'fixed inset-x-3 bottom-3 mx-auto max-w-md border border-line bg-surface p-5 shadow-xl md:inset-x-0 md:bottom-auto md:top-1/3'}
        style={place}>
        <p className="label-caps text-muted">{t('progress', { n: index + 1, total: stops.length })}</p>
        <h2 id={titleId} ref={heading} tabIndex={-1} className="mt-1 font-display text-2xl outline-none">{t(`stops.${stop.id}.title`)}</h2>
        <p id={bodyId} className="mt-2 text-sm leading-relaxed text-muted">{t(`stops.${stop.id}.body`)}</p>
        {stop.id === 'points' && <p className="mt-2 text-sm"><Link to="/settings#builder" onClick={() => close()} className="text-tungsten underline-offset-4 hover:underline">{t('stops.points.link')}</Link></p>}
        <ol aria-hidden className="mt-4 flex gap-1.5">
          {stops.map((s, i) => <li key={s.id} className={i === index ? 'size-2 rounded-full bg-tungsten' : 'size-2 rounded-full bg-line'} />)}
        </ol>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <Button type="button" variant="secondary" onClick={skip}>{t('skip')}</Button>
          <div className="flex gap-2">
            {index > 0 && <Button type="button" variant="secondary" onClick={() => move(index - 1)}>{t('back')}</Button>}
            {last ? <Button type="button" onClick={finish}>{t('done')}</Button> : <Button type="button" onClick={() => move(index + 1)}>{t('next')}</Button>}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
