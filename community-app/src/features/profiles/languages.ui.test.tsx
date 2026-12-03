import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { buildViewer } from '@/core/api/mockApi';
import { useSession } from '@/core/auth/session';
import { currentLanguage } from '@/core/i18n';
import { getMyLanguage, setMyLanguage } from '@/core/languages';

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
}

describe('Members in Spanish (Languages module)', () => {
  it('shows the directory wording and the built-in category names in Spanish, then English again', async () => {
    useSession.setState({ accountId: 'member' });
    // The member starts with English saved, so the site's language never comes from this browser's choice.
    const viewer = buildViewer('m-maya');
    expect((await setMyLanguage(viewer, 'en')).ok).toBe(true);
    const user = userEvent.setup();
    renderAt('/members');
    expect(await screen.findByRole('button', { name: 'All members' })).toBeInTheDocument();

    // Switch with the real language picker, as a member would; it saves the choice to their account.
    await user.selectOptions(await screen.findByRole('combobox', { name: /Language/ }), 'es');
    await waitFor(async () => expect((await getMyLanguage(viewer))?.language).toBe('es'));
    await waitFor(() => expect(currentLanguage()).toBe('es'));
    expect(await screen.findByRole('combobox', { name: /Idioma/ })).toHaveValue('es');
    expect(await screen.findByRole('button', { name: 'Todos los miembros' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cineasta' })).toBeInTheDocument();

    await user.selectOptions(screen.getByRole('combobox', { name: /Idioma/ }), 'en');
    await waitFor(async () => expect((await getMyLanguage(viewer))?.language).toBe('en'));
    await waitFor(() => expect(currentLanguage()).toBe('en'));
    expect(await screen.findByRole('combobox', { name: /Language/ })).toHaveValue('en');
    expect(await screen.findByRole('button', { name: 'All members' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Filmmaker' })).toBeInTheDocument();
  });
});
