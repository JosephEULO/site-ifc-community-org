/** Settings > Sign-in methods (Dec 12): connect Google, Facebook or Apple to this account; disconnect, never the last. */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SignInMethods } from '@/core/auth/signInMore';

const getSignInMethods = vi.fn();
const startConnect = vi.fn();
const disconnectMethod = vi.fn();
vi.mock('@/core/auth/signInMore', async (orig) => ({
  ...(await orig<typeof import('@/core/auth/signInMore')>()),
  getSignInMethods: () => getSignInMethods(),
  startConnect: (...a: unknown[]) => startConnect(...a),
  disconnectMethod: (...a: unknown[]) => disconnectMethod(...a),
}));

import { SignInMethodsPanel } from './SignInMethodsPanel';

const methods = (over: Partial<Record<'google' | 'facebook' | 'apple', boolean>> = {}): SignInMethods => {
  const row = (connected: boolean) => ({ connected, available: true, email: connected ? 'owner@example.test' : null, connectedAt: connected ? '2026-12-12T18:00:00Z' : null, lastUsedAt: null });
  return { email: { address: 'owner@example.test', works: true }, passkeys: 0,
    providers: { google: row(Boolean(over.google)), facebook: row(Boolean(over.facebook)), apple: row(Boolean(over.apple)) } };
};

function show() {
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><SignInMethodsPanel /></MemoryRouter></QueryClientProvider>);
}

describe('SignInMethodsPanel', () => {
  beforeEach(() => { getSignInMethods.mockReset(); startConnect.mockReset(); disconnectMethod.mockReset(); window.history.replaceState(null, '', '/settings'); });

  it('lists every way in and asks the data service to connect Apple to this account', async () => {
    getSignInMethods.mockResolvedValue(methods({ google: true }));
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, origin: 'https://community.example.test', assign, hash: '', pathname: '/settings', search: '' });
    startConnect.mockResolvedValue({ ok: true, value: { url: 'https://api.example.test/auth/apple/start?link=t' } });
    show();
    expect(await screen.findByText('Emailed code')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Disconnect Google' })).toBeInTheDocument();
    expect(screen.getByText('0 passkeys')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Connect Apple' }));
    expect(startConnect).toHaveBeenCalledWith('apple', 'https://community.example.test/settings');
    expect(assign).toHaveBeenCalledWith('https://api.example.test/auth/apple/start?link=t');
    vi.unstubAllGlobals();
  });

  it('says when that account belongs to someone else, with a way to support', async () => {
    getSignInMethods.mockResolvedValue(methods());
    window.history.replaceState(null, '', '/settings#ifc_error=linked_elsewhere');
    show();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/already belongs to another Collective account/);
    expect(screen.getByRole('link', { name: 'contact support' })).toHaveAttribute('href', '/help');
    expect(window.location.hash).toBe('');
  });

  it('confirms a connect that came back, once', async () => {
    getSignInMethods.mockResolvedValue(methods({ apple: true }));
    window.history.replaceState(null, '', '/settings#ifc_linked=apple');
    show();
    expect(await screen.findByText('Apple is connected. You can now sign in with it.')).toBeInTheDocument();
    expect(window.location.hash).toBe('');
  });

  it('disconnects, and explains a refusal to remove the last way in', async () => {
    getSignInMethods.mockResolvedValue(methods({ google: true }));
    disconnectMethod.mockResolvedValueOnce({ ok: false, code: 'last_method', errors: ['x'] }).mockResolvedValueOnce({ ok: true, value: true });
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'Disconnect Google' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('You can’t disconnect your only way to sign in. Add another one first.');
    await userEvent.click(screen.getByRole('button', { name: 'Disconnect Google' }));
    await waitFor(() => expect(screen.getByText('Google is disconnected.')).toBeInTheDocument());
    expect(disconnectMethod).toHaveBeenCalledWith('google');
  });

  it('asks for a fresh sign-in when the session is old', async () => {
    getSignInMethods.mockResolvedValue(methods());
    startConnect.mockResolvedValue({ ok: false, code: 'sign_in_again', errors: ['x'] });
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'Connect Google' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/sign out and sign in again/);
  });

  it('hides Connect while Admin > Modules "Connect sign-in methods" is off, but keeps Disconnect', async () => {
    getSignInMethods.mockResolvedValue({ ...methods({ google: true }), linking: false });
    show();
    expect(await screen.findByRole('button', { name: 'Disconnect Google' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Connect Apple' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Connect Facebook' })).toBeNull();
  });
});
