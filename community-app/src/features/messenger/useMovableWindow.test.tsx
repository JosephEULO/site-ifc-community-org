import { act, fireEvent, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MessengerCall } from '@/core/messenger';
import { useCallStore } from './callStore';
import { fitFor } from './CallVideo';
import { HOME, keepOnScreen, useMovableWindow } from './useMovableWindow';

const HOME_BOX = { left: 464, top: 178, width: 352, height: 544 };
let screenSize = { width: 1280, height: 900 };
let home = HOME_BOX;

function Harness() {
  const ref = useRef<HTMLDivElement>(null);
  const { style, areaProps, handleProps } = useMovableWindow(ref);
  return (
    <div ref={ref} style={style} data-testid="win">
      <div {...areaProps} data-testid="area"><button type="button" {...handleProps}>handle</button><button type="button">other</button></div>
    </div>
  );
}
const at = () => useCallStore.getState().moved;
const pointer = (el: Element, type: 'pointerDown' | 'pointerMove' | 'pointerUp' | 'pointerCancel', x: number, y: number) =>
  fireEvent[type](el, { pointerId: 1, isPrimary: true, button: 0, clientX: x, clientY: y });

describe('the movable video call window (MSG-004)', () => {
  beforeEach(() => {
    screenSize = { width: 1280, height: 900 }; home = HOME_BOX;
    vi.spyOn(document.documentElement, 'clientWidth', 'get').mockImplementation(() => screenSize.width);
    vi.spyOn(window, 'innerHeight', 'get').mockImplementation(() => screenSize.height);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => new DOMRect(home.left + at().x, home.top + at().y, home.width, home.height));
  });
  afterEach(() => { vi.restoreAllMocks(); act(() => useCallStore.getState().clear()); });

  it('keepOnScreen: never past an edge, and the opening place is always allowed', () => {
    expect(keepOnScreen({ x: 50, y: -20 }, HOME_BOX, screenSize)).toEqual({ x: 50, y: -20 });
    expect(keepOnScreen({ x: 5000, y: 5000 }, HOME_BOX, screenSize)).toEqual({ x: 1280 - 8 - 816, y: 900 - 8 - 722 });
    expect(keepOnScreen({ x: -5000, y: -5000 }, HOME_BOX, screenSize)).toEqual({ x: 8 - 464, y: 8 - 178 });
    const flush = { left: 0, top: 300, width: 390, height: 544 };
    expect(keepOnScreen({ x: 40, y: 40 }, flush, { width: 390, height: 844 })).toEqual(HOME);
  });

  it('drags by the area or the handle, not by another button, and a small wobble is not a drag', () => {
    render(<Harness />);
    const area = screen.getByTestId('area');
    pointer(area, 'pointerDown', 600, 190); pointer(area, 'pointerMove', 602, 191);
    expect(at()).toEqual(HOME);
    pointer(area, 'pointerMove', 700, 150); pointer(area, 'pointerUp', 700, 150);
    expect(at()).toEqual({ x: 100, y: -40 });
    expect(screen.getByTestId('win').style.transform).toBe('translate(100px, -40px)');
    pointer(area, 'pointerMove', 900, 900);
    expect(at()).toEqual({ x: 100, y: -40 });
    const other = screen.getByRole('button', { name: 'other' });
    pointer(other, 'pointerDown', 700, 150); pointer(other, 'pointerMove', 400, 300);
    expect(at()).toEqual({ x: 100, y: -40 });
    const handle = screen.getByRole('button', { name: 'handle' });
    pointer(handle, 'pointerDown', 700, 150); pointer(handle, 'pointerMove', 710, 160); pointer(handle, 'pointerUp', 710, 160);
    expect(at()).toEqual({ x: 110, y: -30 });
  });

  it('double tap, Enter and Home put it back; arrow keys move it and stop at the edge', () => {
    render(<Harness />);
    const handle = screen.getByRole('button', { name: 'handle' });
    fireEvent.keyDown(handle, { key: 'ArrowRight' }); fireEvent.keyDown(handle, { key: 'ArrowUp', shiftKey: true });
    expect(at()).toEqual({ x: 16, y: -64 });
    for (let i = 0; i < 60; i++) fireEvent.keyDown(handle, { key: 'ArrowLeft', shiftKey: true });
    expect(at().x).toBe(8 - 464);
    for (let i = 0; i < 2; i++) { pointer(handle, 'pointerDown', 20, 20); pointer(handle, 'pointerUp', 20, 20); }
    expect(at()).toEqual(HOME);
    fireEvent.keyDown(handle, { key: 'ArrowDown' }); fireEvent.keyDown(handle, { key: 'Enter' });
    expect(at()).toEqual(HOME);
  });

  it('comes back on screen when the screen gets smaller', () => {
    render(<Harness />);
    act(() => useCallStore.getState().setMoved({ x: 456, y: 170 }));
    screenSize = { width: 844, height: 600 }; home = { left: 246, top: 28, width: 352, height: 544 };
    fireEvent(window, new Event('resize'));
    expect(at()).toEqual({ x: 844 - 8 - 598, y: 600 - 8 - 572 });
  });

  it('an upright phone\'s picture is shown whole on a wide window; every other picture fills its place', () => {
    const wide = { width: 800, height: 450 }; const tall = { width: 366, height: 650 };
    expect(fitFor({ width: 720, height: 1280 }, wide)).toBe('contain');
    expect(fitFor({ width: 720, height: 1280 }, tall)).toBe('cover');
    expect(fitFor({ width: 1280, height: 720 }, wide)).toBe('cover');
    expect(fitFor({ width: 1280, height: 720 }, tall)).toBe('cover');
    expect(fitFor({ width: 0, height: 0 }, wide)).toBe('cover');
  });

  it('is remembered for this call only: the next call opens where calls open', () => {
    const call = (id: string) => ({ id }) as MessengerCall;
    const s = useCallStore.getState();
    s.show(call('a')); s.setMoved({ x: 30, y: 30 }); s.update(call('a'));
    expect(at()).toEqual({ x: 30, y: 30 });
    s.show(call('b'));
    expect(at()).toEqual(HOME);
  });
});
