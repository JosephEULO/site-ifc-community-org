import { act, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { chooseLanguageNow as showLanguage } from '@/core/languages';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

afterEach(async () => { await act(() => showLanguage('en')); });

describe('Languages: the Job board in Spanish', () => {
  it('shows its own wording in Spanish, and the department choices by key', { timeout: 20000 }, async () => {
    await act(() => showLanguage('es'));
    useSession.setState({ accountId: 'member' });
    const router = createMemoryRouter(routes, { initialEntries: ['/jobs'] });
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
    expect(await screen.findByRole('heading', { level: 1, name: 'Bolsa de trabajo' }, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Todos los departamentos' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Iluminación y maquinaria' })).toHaveValue('Lighting & Grip');
  });
});
