/** A profile with the pop-up card on (REEL-001): from Featured Work, the Work tab or the classic page, the card swipes through every reel the member has. */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { adminStore } from '@/core/api/adminStore';
import { store } from '@/core/api/store';
import { useSession } from '@/core/auth/session';
import { useLayoutStore } from '@/core/layout';

beforeEach(() => {
  useLayoutStore.setState({ choice: 'studio', openGroups: {} });
  adminStore.setModule('reel_popup', true);
  Element.prototype.scrollTo ??= () => {}; // jsdom has none
});
afterEach(() => { adminStore.setModule('reel_popup', false); adminStore.setModule('video_types', false); store.reset(); });

const open = (path: string) => render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} /></QueryClientProvider>);

it('a click on a video opens the card there, and the member’s other videos follow, the ones on the next page too', async () => {
  const maya = store.byId('m-maya')!;
  store.upsert({ ...maya, portfolio: { ...maya.portfolio, 'demo-reel': ['abcDEF12341', 'abcDEF12342', 'abcDEF12343'].map((id, n) => ({
    id: `reel-${n + 1}`, values: { title: `Reel ${n + 1}`, video: `https://youtu.be/${id}` },
  })) } });
  useSession.setState({ accountId: 'applicant' });
  open('/members/maya-okafor');
  const work = within(await screen.findByRole('region', { name: 'Featured Work' }, { timeout: 5000 }));
  expect(work.queryByRole('button', { name: 'Play the reel: Reel 3' })).not.toBeInTheDocument();
  await userEvent.click(work.getByRole('button', { name: 'Play the reel: Reel 2' }));
  const card = await screen.findByRole('dialog', { name: 'Reel 2' });
  expect(within(card).getByText(/^2 of 3/)).toBeInTheDocument();
  await userEvent.click(within(card).getByRole('button', { name: 'Next video' }));
  expect(card).toHaveAccessibleName('Reel 3');
  expect(within(card).getByTitle('YouTube video player').getAttribute('src')).toContain('abcDEF12343');
  expect(card.querySelectorAll('iframe')).toHaveLength(1);
});

/** Maya as an actor and director: two reel sections, one link the card can't play, and a reel left from a role she no longer has. */
function twoSections() {
  const maya = store.byId('m-maya')!;
  const yt = (n: number, more = {}) => ({ id: `reel-${n}`, values: { title: `Reel ${n}`, video: `https://youtu.be/abcDEF1234${n}`, ...more } });
  store.upsert({ ...maya, roles: [{ roleId: 'actor', rank: 1 }, { roleId: 'director', rank: 2 }], portfolio: {
    'acting-reel': [yt(1), { id: 'reel-x', values: { title: 'Elsewhere', video: 'https://example.com/my-reel' } }, yt(2, { length: '1:05' })],
    'demo-reel': [yt(3, { length: '(2:10)', kind: 'Trailer' }), yt(4)],
    'not-a-section': [yt(5)],
  } });
  useSession.setState({ accountId: 'applicant' });
}

const openWorkTab = async () => userEvent.click(await screen.findByRole('tab', { name: 'Reels & Work' }, { timeout: 5000 }));

it.each([['the Work tab', 'studio'], ['the classic profile', 'classic']] as const)('on %s the card goes on into the member’s other reel sections, in the page’s order, and shows nothing the page doesn’t', async (_, choice) => {
  useLayoutStore.setState({ choice, openGroups: {} });
  adminStore.setModule('video_types', true);
  twoSections();
  open('/members/maya-okafor');
  if (choice === 'studio') await openWorkTab();
  await userEvent.click(await screen.findByRole('button', { name: 'Play the reel: Reel 2' }, { timeout: 5000 }));
  const card = await screen.findByRole('dialog', { name: 'Reel 2 (1:05)' });
  expect(within(card).getByText(/^2 of 4/)).toBeInTheDocument();
  expect(within(card).getByText('Acting reel')).toBeInTheDocument(); // no type picked: its section's name
  await userEvent.click(within(card).getByRole('button', { name: 'Next video' }));
  expect(card).toHaveAccessibleName('Reel 3 (2:10)');
  expect(within(card).getByText('Trailer')).toBeInTheDocument();
  await userEvent.click(within(card).getByRole('button', { name: 'Next video' }));
  expect(card).toHaveAccessibleName('Reel 4');
  expect(within(card).getByRole('button', { name: 'Next video' })).toHaveAttribute('aria-disabled', 'true');
});

it('with the types of video switched off, the card says the section, not the type the member picked', async () => {
  twoSections();
  open('/members/maya-okafor');
  await openWorkTab();
  await userEvent.click(await screen.findByRole('button', { name: 'Play the reel: Reel 3' }, { timeout: 5000 }));
  const card = await screen.findByRole('dialog', { name: 'Reel 3 (2:10)' });
  expect(within(card).queryByText('Trailer')).not.toBeInTheDocument();
  expect(within(card).getByText('Demo reel')).toBeInTheDocument();
});
