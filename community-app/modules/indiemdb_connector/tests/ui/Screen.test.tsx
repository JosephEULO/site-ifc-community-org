/** Sign in to IndieMDb: one tap goes back to IndieMDb with a one-time code; plain words when the link or set-up isn't there. */
import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import Screen from '../../ui/Screen';
import type { ConnectorApi } from '../../client/api';

const site = vi.hoisted(() => ({ on: true }));
vi.mock('@/core/public', async (orig) => {
  const real = await orig<typeof import('@/core/public')>();
  return { ...real, useViewer: () => ({ viewer: { member: { id: 'm1' } } }), isSignedIn: () => true, isSwitchOn: (id: string) => (id === 'app_indiemdb' ? site.on : real.isSwitchOn(id)) };
});

const STATE = 'abcdefgh12345678';
const CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';
const at = (path: string, api: ConnectorApi, go: (u: string) => void) => render(<MemoryRouter initialEntries={[path]}><Screen api={api} go={go} /></MemoryRouter>);

describe('indiemdb_connector screen', () => {
  it('passes IndieMDb’s state and challenge along and goes back with the code', async () => {
    const seen: unknown[] = [];
    const go = vi.fn();
    at(`/indiemdb/sign-in?state=${STATE}&code_challenge=${CHALLENGE}`, { startSignIn: async (l) => { seen.push(l); return { ok: true, redirect: 'https://indiemdb.example.test/auth/community/callback?code=x' }; } }, go);
    expect(screen.getByRole('heading', { name: 'Sign in to IndieMDb' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Continue to IndieMDb' }));
    await waitFor(() => expect(go).toHaveBeenCalledWith('https://indiemdb.example.test/auth/community/callback?code=x'));
    expect(seen).toEqual([{ state: STATE, code_challenge: CHALLENGE }]);
  });

  it('asks to start again when the link has no state or challenge', () => {
    const start = vi.fn();
    at('/indiemdb/sign-in?state=short', { startSignIn: start }, vi.fn());
    expect(screen.getByRole('alert')).toHaveTextContent('isn’t complete');
    expect(screen.queryByRole('button', { name: 'Continue to IndieMDb' })).toBeNull();
  });

  it('says so when sign-in isn’t set up', async () => {
    at(`/indiemdb/sign-in?state=${STATE}&code_challenge=${CHALLENGE}`, { startSignIn: async () => ({ ok: false, reason: 'not_set_up' }) }, vi.fn());
    fireEvent.click(screen.getByRole('button', { name: 'Continue to IndieMDb' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('isn’t set up yet');
  });

  it('with the IndieMDb site switch off, says so and offers no sign-in', () => {
    site.on = false;
    const start = vi.fn();
    at('/indiemdb/sign-in?state=abcdefgh12345678&code_challenge=E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM', { startSignIn: start }, vi.fn());
    expect(screen.getByText('IndieMDb is switched off')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Continue to IndieMDb' })).toBeNull();
    site.on = true;
  });
});
