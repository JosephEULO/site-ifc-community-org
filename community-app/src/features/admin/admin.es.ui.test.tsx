import { act, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { chooseLanguageNow as showLanguage } from '@/core/languages';

describe('Admin in Spanish', () => {
  afterEach(async () => {
    await act(() => showLanguage('en'));
  });

  it('shows the module list in Spanish, then English again', async () => {
    useSession.setState({ accountId: 'admin' });
    await act(() => showLanguage('es'));
    const router = createMemoryRouter(routes, { initialEntries: ['/admin?tab=modules'] });
    render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
    expect(await screen.findByRole('heading', { name: 'Módulos de la comunidad' }, { timeout: 10000 })).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Directorio de miembros' })).toBeInTheDocument();
    await act(() => showLanguage('en'));
    expect(await screen.findByRole('heading', { name: 'Community modules' })).toBeInTheDocument();
  });
});
