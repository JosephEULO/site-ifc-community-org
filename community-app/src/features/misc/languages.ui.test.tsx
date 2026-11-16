import { act, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { chooseLanguageNow as showLanguage } from '@/core/languages';
import { useSession } from '@/core/auth/session';

afterEach(async () => { await act(() => showLanguage('en')); });

describe('the site shell in Spanish (Languages module)', () => {
  it('shows the menu and a missing page in Spanish, then English again', async () => {
    useSession.setState({ accountId: 'member' });
    await act(() => showLanguage('es'));
    const router = createMemoryRouter(routes, { initialEntries: ['/no-such-page'] });
    render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
    expect(await screen.findByRole('heading', { name: 'Esa escena quedó fuera del corte final' })).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /Espacios/ }).length).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: 'Volver al inicio' })).toHaveAttribute('href', '/');
    await act(() => showLanguage('en'));
    expect(await screen.findByRole('heading', { name: 'That scene was cut' })).toBeInTheDocument();
  });
});
