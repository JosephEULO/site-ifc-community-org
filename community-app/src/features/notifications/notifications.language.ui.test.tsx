import { act, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { chooseLanguageNow as showLanguage } from '@/core/languages';
import type { AppNotification } from '@/core/types';
import { notificationText } from './NotificationsPage';

function renderAt(path: string) {
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} /></QueryClientProvider>);
}

describe('notifications and Settings in Spanish (Languages module)', () => {
  afterEach(async () => { await act(() => showLanguage('en')); });

  it('makes each notification line from its kind and names, in the language on screen', async () => {
    const n = { id: 'n1', kind: 'reply', read: false, createdAt: new Date().toISOString(), actor: { displayName: 'Maya Chen' } } as unknown as AppNotification;
    expect(notificationText(n)).toBe('Maya Chen commented on your post');
    await act(() => showLanguage('es'));
    expect(notificationText(n)).toBe('Maya Chen comentó tu publicación');
  });

  it('shows the Settings page in Spanish, then back in English', async () => {
    useSession.setState({ accountId: 'member' });
    await act(() => showLanguage('es'));
    renderAt('/settings');
    expect(await screen.findByRole('heading', { level: 1, name: 'Configuración' }, { timeout: 5000 })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Apariencia' })).toBeInTheDocument();
    await act(() => showLanguage('en'));
    expect(await screen.findByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument();
  });
});
