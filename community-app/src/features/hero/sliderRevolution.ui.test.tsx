/**
 * Slider Revolution Anywhere in a hero. The real script is never fetched: jsdom doesn't load
 * scripts, so these tests play its part (firing load or error, adding elements the way a module
 * would) and check what our side does with it.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import { createMemoryRouter, MemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_HERO_SETTINGS } from '@/core/hero';
import type { HeroSlider, MockStill } from '@/core/types';
import { HeroBanner } from './HeroBanner';
import { SR_LOAD_TIMEOUT_MS } from './sliderRevolution';

const banner: MockStill = { from: '#4a3a1c', to: '#0b0b0d', alt: 'A dark street set' };
const sr = (key: string, withSlides = false): HeroSlider => ({
  slides: withSlides ? [
    { id: 'a', kind: 'picture', picture: { from: '#222222', to: '#000000', alt: 'One', src: 'blob:test/1' } },
    { id: 'b', kind: 'picture', picture: { from: '#222222', to: '#000000', alt: 'Two', src: 'blob:test/2' } },
  ] : [],
  settings: { ...DEFAULT_HERO_SETTINGS, mode: 'slider_revolution', sliderRevolutionKey: key },
});
const scripts = () => [...document.querySelectorAll<HTMLScriptElement>('script[data-ifc-slider-revolution]')];
const hero = (h: HeroSlider, admin = true) => (
  <HeroBanner banner={banner} shade={35} hero={h} label="Crew Call" showAdminNotes={admin} className="h-60"><h1>Crew Call</h1></HeroBanner>
);
const flush = () => act(async () => { await Promise.resolve(); });

afterEach(() => {
  vi.useRealTimers();
  document.querySelectorAll('script[data-ifc-slider-revolution]').forEach((s) => s.remove());
});

describe('loading the module', () => {
  it('adds one script tag, built from the fixed host and the key, inside the hero (even under StrictMode)', () => {
    render(<StrictMode><MemoryRouter>{hero(sr('abcd1234'))}</MemoryRouter></StrictMode>);
    expect(scripts()).toHaveLength(1);
    const [script] = scripts();
    expect(script!.src).toBe('https://embed.sliderrevolution.com/i/abcd1234/embed.js');
    expect(script!.closest('[data-slider-revolution-box]')).not.toBeNull();
    expect(screen.getByRole('region', { name: 'Crew Call banner' })).toHaveAttribute('aria-busy', 'true');
    // The page's title stays on top.
    expect(screen.getByRole('heading', { name: 'Crew Call' })).toBeInTheDocument();
  });

  it('stays on the module once its script loads', () => {
    render(<MemoryRouter>{hero(sr('abcd1234', true))}</MemoryRouter>);
    act(() => { scripts()[0]!.dispatchEvent(new Event('load')); });
    expect(screen.getByRole('region', { name: 'Crew Call banner' })).not.toHaveAttribute('aria-busy');
    expect(screen.queryByRole('button', { name: 'Next slide' })).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('loads only one module on the page: a second hero falls back', () => {
    render(<MemoryRouter>{hero(sr('abcd1234'))}{hero(sr('efgh5678', true))}</MemoryRouter>);
    expect(scripts()).toHaveLength(1);
    expect(scripts()[0]!.src).toContain('/abcd1234/');
    expect(screen.getByRole('status')).toHaveTextContent(/another Slider Revolution module is already on this page/);
    expect(screen.getByRole('button', { name: 'Next slide' })).toBeInTheDocument();
  });
});

describe('leaving the page', () => {
  it('removes the script and everything the module added when the hero unmounts', async () => {
    const { unmount } = render(<MemoryRouter>{hero(sr('abcd1234'))}</MemoryRouter>);
    const box = document.querySelector('[data-slider-revolution-box]')!;
    act(() => { scripts()[0]!.dispatchEvent(new Event('load')); });
    // What a module might add: its element next to the script, a stylesheet and an overlay.
    const moduleEl = document.createElement('sr7-module');
    box.appendChild(moduleEl);
    const style = document.createElement('link');
    style.rel = 'stylesheet';
    style.href = 'https://embed.sliderrevolution.com/i/abcd1234/style.css';
    document.head.appendChild(style);
    const overlay = document.createElement('div');
    overlay.id = 'sr7-lightbox';
    document.body.appendChild(overlay);
    const unrelated = document.createElement('div');
    unrelated.id = 'someone-elses-portal';
    document.body.appendChild(unrelated);
    await flush();

    unmount();
    expect(scripts()).toHaveLength(0);
    expect(document.contains(moduleEl)).toBe(false);
    expect(document.contains(style)).toBe(false);
    expect(document.contains(overlay)).toBe(false);
    expect(document.contains(unrelated)).toBe(true);
    unrelated.remove();

    // The page's one slot is free again.
    render(<MemoryRouter>{hero(sr('efgh5678'))}</MemoryRouter>);
    expect(scripts()).toHaveLength(1);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('survives route changes without duplicating, and is gone on a page without it', async () => {
    const router = createMemoryRouter([
      { path: '/a', element: hero(sr('abcd1234')) },
      { path: '/b', element: <div>{hero(sr('efgh5678'))}</div> },
      { path: '/c', element: <h1>No banner here</h1> },
    ], { initialEntries: ['/a'] });
    render(<StrictMode><RouterProvider router={router} /></StrictMode>);
    expect(scripts().map((s) => s.src)).toEqual(['https://embed.sliderrevolution.com/i/abcd1234/embed.js']);
    await act(() => router.navigate('/b'));
    expect(scripts().map((s) => s.src)).toEqual(['https://embed.sliderrevolution.com/i/efgh5678/embed.js']);
    await act(() => router.navigate('/a'));
    expect(scripts()).toHaveLength(1);
    await act(() => router.navigate('/c'));
    expect(scripts()).toHaveLength(0);
    expect(document.querySelector('[data-slider-revolution-box]')).toBeNull();
  });
});

describe('falling back', () => {
  it('on a load error: the built-in slides, a note for Super Admins, and the script removed', () => {
    render(<MemoryRouter>{hero(sr('abcd1234', true))}</MemoryRouter>);
    act(() => { scripts()[0]!.dispatchEvent(new Event('error')); });
    expect(scripts()).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Next slide' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('The Slider Revolution module couldn’t load here (it didn’t load)');
    expect(screen.getByRole('heading', { name: 'Crew Call' })).toBeInTheDocument();
  });

  it('on a timeout, to the banner picture when there are no slides', () => {
    vi.useFakeTimers();
    render(<MemoryRouter>{hero(sr('abcd1234'))}</MemoryRouter>);
    act(() => { vi.advanceTimersByTime(SR_LOAD_TIMEOUT_MS - 1); });
    expect(screen.queryByRole('img', { name: 'A dark street set' })).toBeNull();
    act(() => { vi.advanceTimersByTime(1); });
    expect(scripts()).toHaveLength(0);
    expect(screen.getByRole('img', { name: 'A dark street set' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(/took too long to load/);
    // A load that turns up late changes nothing.
    expect(screen.queryByRole('region', { name: 'Crew Call banner' })).toBeNull();
  });

  it('when the browser blocks it', () => {
    render(<MemoryRouter>{hero(sr('abcd1234', true))}</MemoryRouter>);
    act(() => { fireEvent(document, Object.assign(new Event('securitypolicyviolation'), { blockedURI: 'https://embed.sliderrevolution.com/i/abcd1234/embed.js' })); });
    expect(scripts()).toHaveLength(0);
    expect(screen.getByRole('status')).toHaveTextContent(/browser blocked it/);
  });

  it('straight away on a page with no origin (like the claude.ai preview), without adding the script', () => {
    const original = Object.getOwnPropertyDescriptor(window, 'origin');
    Object.defineProperty(window, 'origin', { value: 'null', configurable: true });
    try {
      render(<MemoryRouter>{hero(sr('abcd1234', true))}</MemoryRouter>);
      expect(scripts()).toHaveLength(0);
      expect(screen.getByRole('status')).toHaveTextContent(/can’t load in this preview/);
      expect(screen.getByRole('button', { name: 'Next slide' })).toBeInTheDocument();
    } finally {
      if (original) Object.defineProperty(window, 'origin', original);
      else delete (window as { origin?: string }).origin;
    }
  });

  it('shows the note only to Super Admins', () => {
    render(<MemoryRouter>{hero(sr('abcd1234', true), false)}</MemoryRouter>);
    act(() => { scripts()[0]!.dispatchEvent(new Event('error')); });
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.getByRole('button', { name: 'Next slide' })).toBeInTheDocument();
  });
});
