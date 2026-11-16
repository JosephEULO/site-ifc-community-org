import { act, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { chooseLanguageNow as showLanguage } from '@/core/languages';

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
}

describe('Members in Spanish (Languages module)', () => {
  it('shows the directory wording and the built-in category names in Spanish, then English again', async () => {
    useSession.setState({ accountId: 'member' });
    renderAt('/members');
    expect(await screen.findByRole('button', { name: 'All members' })).toBeInTheDocument();
    try {
      await act(() => showLanguage('es'));
      expect(await screen.findByRole('button', { name: 'Todos los miembros' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Cineasta' })).toBeInTheDocument();
    } finally {
      await act(() => showLanguage('en'));
    }
    expect(await screen.findByRole('button', { name: 'All members' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Filmmaker' })).toBeInTheDocument();
  });
});
