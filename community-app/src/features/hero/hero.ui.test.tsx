/** The hero slider on screen: single-picture fallback, controls, autoplay and reduced motion. */
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_HERO_SETTINGS } from '@/core/hero';
import type { HeroSettings, HeroSlide, HeroSlider, MockStill } from '@/core/types';
import { Still } from '@/design-system';
import { HeroBanner } from './HeroBanner';

const banner: MockStill = { from: '#4a3a1c', to: '#0b0b0d', alt: 'A dark street set' };
const slide = (n: number, extra: Partial<HeroSlide> = {}): HeroSlide => ({
  id: `s${n}`, kind: 'picture', picture: { from: '#222222', to: '#000000', alt: `Picture ${n}`, src: `blob:test/${n}` }, headline: `Headline ${n}`, ...extra,
});
const hero = (slides: HeroSlide[], settings: Partial<HeroSettings> = {}): HeroSlider => ({ slides, settings: { ...DEFAULT_HERO_SETTINGS, ...settings } });

const originalMatchMedia = window.matchMedia;
function reducedMotion(on: boolean) {
  window.matchMedia = ((query: string) => ({
    matches: on && query.includes('reduce'), media: query, onchange: null,
    addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}
afterEach(() => {
  window.matchMedia = originalMatchMedia;
  vi.useRealTimers();
});

function show(h: HeroSlider | undefined, children?: React.ReactNode) {
  return render(<MemoryRouter><HeroBanner banner={banner} shade={35} hero={h} label="Crew Call" className="h-60">{children}</HeroBanner></MemoryRouter>);
}
const activeLabel = () => screen.getAllByRole('group', { hidden: true }).find((g) => g.dataset.active)?.getAttribute('aria-label');

describe('a banner with no slides', () => {
  it('is exactly the banner picture it was before', () => {
    const { container: before } = render(<Still still={banner} shade={35} className="h-60"><h1>Crew Call</h1></Still>);
    const { container: after } = render(<MemoryRouter><HeroBanner banner={banner} shade={35} label="Crew Call" className="h-60"><h1>Crew Call</h1></HeroBanner></MemoryRouter>);
    expect(after.innerHTML).toBe(before.innerHTML);
    expect(screen.queryByRole('region', { name: /banner/ })).toBeNull();
  });

  it('with an empty slide list too', () => {
    show(hero([]), <h1>Crew Call</h1>);
    expect(screen.queryByRole('region', { name: /banner/ })).toBeNull();
    expect(screen.getByRole('img', { name: 'A dark street set' })).toBeInTheDocument();
  });

  it('one slide shows without controls', () => {
    show(hero([slide(1)]));
    expect(screen.getByRole('region', { name: 'Crew Call banner' })).toHaveAttribute('aria-roledescription', 'carousel');
    expect(screen.queryByRole('button', { name: 'Next slide' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Pause slides' })).toBeNull();
  });
});

describe('controls', () => {
  it('previous, next and dots change the slide; only the showing slide is exposed', () => {
    reducedMotion(false);
    show(hero([slide(1), slide(2), slide(3)]), <h1>Crew Call</h1>);
    expect(activeLabel()).toBe('1 of 3');
    fireEvent.click(screen.getByRole('button', { name: 'Next slide' }));
    expect(activeLabel()).toBe('2 of 3');
    fireEvent.click(screen.getByRole('button', { name: 'Previous slide' }));
    fireEvent.click(screen.getByRole('button', { name: 'Previous slide' }));
    expect(activeLabel()).toBe('3 of 3');
    fireEvent.click(screen.getByRole('button', { name: 'Show slide 2 of 3' }));
    expect(activeLabel()).toBe('2 of 3');
    expect(screen.getByRole('button', { name: 'Show slide 2 of 3' })).toHaveAttribute('aria-current', 'true');
    const groups = screen.getAllByRole('group', { hidden: true });
    expect(groups.filter((g) => g.getAttribute('aria-hidden') === 'true')).toHaveLength(2);
    expect(groups.filter((g) => g.hasAttribute('inert'))).toHaveLength(2);
    // The page's own title stays.
    expect(screen.getByRole('heading', { name: 'Crew Call' })).toBeInTheDocument();
  });

  it('arrow keys move between slides from the controls', () => {
    reducedMotion(false);
    show(hero([slide(1), slide(2)]));
    const next = screen.getByRole('button', { name: 'Next slide' });
    fireEvent.keyDown(next, { key: 'ArrowRight' });
    expect(activeLabel()).toBe('2 of 2');
    fireEvent.keyDown(next, { key: 'ArrowLeft' });
    expect(activeLabel()).toBe('1 of 2');
  });

  it('plays on its own, and the pause button stops it', () => {
    reducedMotion(false);
    vi.useFakeTimers();
    show(hero([slide(1), slide(2), slide(3)], { intervalSeconds: 5 }));
    act(() => { vi.advanceTimersByTime(5000); });
    expect(activeLabel()).toBe('2 of 3');
    const pause = screen.getByRole('button', { name: 'Pause slides' });
    expect(pause).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(pause);
    // Clicking also focuses inside the banner; blur so only the pause button holds it still.
    fireEvent.blur(pause, { relatedTarget: document.body });
    expect(screen.getByRole('button', { name: 'Play slides' })).toHaveAttribute('aria-pressed', 'true');
    act(() => { vi.advanceTimersByTime(20000); });
    expect(activeLabel()).toBe('2 of 3');
    fireEvent.click(screen.getByRole('button', { name: 'Play slides' }));
    fireEvent.blur(screen.getByRole('button', { name: 'Pause slides' }), { relatedTarget: document.body });
    act(() => { vi.advanceTimersByTime(5000); });
    expect(activeLabel()).toBe('3 of 3');
  });

  it('pauses while pointed at or focused, and announces changes only while still', () => {
    reducedMotion(false);
    vi.useFakeTimers();
    show(hero([slide(1), slide(2)], { intervalSeconds: 4 }));
    const region = screen.getByRole('region', { name: 'Crew Call banner' });
    const live = region.querySelector('[aria-live]')!;
    expect(live).toHaveAttribute('aria-live', 'off');
    fireEvent.mouseEnter(region);
    expect(live).toHaveAttribute('aria-live', 'polite');
    act(() => { vi.advanceTimersByTime(10000); });
    expect(activeLabel()).toBe('1 of 2');
    fireEvent.mouseLeave(region);
    fireEvent.focus(screen.getByRole('button', { name: 'Next slide' }));
    act(() => { vi.advanceTimersByTime(10000); });
    expect(activeLabel()).toBe('1 of 2');
    fireEvent.blur(screen.getByRole('button', { name: 'Next slide' }), { relatedTarget: document.body });
    act(() => { vi.advanceTimersByTime(4000); });
    expect(activeLabel()).toBe('2 of 2');
  });

  it('doesn’t play when autoplay is off, and has no pause button then', () => {
    reducedMotion(false);
    vi.useFakeTimers();
    show(hero([slide(1), slide(2)], { autoplay: false }));
    expect(screen.queryByRole('button', { name: 'Pause slides' })).toBeNull();
    act(() => { vi.advanceTimersByTime(30000); });
    expect(activeLabel()).toBe('1 of 2');
  });
});

describe('reduced motion', () => {
  it('never plays on its own, never zooms and changes instantly', () => {
    reducedMotion(true);
    vi.useFakeTimers();
    const { container } = show(hero([slide(1), slide(2)], { autoplay: true, kenBurns: true, transition: 'slide' }));
    expect(screen.queryByRole('button', { name: 'Pause slides' })).toBeNull();
    act(() => { vi.advanceTimersByTime(60000); });
    expect(activeLabel()).toBe('1 of 2');
    expect(container.querySelector('.hero-kenburns')).toBeNull();
    const groups = screen.getAllByRole('group', { hidden: true });
    expect(groups[0]!.style.transition).toContain('0ms');
    fireEvent.click(screen.getByRole('button', { name: 'Next slide' }));
    expect(activeLabel()).toBe('2 of 2');
  });

  it('zooms only when motion is welcome and the setting is on', () => {
    reducedMotion(false);
    const { container } = show(hero([slide(1), slide(2)], { kenBurns: true }));
    expect(container.querySelectorAll('.hero-kenburns')).toHaveLength(1);
  });
});

describe('slide words', () => {
  it('are hidden by default and shown when switched on, beside the page title', () => {
    reducedMotion(false);
    const { unmount } = show(hero([slide(1, { button: { label: 'RSVP', href: '/events' } })]), <h1>Crew Call</h1>);
    expect(screen.queryByText('Headline 1')).toBeNull();
    unmount();
    show(hero([slide(1, { text: 'Bring a phone.', button: { label: 'RSVP', href: '/events' } })], { showText: true }), <h1>Crew Call</h1>);
    expect(screen.getByText('Headline 1')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /RSVP/ })).toHaveAttribute('href', '/events');
    expect(screen.getByRole('heading', { name: 'Crew Call' })).toBeInTheDocument();
  });

  it('open https buttons in a new tab and never render an unsafe link', () => {
    reducedMotion(false);
    show(hero([
      slide(1, { button: { label: 'Tickets', href: 'https://tickets.example.com/x' } }),
    ], { showText: true }));
    const link = screen.getByRole('link', { name: /Tickets/ });
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', expect.stringContaining('noopener'));
  });

  it('drops a stored link that isn’t safe', () => {
    reducedMotion(false);
    show(hero([slide(1, { button: { label: 'Bad', href: 'javascript:alert(1)' } })], { showText: true }));
    expect(screen.queryByRole('link', { name: /Bad/ })).toBeNull();
  });
});

describe('video slides', () => {
  const video = slide(1, { kind: 'video', picture: undefined, videoUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' });

  it('play muted in the background on the real site, from the fixed player host', () => {
    reducedMotion(false);
    const { container } = show(hero([video, slide(2)]));
    const frame = container.querySelector('iframe')!;
    expect(new URL(frame.src).host).toBe('www.youtube-nocookie.com');
    expect(frame.src).toContain('mute=1');
    expect(frame).toHaveAttribute('tabindex', '-1');
  });

  it('show the still with a link to watch it when paused or under reduced motion', () => {
    reducedMotion(true);
    const { container } = show(hero([video, slide(2)]));
    expect(container.querySelector('iframe')).toBeNull();
    expect(within(screen.getByRole('region')).getByRole('link', { name: /Watch on YouTube/ })).toHaveAttribute('href', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  });
});
