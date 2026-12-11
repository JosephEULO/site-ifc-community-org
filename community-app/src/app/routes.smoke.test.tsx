import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { routes } from './router';
import { useSession } from '@/core/auth/session';
import { demoAccounts } from '@/core/auth/demoAccounts';

const paths = ['/', '/join', '/me/edit', '/spaces', '/spaces/lounge', '/spaces/shore-shorts', '/lab', '/lab/apply', '/members', '/members/maya-okafor', '/events', '/projects', '/talent', '/messages', '/admin', '/sign-in', '/forgot-password', '/reset-password', '/auth/callback', '/welcome', '/settings', '/nope'];

describe('every screen renders for every demo account', () => {
  for (const account of demoAccounts) {
    for (const path of paths) {
      it(`${account.id} ${path}`, async () => {
        useSession.setState({ accountId: account.id });
        const router = createMemoryRouter(routes, { initialEntries: [path] });
        render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
        expect(await screen.findAllByRole('heading', { level: 1 })).not.toHaveLength(0);
      });
    }
  }
});
