/** MOBILE-TABBAR-001 (Tony, Dec 29, 2026): the phone tab bar is Home, Rooms, Events, Projects, Me; Me holds your own pages and the rest of the menu. */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';

function renderAt(path: string, accountId: string) {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
}
const W = { timeout: 5000 };

describe('phone tab bar and Me', () => {
  it('member: the five tabs, and Me holds profile, links, settings, Lab, Members and the people groups', { timeout: 20000 }, async () => {
    renderAt('/', 'member');
    const user = userEvent.setup();
    const tabs = await screen.findByRole('navigation', { name: 'Main tabs' }, W);
    const names = [...within(tabs).getAllByRole('link'), ...within(tabs).getAllByRole('button')].map((el) => el.textContent?.trim());
    expect(names).toEqual(['Home', 'Rooms', 'Events', 'Projects', 'Me']);
    await user.click(within(tabs).getByRole('button', { name: 'Me' }));
    const sheet = await screen.findByRole('dialog', undefined, W);
    for (const name of ['My profile', 'Edit profile and links', 'Settings', 'Lab', 'Members', 'Actors']) {
      expect(within(sheet).getAllByRole('link', { name: new RegExp(name) }).length).toBeGreaterThan(0);
    }
    expect(within(sheet).getByRole('link', { name: /Edit profile and links/ })).toHaveAttribute('href', '/me/edit');
  });

  it('signed out: Me offers Sign in and Request an invite', { timeout: 20000 }, async () => {
    renderAt('/', 'visitor');
    const user = userEvent.setup();
    const tabs = await screen.findByRole('navigation', { name: 'Main tabs' }, W);
    await user.click(within(tabs).getByRole('button', { name: 'Me' }));
    const sheet = await screen.findByRole('dialog', undefined, W);
    expect(within(sheet).getByRole('link', { name: /Sign in/ })).toHaveAttribute('href', '/sign-in');
    expect(within(sheet).getByRole('link', { name: /Request an invite/ })).toHaveAttribute('href', '/join');
  });
});
