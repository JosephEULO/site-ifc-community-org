/** Sign in to IndieMDb: one tap goes back to IndieMDb with a one-time code; plain words when it isn't set up. */
import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import Screen from '../../ui/Screen';
import type { ConnectorApi } from '../../client/api';

vi.mock('@/core/public', async (orig) => {
  const real = await orig<typeof import('@/core/public')>();
  return { ...real, useViewer: () => ({ viewer: { member: { id: 'm1' } } }), isSignedIn: () => true };
});

const at = (path: string, api: ConnectorApi, go: (u: string) => void) => render(<MemoryRouter initialEntries={[path]}><Screen api={api} go={go} /></MemoryRouter>);

describe('indiemdb_connector screen', () => {
  it('passes IndieMDb’s state along and goes back with the code', async () => {
    const seen: (string | null)[] = [];
    const go = vi.fn();
    at('/indiemdb/sign-in?state=abcdefgh1234', { startSignIn: async (s) => { seen.push(s); return { ok: true, redirect: 'https://indiemdb.example.test/auth/community/callback?code=x' }; } }, go);
    expect(screen.getByRole('heading', { name: 'Sign in to IndieMDb' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Continue to IndieMDb' }));
    await waitFor(() => expect(go).toHaveBeenCalledWith('https://indiemdb.example.test/auth/community/callback?code=x'));
    expect(seen).toEqual(['abcdefgh1234']);
  });

  it('drops a state that isn’t well formed, and says so when sign-in isn’t set up', async () => {
    const seen: (string | null)[] = [];
    at('/indiemdb/sign-in?state=<bad>', { startSignIn: async (s) => { seen.push(s); return { ok: false, reason: 'not_set_up' }; } }, vi.fn());
    fireEvent.click(screen.getByRole('button', { name: 'Continue to IndieMDb' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('isn’t set up yet');
    expect(seen).toEqual([null]);
  });
});
