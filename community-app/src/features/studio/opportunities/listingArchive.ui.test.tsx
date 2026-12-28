/** Listing archive (Joey, Nov 28: "Build it"): the poster or the Super Admin deletes a casting call or job, after a confirm step. */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { buildViewer } from '@/core/api/mockApi';
import { adminStore } from '@/core/api/adminStore';
import { useLayoutStore } from '@/core/layout';
import { deleteListing, getCastingCall, getJob, listSavedListings, saveCastingCall, saveJob, toggleSavedListing } from '@/core/collab';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

const input = { title: 'Boom op for a pilot', kind: 'gig' as const, department: 'Sound', rate: '$300/day', dates: 'May 2', location: 'Newark', remote: false,
  description: 'One long day on a pilot, we bring the kit.', applyBy: null };

async function postJob() {
  const r = await saveJob(buildViewer('m-joseph'), null, input);
  if (!r.ok) throw new Error(r.errors.join(' '));
  return r.value;
}

describe('Deleting a listing', () => {
  beforeEach(() => useLayoutStore.setState({ choice: 'studio', openGroups: {} }));
  afterEach(() => adminStore.setModule('listing_archive', false));

  it('switch off: no Delete button, and the delete is refused', async () => {
    const id = await postJob();
    useSession.setState({ accountId: 'admin' });
    renderAt(`/jobs/${id}`);
    await screen.findByRole('heading', { name: input.title }, { timeout: 5000 });
    expect(screen.queryByRole('button', { name: /^Delete/ })).toBeNull();
    expect(await deleteListing(buildViewer('m-joseph'), { jobId: id })).toEqual({ ok: false, errors: ['Deleting listings is switched off right now.'] });
  });

  it('a moderator sees no Delete on someone else’s job, and the delete is refused', async () => {
    adminStore.setModule('listing_archive', true);
    const id = await postJob();
    useSession.setState({ accountId: 'moderator' });
    renderAt(`/jobs/${id}`);
    await screen.findByRole('heading', { name: input.title }, { timeout: 5000 });
    expect(screen.queryByRole('button', { name: /^Delete/ })).toBeNull();
    expect(await deleteListing(buildViewer('m-sam'), { jobId: id })).toEqual({ ok: false, errors: ['That job isn’t yours to delete.'] });
  });

  it('the poster confirms first, then the job is gone, from Saved too', async () => {
    adminStore.setModule('listing_archive', true);
    const id = await postJob();
    const maya = buildViewer('m-maya');
    await toggleSavedListing(maya, { jobId: id });
    expect(await listSavedListings(maya)).toContain(`job:${id}`);
    useSession.setState({ accountId: 'admin' });
    const router = renderAt(`/jobs/${id}`);
    fireEvent.click(await screen.findByRole('button', { name: /^Delete/ }, { timeout: 5000 }));
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Delete this job for good? Its applications go with it, and it leaves everyone’s Saved.');
    fireEvent.click(screen.getByRole('button', { name: 'Keep it' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(await getJob(maya, id)).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /^Delete/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete for good' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs'), { timeout: 5000 });
    expect(await getJob(maya, id)).toBeNull();
    expect(await listSavedListings(maya)).not.toContain(`job:${id}`);
  }, 15000);

  it('the Super Admin deletes someone else’s casting call in the classic layout too', async () => {
    adminStore.setModule('listing_archive', true);
    useLayoutStore.setState({ choice: 'classic', openGroups: {} });
    const made = await saveCastingCall(buildViewer('m-rosa'), null, { title: 'Narrator for a short', roleName: 'Narrator', description: 'A calm voice for a ten minute short.',
      paid: false, pay: '', shootDates: 'June', location: '', remote: true, applyBy: null });
    if (!made.ok) throw new Error(made.errors.join(' '));
    useSession.setState({ accountId: 'admin' });
    const router = renderAt(`/casting/${made.value}`);
    fireEvent.click(await screen.findByRole('button', { name: /^Delete/ }, { timeout: 5000 }));
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Delete this casting call for good?');
    fireEvent.click(screen.getByRole('button', { name: 'Delete for good' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/casting'), { timeout: 5000 });
    expect(await getCastingCall(buildViewer('m-rosa'), made.value)).toBeNull();
  }, 15000);
});
