import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { adminStore } from '@/core/api/adminStore';
import { toAdminOverview } from '@/core/api/adminOverview';
import { useSession } from '@/core/auth/session';

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

describe('Admin Overview: new look switch (Joey, Nov 27)', () => {
  afterEach(() => adminStore.setModule('admin_overview_look', false));

  it('starts off: the Super Admin gets the current Overview', async () => {
    useSession.setState({ accountId: 'admin' });
    renderAt('/admin');
    expect(await screen.findByText('Pending Lab applications')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'At a glance' })).not.toBeInTheDocument();
  });

  it('a Super Admin can try it at /admin?look=new', async () => {
    useSession.setState({ accountId: 'admin' });
    renderAt('/admin?look=new');
    expect(await screen.findByRole('heading', { name: 'At a glance' })).toBeInTheDocument();
    expect(await screen.findByRole('img', { name: 'Members, last 12 months' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Modules switched on' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Lab applications by status' })).toBeInTheDocument();
    // The review queue and recent activity stay under the new charts.
    expect(document.getElementById('queue')).not.toBeNull();
  });

  it('switched on: the new Overview shows without the try-it link', async () => {
    adminStore.setModule('admin_overview_look', true);
    useSession.setState({ accountId: 'admin' });
    renderAt('/admin');
    expect(await screen.findByRole('heading', { name: 'At a glance' })).toBeInTheDocument();
    const needs = await screen.findByRole('region', { name: 'What needs you' });
    expect(needs).toHaveTextContent(/waiting for your decision/);
  });
});

describe('toAdminOverview', () => {
  it('turns odd values into safe whole numbers and drops empty groups', () => {
    const ov = toAdminOverview({
      members: '12', newWeek: -3, newMonth: 2.7, profilesFinished: 'x',
      months: [{ month: '2026-11', total: 12 }], weeks: 'nope',
      signups: { new: 2, invited: null, joined: 1 },
      applications: { pending: 1, approved: 4 },
      roles: [{ id: 'a', label: 'Actors', members: 3 }, { id: 'b', label: '', members: 2 }, { id: 'c', label: 'Camera', members: 0 }],
      noRole: 5,
    })!;
    expect(ov.members).toBe(12);
    expect(ov.newWeek).toBe(0);
    expect(ov.newMonth).toBe(2);
    expect(ov.profilesFinished).toBe(0);
    expect(ov.months).toEqual([{ month: '2026-11', total: 12 }]);
    expect(ov.weeks).toEqual([]);
    expect(ov.signups).toEqual({ new: 2, invited: 0, joined: 1 });
    expect(ov.applications).toEqual({ pending: 1, more_information_requested: 0, approved: 4, declined: 0 });
    expect(ov.roles).toEqual([{ id: 'a', label: 'Actors', members: 3 }]);
    expect(toAdminOverview(null)).toBeNull();
    expect(toAdminOverview('x')).toBeNull();
  });
});
