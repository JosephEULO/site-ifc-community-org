/** Featured Work (Joseph, Dec 31, 2026; REEL-002): two videos side by side, the words under each, no arrows. */
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { adminStore } from '@/core/api/adminStore';
import { store } from '@/core/api/store';
import { useSession } from '@/core/auth/session';
import { useLayoutStore } from '@/core/layout';

/** Maya's profile with this many reels, seen by herself ('member') or someone else ('applicant'). */
async function featured(count: number, as: 'member' | 'applicant', first: Record<string, string> = {}) {
  const maya = store.byId('m-maya')!;
  store.upsert({ ...maya, portfolio: { ...maya.portfolio, 'demo-reel': Array.from({ length: count }, (_, n) => ({
    id: `reel-${n + 1}`, values: { title: `Reel ${n + 1}`, length: `1:0${n + 1}`, ...(n === 0 ? { video: 'https://youtu.be/abcDEF12345', ...first } : {}) },
  })) } });
  useSession.setState({ accountId: as });
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/members/maya-okafor'] })} /></QueryClientProvider>);
  return within(await screen.findByRole('region', { name: 'Featured Work' }, { timeout: 5000 }));
}
const titles = (card: Awaited<ReturnType<typeof featured>>) => card.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
const dots = (card: Awaited<ReturnType<typeof featured>>) => card.queryAllByRole('button', { name: /^Videos, page/ });

describe('Featured Work', () => {
  beforeEach(() => useLayoutStore.setState({ choice: 'studio', openGroups: {} }));
  afterEach(() => { adminStore.setModule('video_types', false); store.reset(); });

  it('shows two videos at once, each with its title and length after the video, and no arrows or dots', async () => {
    const card = await featured(2, 'applicant');
    expect(titles(card)).toEqual(['Reel 1 (1:01)', 'Reel 2 (1:02)']);
    expect(card.queryByRole('button', { name: /previous|next/i })).not.toBeInTheDocument();
    expect(dots(card)).toHaveLength(0);
    const [first, second] = card.getAllByRole('listitem');
    expect(second!.textContent!.match(/1:02/g)).toHaveLength(1); // a reel with no link: beside the title only
    const title = within(first!).getByRole('heading', { name: 'Reel 1 (1:01)' });
    const video = first!.querySelector('iframe, figure, a[href*="youtube"]')!;
    expect(video.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(title.nextElementSibling?.textContent).toBe('Demo reel');
  });

  it('says what the member picked or wrote, and the section’s name for every other video or with the switch off', async () => {
    const kindOf = (card: Awaited<ReturnType<typeof featured>>, n: number) => card.getAllByRole('heading', { level: 3 })[n]!.nextElementSibling?.textContent;
    adminStore.setModule('video_types', true);
    const on = await featured(2, 'applicant', { kind: 'Fight scenes', length: '' });
    expect(titles(on)).toEqual(['Reel 1', 'Reel 2 (1:02)']);
    expect([kindOf(on, 0), kindOf(on, 1)]).toEqual(['Fight scenes', 'Demo reel']);
    cleanup();
    adminStore.setModule('video_types', false);
    expect(kindOf(await featured(2, 'applicant', { kind: 'Fight scenes' }), 0)).toBe('Demo reel');
  });

  it('gives three or more a dot for each pair, and View all work still opens them all', async () => {
    const card = await featured(3, 'applicant');
    expect(titles(card)).toEqual(['Reel 1 (1:01)', 'Reel 2 (1:02)']);
    expect(dots(card).map((d) => d.textContent)).toEqual(['Videos, page 1 of 2', 'Videos, page 2 of 2']);
    expect(dots(card)[0]).toHaveAttribute('aria-current', 'true');
    await userEvent.click(dots(card)[1]!);
    expect(titles(card)).toEqual(['Reel 3 (1:03)']);
    expect(dots(card)[1]).toHaveAttribute('aria-current', 'true');
    expect(card.getByRole('button', { name: 'View all work' })).toBeInTheDocument();
  });

  it('with one video, shows its owner where a second one goes, and nobody else', async () => {
    expect((await featured(1, 'member')).getByRole('link', { name: 'Add a second video' })).toHaveAttribute('href', '/me/edit');
  });
  it('with one video, a visitor sees only the video', async () => {
    const card = await featured(1, 'applicant');
    expect(titles(card)).toEqual(['Reel 1 (1:01)']);
    expect(card.queryByRole('link', { name: 'Add a second video' })).not.toBeInTheDocument();
  });
});
