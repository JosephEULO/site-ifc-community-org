import { act, cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { chooseLanguageNow as showLanguage } from '@/core/languages';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

describe('the Help page in Spanish', () => {
  afterEach(async () => {
    await act(() => showLanguage('en'));
    cleanup();
  });

  it('shows the report-a-bug form in Spanish, then English again', async () => {
    useSession.setState({ accountId: 'member' });
    await act(() => showLanguage('es'));
    const router = createMemoryRouter(routes, { initialEntries: ['/help'] });
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
    expect(await screen.findByRole('heading', { name: 'Informar de un error' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Enviar informe' })).toBeInTheDocument();
    await act(() => showLanguage('en'));
    expect(await screen.findByRole('heading', { name: 'Report a bug' })).toBeInTheDocument();
  });
});
