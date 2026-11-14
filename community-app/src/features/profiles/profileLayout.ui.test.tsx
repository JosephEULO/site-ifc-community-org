import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { iconKindFor } from './SocialIcon';

function renderAt(path: string, accountId: string) {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
const W = { timeout: 5000 };
const sideOf = () => screen.getByRole('complementary', { name: 'About this member' });

describe('profile links as icons (Joey, 2026-11-14)', () => {
  it('shows each link as an icon named for screen readers, opening in a new tab', async () => {
    renderAt('/members/maya-okafor', 'lab');
    const list = await screen.findByRole('list', { name: 'Links' }, W);
    const links = within(list).getAllByRole('link');
    expect(links.map((a) => a.getAttribute('title'))).toEqual([
      'Website: maya-okafor.example', 'Portfolio: maya-okafor.example/work', 'Instagram: instagram.com/mayaokafor.example', 'IMDb: imdb.com/name/nm0000000', 'Vimeo: vimeo.com/mayaokaforexample',
    ]);
    expect(within(list).getByRole('link', { name: /Instagram: instagram.com\/mayaokafor.example \(opens in a new tab\)/ })).toHaveAttribute('target', '_blank');
  });

  it('a Website link on a known site shows that site’s mark', () => {
    expect(iconKindFor({ kind: 'website', url: 'https://www.youtube.com/@maya' })).toBe('youtube');
    expect(iconKindFor({ kind: 'website', url: 'https://maya.example' })).toBe('website');
    expect(iconKindFor({ kind: 'imdb', url: 'https://www.imdb.com/name/nm1/' })).toBe('imdb');
  });
});

describe('moving profile sections between columns (Joey, 2026-11-14)', () => {
  it('the member moves a section to the other column and reorders, saves, and the layout stays', { timeout: 20000 }, async () => {
    const user = userEvent.setup();
    renderAt('/members/maya-okafor', 'member');
    await user.click(await screen.findByRole('button', { name: 'Arrange sections' }, W));
    await user.click(screen.getByRole('button', { name: 'To main column: Links' }));
    await user.click(screen.getByRole('button', { name: 'Down: Roles' }));
    await user.click(screen.getByRole('button', { name: 'Save layout' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Arrange sections' })).toBeInTheDocument(), W);
    const side = sideOf();
    expect(within(side).getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['About', 'Roles']);
    expect(within(side).queryByRole('heading', { name: 'Links' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Links' })).toBeInTheDocument();
  });

  it('another member sees no Arrange button', async () => {
    renderAt('/members/maya-okafor', 'lab');
    await screen.findByRole('list', { name: 'Links' }, W);
    expect(screen.queryByRole('button', { name: 'Arrange sections' })).not.toBeInTheDocument();
  });
});

describe('event pages (Joey, 2026-11-14: "Members should be able to click into events")', () => {
  it('opens an event from the Events list on its own page with RSVP, and back', { timeout: 20000 }, async () => {
    const user = userEvent.setup();
    const router = renderAt('/events', 'member');
    const title = await screen.findByRole('link', { name: 'Shoot With What You Got: Phone Cinematography' }, W);
    await user.click(title);
    expect(await screen.findByRole('heading', { level: 1, name: 'Shoot With What You Got: Phone Cinematography' }, W)).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/events/e1');
    await user.click(screen.getByRole('link', { name: /All events/ }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Events & Workshops' }, W)).toBeInTheDocument();
  });

  it('says so when an event isn’t there', async () => {
    renderAt('/events/nope', 'member');
    expect(await screen.findByRole('heading', { level: 1, name: 'This event isn’t available' }, W)).toBeInTheDocument();
  });
});
