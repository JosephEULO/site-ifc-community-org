/** Featured Work with the pop-up card on (REEL-001): the card swipes through every reel the member has, not only the two on show. */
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
  Element.prototype.scrollBy ??= () => {}; // jsdom has none
});
afterEach(() => { adminStore.setModule('reel_popup', false); store.reset(); });

it('a click on a video opens the card there, and the member’s other videos follow, the ones on the next page too', async () => {
  const maya = store.byId('m-maya')!;
  store.upsert({ ...maya, portfolio: { ...maya.portfolio, 'demo-reel': ['abcDEF12341', 'abcDEF12342', 'abcDEF12343'].map((id, n) => ({
    id: `reel-${n + 1}`, values: { title: `Reel ${n + 1}`, video: `https://youtu.be/${id}` },
  })) } });
  useSession.setState({ accountId: 'applicant' });
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/members/maya-okafor'] })} /></QueryClientProvider>);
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
