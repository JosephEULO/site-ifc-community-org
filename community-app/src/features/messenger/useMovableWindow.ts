import { useCallback, useEffect, useLayoutEffect, useRef, type KeyboardEvent, type MouseEvent, type PointerEvent, type RefObject } from 'react';
import { useCallStore } from './callStore';

/**
 * Moving the video call window (MSG-004, owner Dec 22, 2026: "allow the users to move the video call around the screen").
 * The window keeps its opening place in CSS (the middle of the screen) and is moved by an offset from there, so
 * "put it back" is an offset of nothing. A voice window doesn't move. The offset lives in callStore for the rest of the call; the next call starts at
 * nothing again. The window can never leave the screen, and is brought back in after a resize, a rotation or growing.
 */
export interface Offset { x: number; y: number }
interface Box { left: number; top: number; width: number; height: number }
export const HOME: Offset = { x: 0, y: 0 };
const MARGIN = 8;
const STEP = 16;
const BIG_STEP = 64;
/** A press that moves less than this is a tap, not a drag. */
const DRAG_FROM = 4;
const DOUBLE_MS = 400;

/** The offset nearest to the one asked for that keeps the window (opening at `home`) fully on a screen of this size. */
export function keepOnScreen(want: Offset, home: Box, screen: { width: number; height: number }): Offset {
  const axis = (v: number, start: number, size: number, room: number) => {
    // The opening place is always allowed, even flush with an edge.
    const min = Math.min(MARGIN - start, 0);
    const max = Math.max(room - MARGIN - (start + size), 0);
    return Math.round(Math.min(Math.max(v, min), max)) + 0;
  };
  return { x: axis(want.x, home.left, home.width, screen.width), y: axis(want.y, home.top, home.height, screen.height) };
}

export function useMovableWindow(ref: RefObject<HTMLElement | null>, movable = true) {
  const moved = useCallStore((s) => s.moved);
  const setMoved = useCallStore((s) => s.setMoved);
  const drag = useRef<{ id: number; x: number; y: number; from: Offset; moving: boolean } | null>(null);
  const lastTap = useRef<{ at: number; x: number; y: number } | null>(null);

  const moveTo = useCallback((want: Offset) => {
    const el = ref.current;
    if (!el || !movable) return;
    const at = useCallStore.getState().moved;
    const r = el.getBoundingClientRect();
    const home = { left: r.left - at.x, top: r.top - at.y, width: r.width, height: r.height };
    const next = keepOnScreen(want, home, { width: document.documentElement.clientWidth || window.innerWidth, height: window.innerHeight });
    if (next.x !== at.x || next.y !== at.y) setMoved(next);
  }, [ref, movable, setMoved]);

  // Still on screen after the browser or phone changes size, and after the window itself does.
  useLayoutEffect(() => { moveTo(useCallStore.getState().moved); }, [moveTo]);
  useEffect(() => {
    const again = () => moveTo(useCallStore.getState().moved);
    window.addEventListener('resize', again);
    window.addEventListener('orientationchange', again);
    const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(again);
    if (ref.current) watch?.observe(ref.current);
    return () => { window.removeEventListener('resize', again); window.removeEventListener('orientationchange', again); watch?.disconnect(); };
  }, [moveTo, ref]);

  const end = (e: PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    if (d.moving || e.type === 'pointercancel') { lastTap.current = null; return; }
    const was = lastTap.current;
    if (was && e.timeStamp - was.at < DOUBLE_MS && Math.hypot(e.clientX - was.x, e.clientY - was.y) < 24) { lastTap.current = null; setMoved(HOME); return; }
    lastTap.current = { at: e.timeStamp, x: e.clientX, y: e.clientY };
  };

  return {
    style: movable && (moved.x || moved.y) ? { transform: `translate(${moved.x}px, ${moved.y}px)` } : undefined,
    /** For the window's top area. Buttons in it keep working: only the area itself and the move handle start a drag. */
    areaProps: {
      // Without this the browser starts dragging whatever picture or link lies under the window once it has moved away.
      onMouseDown: (e: MouseEvent<HTMLElement>) => {
        e.preventDefault();
        (e.target as Element).closest<HTMLElement>('[data-move-handle]')?.focus();
      },
      onPointerDown: (e: PointerEvent<HTMLElement>) => {
        if (!e.isPrimary || e.button !== 0 || drag.current) return;
        const button = (e.target as Element).closest('button, a, input');
        if (button && !button.hasAttribute('data-move-handle')) return;
        drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, from: useCallStore.getState().moved, moving: false };
        e.currentTarget.setPointerCapture?.(e.pointerId);
      },
      onPointerMove: (e: PointerEvent<HTMLElement>) => {
        const d = drag.current;
        if (!d || d.id !== e.pointerId) return;
        const x = e.clientX - d.x; const y = e.clientY - d.y;
        if (!d.moving && Math.hypot(x, y) < DRAG_FROM) return;
        d.moving = true;
        moveTo({ x: d.from.x + x, y: d.from.y + y });
      },
      onPointerUp: end,
      onPointerCancel: end,
    },
    handleProps: {
      'data-move-handle': '',
      onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
        const by = e.shiftKey ? BIG_STEP : STEP;
        const to = { ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, -by], ArrowDown: [0, by] }[e.key];
        if (to) { e.preventDefault(); const at = useCallStore.getState().moved; moveTo({ x: at.x + to[0]!, y: at.y + to[1]! }); }
        else if (e.key === 'Enter' || e.key === ' ' || e.key === 'Home') { e.preventDefault(); setMoved(HOME); }
      },
    },
  };
}
