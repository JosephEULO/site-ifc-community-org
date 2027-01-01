import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { adminStore } from '@/core/api/adminStore';
import { buildModuleCatalog } from '@/core/modules/catalog';
import { portfolioSections } from '@/core/taxonomy';
import type { PortfolioEntry } from '@/core/types';
import { sectionRenderers } from '@/features/profiles/portfolio/renderers';
import { ReelGallery, ReelLink, reelPlayable } from './ReelPopup';

const YT = 'https://youtu.be/dQw4w9WgXcQ';
const demoReel = portfolioSections.find((s) => s.id === 'demo-reel')!;
const entries: PortfolioEntry[] = [
  { id: 'r1', values: { video: YT, title: 'Director reel', length: '2:10' } } as PortfolioEntry,
  { id: 'r2', values: { video: 'https://vimeo.com/76979871', title: 'Color reel' } } as PortfolioEntry,
];
const Reel = sectionRenderers.reel;

describe('demo reels in a pop-up card (Joey, 2026-11-26)', () => {
  afterEach(() => adminStore.setModule('reel_popup', false));

  it('starts off: reels play in place on the page, as before', () => {
    expect(adminStore.isModuleOn('reel_popup')).toBe(false);
    render(<Reel section={demoReel} entries={entries} />);
    expect(screen.getAllByTitle(/video player/)).toHaveLength(2);
    expect(screen.queryByRole('button', { name: /Play the reel/ })).not.toBeInTheDocument();
  });

  it('switched on: a reel is a picture; a click opens the card, which plays it, and Escape closes it', async () => {
    adminStore.setModule('reel_popup', true);
    const user = userEvent.setup();
    render(<Reel section={demoReel} entries={entries} />);
    expect(screen.queryByTitle(/video player/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Play the reel: Director reel' }));
    const card = await screen.findByRole('dialog', { name: 'Director reel' });
    const player = within(card).getByTitle('YouTube video player');
    expect(player).toHaveAttribute('src', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1');
    expect(player.getAttribute('allow')).toContain('autoplay');
    expect(within(card).getByRole('link', { name: /Watch on YouTube/ })).toHaveAttribute('href', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    // Focus goes back to the reel they opened.
    expect(screen.getByRole('button', { name: 'Play the reel: Director reel' })).toHaveFocus();
  });

  it('the words under the picture are the same as with the switch off: the title with its length, then the type of video', () => {
    adminStore.setModule('video_types', true);
    const list = [{ id: 'r1', values: { video: YT, title: 'Director reel', length: '2:10', kind: 'Trailer' } } as PortfolioEntry];
    const words = () => Array.from(document.querySelectorAll('li p'), (p) => p.textContent);
    const { unmount } = render(<Reel section={demoReel} entries={list} />);
    const off = words();
    unmount();
    adminStore.setModule('reel_popup', true);
    render(<Reel section={demoReel} entries={list} />);
    expect(screen.getByRole('button', { name: 'Play the reel: Director reel' })).toBeInTheDocument();
    expect(words()).toEqual(off);
    expect(words()[0]).toBe('Director reel (2:10)');
    adminStore.setModule('video_types', false);
  });

  it('closes with the X button and with a click outside the card', async () => {
    adminStore.setModule('reel_popup', true);
    const user = userEvent.setup();
    render(<Reel section={demoReel} entries={entries} />);
    await user.click(screen.getByRole('button', { name: 'Play the reel: Color reel' }));
    expect(within(await screen.findByRole('dialog', { name: 'Color reel' })).getByTitle('Vimeo video player'))
      .toHaveAttribute('src', 'https://player.vimeo.com/video/76979871?autoplay=1');
    await user.click(screen.getByRole('button', { name: 'Close the reel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Play the reel: Color reel' }));
    await screen.findByRole('dialog');
    await user.click(screen.getByTestId('reel-popup-overlay'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('a reel link on a card opens the card; a link it cannot play still opens its site in a new tab', async () => {
    adminStore.setModule('reel_popup', true);
    const user = userEvent.setup();
    const { unmount } = render(<ReelLink url={YT} title="Rosa’s reel">Reel</ReelLink>);
    await user.click(screen.getByRole('button', { name: 'Reel' }));
    expect(await screen.findByRole('dialog', { name: 'Rosa’s reel' })).toBeInTheDocument();
    unmount();
    render(<ReelLink url="https://www.imdb.com/name/nm0000000/videogallery" title="Theo’s reel">Reel</ReelLink>);
    const link = screen.getByRole('link', { name: 'Reel' });
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('href', 'https://www.imdb.com/name/nm0000000/videogallery');
  });

  it('switched off, a reel link stays the plain new-tab link', () => {
    render(<ReelLink url={YT} title="Rosa’s reel" buttonLabel="Play the reel: Rosa’s reel">Reel (opens in a new tab)</ReelLink>);
    expect(screen.getByRole('link', { name: 'Reel (opens in a new tab)' })).toHaveAttribute('target', '_blank');
  });

  it('a screen reader isn’t told “opens in a new tab” when the reel opens in the card', () => {
    adminStore.setModule('reel_popup', true);
    render(<ReelLink url={YT} title="Rosa’s reel" buttonLabel="Play the reel: Rosa’s reel">Reel (opens in a new tab)</ReelLink>);
    expect(screen.getByRole('button')).toHaveAccessibleName('Play the reel: Rosa’s reel');
  });

  it('plays only YouTube, Vimeo, video files and a Super Admin’s upload', () => {
    expect(reelPlayable(YT)?.provider).toBe('youtube');
    expect(reelPlayable('https://cdn.example.com/reel.mp4')?.player).toBe('video');
    expect(reelPlayable('https://soundcloud.com/a/b')).toBeNull();
    expect(reelPlayable('https://example.com/my-reel')).toBeNull();
    expect(reelPlayable('javascript:alert(1)')).toBeNull();
    expect(reelPlayable('')).toBeNull();
  });

  it('whatever is pasted, the card only ever gets an https address, and a frame only YouTube’s or Vimeo’s (the four CodeQL notes on #174)', () => {
    const hostile = [
      'javascript:alert(1)//.mp4', 'JaVaScRiPt:alert(1)', ' javascript:alert(1)', 'java\nscript:alert(1)', 'data:text/html,<script>alert(1)</script>.mp4',
      'vbscript:msgbox(1)', 'file:///etc/passwd.mp4', '//cdn.example.com/reel.mp4', 'http://cdn.example.com/reel.mp4', 'https://user:pass@cdn.example.com/reel.mp4',
      'https://youtu.be/"><script>', 'https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ', 'https://player.vimeo.com.evil.example/video/76979871',
      'https://vimeo.com/76979871"onload="alert(1)', '<img src=x onerror=alert(1)>.mp4',
    ];
    for (const link of hostile) expect(reelPlayable(link), link).toBeNull();
    const odd = reelPlayable('https://cdn.example.com/a"onerror="alert(1)<b>.mp4?x="<i>')!;
    expect(odd.player).toBe('video');
    expect(odd.src).not.toMatch(/["<>]/);
    for (const link of [YT, 'https://www.youtube.com/shorts/dQw4w9WgXcQ?t=5', 'https://vimeo.com/76979871', 'https://cdn.example.com/reel.mp4']) {
      const info = reelPlayable(link)!;
      for (const address of [info.src!, info.href]) expect(new URL(address).protocol, address).toBe('https:');
      if (info.player === 'iframe') expect(['www.youtube-nocookie.com', 'player.vimeo.com']).toContain(new URL(info.src!).host);
    }
  });

  it('a blob: link plays only when it is a file this page holds, and its address is rebuilt', () => {
    const id = '0f8fad5b-d9cb-469f-a165-70867728950e';
    const own = `blob:${window.location.origin}/${id}`;
    expect(reelPlayable(own)).toMatchObject({ provider: 'file', player: 'video', src: own, href: own });
    expect(reelPlayable(`  ${own}  `)?.src).toBe(own);
    for (const bad of [
      `blob:https://elsewhere.example/${id}`,              // another site's file
      `blob:${window.location.origin}.elsewhere.example/${id}`,
      `blob:${window.location.origin}/x/${id}`,
      `blob:${window.location.origin}/not-a-file-id`,
      `blob:${window.location.origin}/${id}#<img src=x onerror=alert(1)>`,
      `blob:${window.location.origin}/${id}" onerror="alert(1)`,
      `blob:null/${id}`, 'blob:', 'blob:javascript:alert(1)', 'blob:https://app/123', `BLOB:${window.location.origin}/${id}`,
    ]) expect(reelPlayable(bad), bad).toBeNull();
  });

  it('with the switch on, a blob: link that isn’t this page’s file gets no pop-up button', () => {
    adminStore.setModule('reel_popup', true);
    render(<ReelLink url="blob:https://elsewhere.example/0f8fad5b-d9cb-469f-a165-70867728950e" title="Theo’s reel">Reel</ReelLink>);
    expect(screen.queryByRole('button', { name: 'Reel' })).not.toBeInTheDocument();
  });

  it('is listed in both Super Admin areas: off to start, a feature of profiles, in the You group', () => {
    const entry = buildModuleCatalog().modules.find((m) => m.id === 'reel_popup');
    expect(entry).toMatchObject({ defaultOn: false, optIn: true, level: 'feature', parent: 'core_profiles', group: 'you', code: 'F-REEL-POPUP' });
  });
});

describe('swiping to the other reels in the card (Joseph, 2026-12-31)', () => {
  const four = [
    ...entries,
    { id: 'r3', values: { video: 'https://example.com/my-reel', title: 'Elsewhere' } } as PortfolioEntry,
    { id: 'r4', values: { video: 'https://cdn.example.com/reel.mp4' } } as PortfolioEntry,
  ];
  const scrollTo = vi.fn();
  const row = (card: HTMLElement) => card.querySelector<HTMLElement>('.snap-x')!;
  const players = (card: HTMLElement) => card.querySelectorAll('iframe, video');
  async function openAt(name: string, list = four) {
    const reels = list.map(({ id, values }) => ({ id, url: values.video, title: values.title || 'Reel' }));
    render(<ReelGallery reels={reels}><Reel section={demoReel} entries={list} /></ReelGallery>);
    await userEvent.click(screen.getByRole('button', { name: `Play the reel: ${name}` }));
    return screen.findByRole('dialog');
  }

  beforeEach(() => {
    adminStore.setModule('reel_popup', true);
    Element.prototype.scrollTo = scrollTo; // jsdom has none
  });
  afterEach(() => {
    adminStore.setModule('reel_popup', false);
    scrollTo.mockReset();
    vi.restoreAllMocks();
  });

  it('opens on the reel they pressed and counts every reel the card can play', async () => {
    const card = await openAt('Color reel');
    expect(card).toHaveAccessibleName('Color reel');
    expect(within(card).getByText(/^2 of 3/)).toBeInTheDocument(); // the example.com link can't play, so it isn't a stop
    expect(players(card)).toHaveLength(1);
    expect(within(card).getByTitle('Vimeo video player')).toBeInTheDocument();
  });

  it('Next and Previous move through them, and the reel being left is taken off the page, so it stops', async () => {
    const card = await openAt('Director reel');
    const next = within(card).getByRole('button', { name: 'Next video' });
    const previous = within(card).getByRole('button', { name: 'Previous video' });
    expect(previous).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(next);
    expect(card).toHaveAccessibleName('Color reel');
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(players(card)).toHaveLength(1);
    expect(within(card).queryByTitle('YouTube video player')).not.toBeInTheDocument();
    expect(within(card).getByRole('link', { name: /Watch on Vimeo/ })).toHaveAttribute('href', 'https://vimeo.com/76979871');
    await userEvent.click(next);
    expect(card).toHaveAccessibleName('Reel'); // a reel with no title
    expect(card.querySelector('video')).toHaveAttribute('src', 'https://cdn.example.com/reel.mp4');
    // At the end Next stays where it is, keeps the keyboard's place, and does nothing.
    expect(next).toHaveAttribute('aria-disabled', 'true');
    expect(next).toHaveFocus();
    await userEvent.click(next);
    expect(within(card).getByText(/^3 of 3/)).toBeInTheDocument();
    await userEvent.click(previous);
    expect(card).toHaveAccessibleName('Color reel');
  });

  it('the arrow keys move too, except inside a video file, where they move through the video', async () => {
    const card = await openAt('Director reel');
    await userEvent.keyboard('{ArrowLeft}');
    expect(card).toHaveAccessibleName('Director reel');
    await userEvent.keyboard('{ArrowRight}');
    expect(card).toHaveAccessibleName('Color reel');
    await userEvent.keyboard('{ArrowRight}');
    fireEvent.keyDown(card.querySelector('video')!, { key: 'ArrowLeft' });
    expect(within(card).getByText(/^3 of 3/)).toBeInTheDocument();
    await userEvent.keyboard('{ArrowLeft}');
    expect(card).toHaveAccessibleName('Color reel');
  });

  /** Turns off the browser's "scrolling ended" event, as in older Safari. Gives back the way to restore it. */
  function withoutScrollEnd() {
    let owner: object | null = window;
    while (owner && !Object.hasOwn(owner, 'onscrollend')) owner = Object.getPrototypeOf(owner) as object | null;
    const was = owner && Object.getOwnPropertyDescriptor(owner, 'onscrollend');
    if (owner) Reflect.deleteProperty(owner, 'onscrollend');
    expect('onscrollend' in window).toBe(false);
    return () => { if (owner && was) Object.defineProperty(owner, 'onscrollend', was); };
  }

  it.each([['says when scrolling ends', false], ['can’t say so (older Safari)', true]])('a finished swipe plays the reel that came into view, in a browser that %s', async (_, older) => {
    const restore = older ? withoutScrollEnd() : () => {};
    if (!older && !('onscrollend' in window)) Object.assign(window, { onscrollend: null });
    try {
      const card = await openAt('Director reel');
      Array.from(row(card).children).forEach((slide, n) => vi.spyOn(slide, 'getBoundingClientRect').mockReturnValue({ left: (n - 2) * 300 } as DOMRect));
      fireEvent.scroll(row(card));
      expect(card).toHaveAccessibleName('Director reel'); // still moving
      if (!older) fireEvent(row(card), new Event('scrollend'));
      await waitFor(() => expect(within(card).getByText(/^3 of 3/)).toBeInTheDocument());
      expect(players(card)).toHaveLength(1);
    } finally { restore(); }
  });

  it('after Next, a row that is slow to move, or slips back, is put on that reel again; the card doesn’t go back by itself', async () => {
    if (!('onscrollend' in window)) Object.assign(window, { onscrollend: null });
    const card = await openAt('Director reel');
    let on = 0; // the reel the row is really at
    Array.from(row(card).children).forEach((slide, n) => vi.spyOn(slide, 'getBoundingClientRect').mockImplementation(() => ({ left: (n - on) * 300 }) as DOMRect));
    const wait = (ms: number) => new Promise((done) => { setTimeout(done, ms); });
    await userEvent.click(within(card).getByRole('button', { name: 'Next video' }));
    for (let i = 0; i < 3; i += 1) {
      await wait(150);
      fireEvent.scroll(row(card));
      fireEvent(row(card), new Event('scrollend'));
    }
    await wait(150);
    expect(card).toHaveAccessibleName('Color reel');
    on = 1;
    await wait(300);
    expect(card).toHaveAccessibleName('Color reel');
    // Once it is there, the next swipe counts again.
    on = 2;
    fireEvent.scroll(row(card));
    fireEvent(row(card), new Event('scrollend'));
    await waitFor(() => expect(within(card).getByText(/^3 of 3/)).toBeInTheDocument());
  });

  it('a swipe on the title or on the dark page around the card moves too; a short or a downward one doesn’t', async () => {
    const card = await openAt('Director reel');
    const swipe = (on: HTMLElement, x: number, y = 0) => {
      fireEvent.touchStart(on, { touches: [{ clientX: 200, clientY: 300 }], changedTouches: [{ clientX: 200, clientY: 300 }] });
      fireEvent.touchEnd(on, { changedTouches: [{ clientX: 200 + x, clientY: 300 + y }] });
    };
    const title = () => within(card).getByRole('heading');
    swipe(title(), -20);
    swipe(title(), -60, 90);
    swipe(title(), 80); // back, from the first one
    expect(card).toHaveAccessibleName('Director reel');
    swipe(title(), -80);
    expect(card).toHaveAccessibleName('Color reel');
    swipe(screen.getByTestId('reel-popup-overlay'), -80);
    expect(within(card).getByText(/^3 of 3/)).toBeInTheDocument();
    swipe(screen.getByTestId('reel-popup-overlay'), 80);
    expect(card).toHaveAccessibleName('Color reel');
  });

  it('with one reel there is nothing to move to', async () => {
    const card = await openAt('Director reel', entries.slice(0, 1));
    expect(within(card).queryByRole('button', { name: /video$/ })).not.toBeInTheDocument();
    await userEvent.keyboard('{ArrowRight}');
    expect(card).toHaveAccessibleName('Director reel');
    expect(scrollTo).not.toHaveBeenCalled();
  });
});
