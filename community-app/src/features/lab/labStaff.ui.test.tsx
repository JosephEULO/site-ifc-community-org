import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { membershipStore } from '@/core/api/membershipStore';
import { LAB_SPACE_ID } from '@/core/api/seed';

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

// Joey, Nov 29: "I am the admin for Indie film lab section. its asking me to Apply to Join the Lab".
describe('the Lab for the people who run it', () => {
  it('a Super Admin without a Lab membership sees the Lab as an insider, never Apply to Join', async () => {
    membershipStore.remove('m-joseph', LAB_SPACE_ID);
    useSession.setState({ accountId: 'admin' });
    renderAt('/lab');
    expect(await screen.findByText('You run the Lab')).toBeInTheDocument();
    expect(await screen.findByText(/Lab challenge cut is locked/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Apply to Join/ })).not.toBeInTheDocument();
  });

  it('on the Rooms page the Lab shows Lab admin instead of Apply', async () => {
    membershipStore.remove('m-joseph', LAB_SPACE_ID);
    useSession.setState({ accountId: 'admin' });
    renderAt('/spaces');
    expect(await screen.findByText('Lab admin')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Apply' })).not.toBeInTheDocument();
  });
});

describe('open Rooms keep Join for the people who run the site', () => {
  it('a Super Admin who is not in an open Room still gets Join there', async () => {
    const { joinState } = await import('@/core/api/mockApi');
    const { buildViewer } = await import('@/core/api/mockApi');
    const { spaces } = await import('@/core/api/seed');
    const open = spaces.find((s) => (s.visibility === 'public' || s.visibility === 'members') && !s.moderatorIds?.includes('m-joseph'))!;
    membershipStore.remove('m-joseph', LAB_SPACE_ID);
    membershipStore.remove('m-joseph', open.id);
    const admin = buildViewer('m-joseph');
    expect(joinState(admin, open)).not.toBe('staff');
    const lab = spaces.find((s) => s.id === LAB_SPACE_ID)!;
    expect(joinState(admin, lab)).toBe('staff');
  });
});
