// Film details on the Screening Room's Submit a film form (Joey, 2026-11-28: "add a optional Synopsis, poster image, and
// Genre Dropdown", then "Add all of them"), behind the screening_film_details switch.
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { adminStore, MODULES_OFF_BY_DEFAULT } from '@/core/api/adminStore';
import { buildViewer } from '@/core/api/mockApi';
import { useSession } from '@/core/auth/session';
import { getFilm, updateFilm } from '@/core/collab';
import { resetDemoCollab } from '@/core/collab/mockCollab';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

function renderAt(path: string, accountId = 'member') {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

afterEach(() => { adminStore.setModule('screening_film_details', false); resetDemoCollab(); });

describe('Film details in the Screening Room (switch screening_film_details)', () => {
  it('starts off', () => {
    expect(MODULES_OFF_BY_DEFAULT.has('screening_film_details')).toBe(true);
  });

  it('off: the Submit a film form and the film page look as before', async () => {
    const user = userEvent.setup();
    renderAt('/screening');
    await user.click(await screen.findByRole('button', { name: 'Submit a film' }, { timeout: 4000 }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByRole('heading', { name: 'Film details (optional)' })).not.toBeInTheDocument();
    expect(within(dialog).queryByLabelText('Genre')).not.toBeInTheDocument();
    expect(within(dialog).getByLabelText('Credits (optional)')).toBeInTheDocument();
  });

  it('off: a film keeps its details hidden', async () => {
    renderAt('/screening/film-late-shift');
    expect(await screen.findByRole('heading', { name: 'Late Shift', level: 1 }, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Festivals and awards' })).not.toBeInTheDocument();
    expect(screen.queryByRole('img', { name: 'Poster for Late Shift' })).not.toBeInTheDocument();
  });

  it('on: the film page shows the poster, laurels, facts, linked credits and the advisory', async () => {
    adminStore.setModule('screening_film_details', true);
    renderAt('/screening/film-late-shift');
    expect(await screen.findByRole('heading', { name: 'Late Shift', level: 1 }, { timeout: 4000 })).toBeInTheDocument();
    expect(await screen.findByRole('img', { name: 'Poster for Late Shift' })).toBeInTheDocument();
    const laurels = screen.getByRole('list', { name: 'Festivals and awards' });
    expect(within(laurels).getByText('Best Short')).toBeInTheDocument();
    expect(within(laurels).getByText('Garden State Film Days')).toBeInTheDocument();
    expect(screen.getByText('Drama')).toBeInTheDocument();
    expect(screen.getByText('Subtitles: Spanish')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Rosa Delgado/ })).toHaveAttribute('href', '/members/rosa-delgado');
    expect(screen.getByText('Brief strong language')).toBeInTheDocument();
  });

  it('on: the Screening Room filters by genre and year', async () => {
    adminStore.setModule('screening_film_details', true);
    const user = userEvent.setup();
    renderAt('/screening');
    const filters = await screen.findByRole('search', { name: 'Filter films' }, { timeout: 4000 });
    await user.selectOptions(within(filters).getByLabelText('Genre'), 'drama');
    await waitFor(() => expect(screen.queryByText('Tears of Steel')).not.toBeInTheDocument());
    expect(screen.getByText('Late Shift')).toBeInTheDocument();
    await user.click(within(filters).getByRole('button', { name: 'Clear filters' }));
    await user.selectOptions(within(filters).getByLabelText('Year'), '2012');
    await waitFor(() => expect(screen.queryByText('Late Shift')).not.toBeInTheDocument());
    expect(screen.getByText('Tears of Steel')).toBeInTheDocument();
  });

  it('on: a member submits a film with a genre, a credit linked to a member and a laurel', { timeout: 30000 }, async () => {
    adminStore.setModule('screening_film_details', true);
    const user = userEvent.setup();
    const router = renderAt('/screening');
    await user.click(await screen.findByRole('button', { name: 'Submit a film' }, { timeout: 4000 }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'Film details (optional)' })).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Title'), 'Night Bus');
    await user.type(within(dialog).getByLabelText('Logline'), 'A driver and one passenger cross the city at 3 a.m.');
    await user.type(within(dialog).getByLabelText('YouTube or Vimeo link'), 'https://vimeo.com/76979871');
    await user.type(within(dialog).getByLabelText('Synopsis'), 'The last bus, the longest night.');
    await user.selectOptions(within(dialog).getByLabelText('Genre'), 'thriller');
    await user.selectOptions(within(dialog).getByLabelText('Format'), 'short');
    await user.type(within(dialog).getByLabelText('Year'), '2025');
    await user.click(within(dialog).getByRole('button', { name: 'Director' }));
    await user.type(within(dialog).getByLabelText('Name for credit 1'), 'rosa');
    await user.click(await within(dialog).findByRole('option', { name: /Rosa Delgado/ }, { timeout: 4000 }));
    expect(within(dialog).getByText('Linked')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Add a festival or award' }));
    await user.type(within(dialog).getByLabelText('Festival 1'), 'Night Owl Fest');
    await user.type(within(dialog).getByLabelText('Award or selection 1'), 'Official Selection');
    await user.click(within(dialog).getByLabelText(/rights to share/));
    await user.click(within(dialog).getByLabelText(/Everyone on screen/));
    await user.click(within(dialog).getByRole('button', { name: 'Submit for review' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument(), { timeout: 4000 });
    await user.click(await screen.findByRole('link', { name: /Night Bus/ }, { timeout: 4000 }));
    expect(await screen.findByRole('heading', { name: 'Night Bus', level: 1 }, { timeout: 4000 })).toBeInTheDocument();
    expect(router.state.location.pathname).toMatch(/^\/screening\//);
    expect(screen.getByText('Thriller')).toBeInTheDocument();
    expect(screen.getByText('The last bus, the longest night.')).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Festivals and awards' })).getByText('Night Owl Fest')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Rosa Delgado/ })).toBeInTheDocument();
  });

  it('on: a credit links a member from the keyboard alone (arrow keys and Enter)', { timeout: 20000 }, async () => {
    adminStore.setModule('screening_film_details', true);
    const user = userEvent.setup();
    renderAt('/screening');
    await user.click(await screen.findByRole('button', { name: 'Submit a film' }, { timeout: 4000 }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Director' }));
    const name = within(dialog).getByRole('combobox', { name: 'Name for credit 1' });
    await user.click(name);
    await user.keyboard('rosa');
    await within(dialog).findByRole('option', { name: /Rosa Delgado/ }, { timeout: 4000 });
    expect(name).toHaveAttribute('aria-expanded', 'true');
    await user.keyboard('{ArrowDown}');
    expect(name.getAttribute('aria-activedescendant')).toBe(within(dialog).getByRole('option', { name: /Rosa Delgado/ }).id);
    await user.keyboard('{Enter}');
    expect(within(dialog).getByText('Linked')).toBeInTheDocument();
    expect(within(dialog).getByText('Rosa Delgado')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Unlink' })).toHaveFocus();
  });

  it('on: a trailer that isn’t YouTube or Vimeo is refused', async () => {
    adminStore.setModule('screening_film_details', true);
    const user = userEvent.setup();
    renderAt('/screening');
    await user.click(await screen.findByRole('button', { name: 'Submit a film' }, { timeout: 4000 }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Title'), 'Night Bus');
    await user.type(within(dialog).getByLabelText('Logline'), 'A driver and one passenger cross the city at 3 a.m.');
    await user.type(within(dialog).getByLabelText('YouTube or Vimeo link'), 'https://vimeo.com/76979871');
    await user.type(within(dialog).getByLabelText('Trailer link (YouTube or Vimeo)'), 'https://example.com/trailer.mp4');
    await user.click(within(dialog).getByLabelText(/rights to share/));
    await user.click(within(dialog).getByLabelText(/Everyone on screen/));
    await user.click(within(dialog).getByRole('button', { name: 'Submit for review' }));
    expect(await within(dialog).findByText('The trailer link is a YouTube or Vimeo address.')).toBeInTheDocument();
  });

  it('on: awards added to a listed film wait for the team, who can say they’re right', async () => {
    adminStore.setModule('screening_film_details', true);
    const amara = buildViewer('m-amara');
    const f = (await getFilm(amara, 'film-late-shift'))!;
    expect((await updateFilm(amara, f.id, { title: f.title, logline: f.logline, runtimeMinutes: f.runtimeMinutes, credits: f.credits, feedbackWanted: f.feedbackWanted,
      laurels: [...f.details!.laurels, { festival: 'Later Fest', award: 'Winner', year: 2026 }] })).ok).toBe(true);
    const user = userEvent.setup();
    renderAt('/screening', 'moderator');
    expect(await screen.findByRole('heading', { name: 'Waiting for your review (2)' }, { timeout: 4000 })).toBeInTheDocument();
    cleanup();
    renderAt('/screening/film-late-shift', 'moderator');
    await user.click(await screen.findByRole('button', { name: 'They’re right' }, { timeout: 4000 }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'They’re right' })).not.toBeInTheDocument());
    expect(screen.getByRole('heading', { name: 'Late Shift', level: 1 })).toBeInTheDocument();
  });
});
