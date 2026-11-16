import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { adminStore } from '@/core/api/adminStore';
import { eventStore } from '@/core/api/eventStore';
import { resetDemoChallenges } from '@/core/challenges';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
const W = { timeout: 5000 };
function renderAt(path: string, accountId: string) {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
beforeEach(() => { resetDemoChallenges(); eventStore.reset(); adminStore.replaceModules({}); });

describe('Challenges (Builder 3, 2026-11-16)', () => {
  it('lists open, upcoming and past challenges, with Script to Screen as its own kind', { timeout: 20000 }, async () => {
    const user = userEvent.setup();
    renderAt('/challenges', 'member');
    expect(await screen.findByRole('heading', { level: 1, name: 'Challenges' }, W)).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'One Location, One Light' }, W)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Coming up/ }));
    expect(screen.getByRole('link', { name: 'Script to Screen 2027' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Past/ }));
    expect(screen.getByRole('heading', { name: 'No past challenges yet' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Create a challenge' })).not.toBeInTheDocument();
  });

  it('a member enters an open challenge with a film link and can change it', { timeout: 30000 }, async () => {
    const user = userEvent.setup();
    renderAt('/challenges/one-location-one-light', 'member');
    expect(await screen.findByRole('heading', { level: 1, name: 'One Location, One Light' }, W)).toBeInTheDocument();
    const form = screen.getByRole('region', { name: 'Enter this challenge' });
    await user.type(within(form).getByLabelText('Film title'), 'Kitchen Bulb');
    await user.type(within(form).getByLabelText('Link to your film'), 'http://not-secure.test');
    await user.click(within(form).getByRole('button', { name: 'Send entry' }));
    expect(await within(form).findByText(/starts with https/)).toBeInTheDocument();
    expect(within(form).getByText(/Confirm that the work is yours/)).toBeInTheDocument();
    await user.clear(within(form).getByLabelText('Link to your film'));
    await user.type(within(form).getByLabelText('Link to your film'), 'https://vimeo.com/1');
    await user.click(within(form).getByLabelText(/I made this film/));
    await user.click(within(form).getByRole('button', { name: 'Send entry' }));
    expect(await screen.findByRole('region', { name: 'Your entry' }, W)).toBeInTheDocument();
    expect(screen.getByText('Entry saved.')).toBeInTheDocument();
    // Members don't see other entries before the deadline.
    expect(screen.queryByText('Porch Light')).not.toBeInTheDocument();
  });

  it('the team creates a challenge and its kickoff and screening appear in Events', { timeout: 30000 }, async () => {
    const user = userEvent.setup();
    const router = renderAt('/challenges', 'moderator');
    await user.click(await screen.findByRole('button', { name: 'Create a challenge' }, W));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Title'), 'Rain Week');
    await user.selectOptions(within(dialog).getByLabelText('Kind'), 'weekly');
    await user.type(within(dialog).getByLabelText(/Summary/), 'A short where the weather is the main character.');
    await user.click(within(dialog).getByRole('button', { name: 'Create challenge' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Rain Week' }, W)).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/challenges/rain-week');
    const titles = eventStore.all().map((e) => e.title);
    expect(titles).toContain('Rain Week: kickoff');
    expect(titles).toContain('Rain Week: screening');
    const calendar = screen.getByRole('region', { name: 'Calendar' });
    expect(within(calendar).getAllByRole('link', { name: /See it in Events/ })).toHaveLength(2);
  });

  it('the team gives awards after the deadline; members see winners once results are published', { timeout: 30000 }, async () => {
    adminStore.setModule('demo_content', true);
    const user = userEvent.setup();
    renderAt('/challenges/forty-eight-hour-night-shoot', 'moderator');
    const gallery = await screen.findByRole('region', { name: 'Winners and entries' }, W);
    expect(await within(gallery).findByRole('heading', { name: 'Last Train Out' }, W)).toBeInTheDocument();
    expect(within(gallery).getByText('1. Winner')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Take down results' }));
    expect(await screen.findByRole('region', { name: 'Entries' }, W)).toBeInTheDocument();
    const entries = screen.getByRole('region', { name: 'Entries' });
    const nia = within(entries).getByRole('heading', { name: 'Neon Laundromat' }).closest('article')!;
    await user.type(within(nia).getByLabelText('Award'), 'Best sound');
    await user.click(within(nia).getByRole('button', { name: 'Save award for Neon Laundromat' }));
    await waitFor(() => expect(within(screen.getByRole('region', { name: 'Entries' })).getByText('Best sound')).toBeInTheDocument(), W);
  });

  it('demo challenges show only while demo content is on', { timeout: 20000 }, async () => {
    adminStore.setModule('demo_content', false);
    const user = userEvent.setup();
    renderAt('/challenges', 'member');
    await screen.findByRole('heading', { level: 1, name: 'Challenges' }, W);
    await user.click(screen.getByRole('button', { name: /^Past/ }));
    expect(screen.queryByRole('link', { name: '48-Hour Night Shoot' })).not.toBeInTheDocument();
  });

  it('older challenges (Projects marked Challenge) still open at their old link', { timeout: 20000 }, async () => {
    renderAt('/challenges/pr1', 'member');
    expect(await screen.findByRole('heading', { level: 1, name: 'One Location, One Light' }, W)).toBeInTheDocument();
  });

  it('switched off: members find nothing, not even in the menu; the Super Admin sees it with a note', { timeout: 20000 }, async () => {
    adminStore.setModule('challenges', false);
    renderAt('/challenges', 'member');
    expect(await screen.findByRole('heading', { name: 'This page isn’t available' }, W)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /^Challenges$/ })).not.toBeInTheDocument();
  });

  it('switched off: the Super Admin still sees it, with the off note', { timeout: 20000 }, async () => {
    adminStore.setModule('challenges', false);
    renderAt('/challenges', 'admin');
    expect(await screen.findByRole('heading', { level: 1, name: 'Challenges' }, W)).toBeInTheDocument();
    expect(screen.getByText(/Only you can see them while you set them up/)).toBeInTheDocument();
  });
});
