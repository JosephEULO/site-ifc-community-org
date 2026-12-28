import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { adminStore } from '@/core/api/adminStore';
import { buildModuleCatalog } from '@/core/modules/catalog';
import { portfolioSections } from '@/core/taxonomy';
import type { PortfolioEntry } from '@/core/types';
import { sectionRenderers } from '@/features/profiles/portfolio/renderers';
import { ReelLink, reelPlayable } from './ReelPopup';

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
