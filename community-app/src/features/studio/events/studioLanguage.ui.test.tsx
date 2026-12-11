import { act, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { useLayoutStore } from '@/core/layout';
import { showLanguage } from '@/core/i18n';

const W = { timeout: 5000 };

describe('Studio wording in Spanish', () => {
  afterEach(async () => {
    await act(() => showLanguage('en'));
  });

  it('shows the Events page in Spanish and back in English', async () => {
    useLayoutStore.setState({ choice: 'studio', openGroups: {} });
    useSession.setState({ accountId: 'member' });
    const router = createMemoryRouter(routes, { initialEntries: ['/events'] });
    render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
    expect(await screen.findByRole('heading', { level: 1, name: 'Events' }, W)).toBeInTheDocument();

    await act(() => showLanguage('es'));
    expect(await screen.findByRole('heading', { level: 1, name: 'Eventos' }, W)).toBeInTheDocument();

    await act(() => showLanguage('en'));
    expect(await screen.findByRole('heading', { level: 1, name: 'Events' }, W)).toBeInTheDocument();
  });
});
