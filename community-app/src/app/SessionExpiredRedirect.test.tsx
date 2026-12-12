/**
 * Audit M3: a session that has reached its maximum age is refused with 401 session_expired. The app drops the token,
 * sends the member to Sign in once, and Sign in says why. Other 401s just drop the token, as before.
 */
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { call, plainError, sessionToken, setSessionToken } from '@/core/api/cloudflareClient';
import { clearSessionExpired, noteSessionExpired, useSessionExpiry } from '@/core/api/sessionExpiry';
import { SessionExpiredRedirect } from './SessionExpiredRedirect';

const EXPIRED = { error: 'session_expired', errors: ['For your security, you were signed out. Sign in again to pick up where you left off.'] };
const TOKEN = 'tok'.padEnd(40, 'x');

beforeEach(() => {
  vi.stubEnv('VITE_DATA_URL', 'https://api.test');
  clearSessionExpired();
  setSessionToken(null);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

function Where() { return <p data-testid="where">{useLocation().pathname}</p>; }
const renderAt = (path: string) => render(
  <MemoryRouter initialEntries={[path]}>
    <SessionExpiredRedirect />
    <Routes><Route path="*" element={<Where />} /></Routes>
  </MemoryRouter>,
);

describe('session expired (audit M3)', () => {
  it('a 401 session_expired drops the token and asks for the sign-in redirect and note', async () => {
    setSessionToken(TOKEN);
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(EXPIRED), { status: 401 })));
    const r = await call('/me');
    expect(r.ok).toBe(false);
    if (!r.ok) { expect(r.error.error).toBe('session_expired'); expect(r.error.errors[0]).toMatch(/Sign in again/); }
    expect(sessionToken()).toBeNull();
    expect(useSessionExpiry.getState()).toMatchObject({ notice: true, redirectPending: true });
  });

  it('a plain 401 (sign_in_needed) drops the token but sends nobody anywhere', async () => {
    setSessionToken(TOKEN);
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'sign_in_needed' }), { status: 401 })));
    await call('/me');
    expect(sessionToken()).toBeNull();
    expect(useSessionExpiry.getState()).toMatchObject({ notice: false, redirectPending: false });
  });

  it('without a token, session_expired is not noted (nothing was signed in)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(EXPIRED), { status: 401 })));
    await call('/me');
    expect(useSessionExpiry.getState().notice).toBe(false);
  });

  it('sends the member to /sign-in once, then lets them browse', async () => {
    renderAt('/spaces');
    expect(screen.getByTestId('where').textContent).toBe('/spaces');
    act(() => { noteSessionExpired('session_expired'); });
    expect(screen.getByTestId('where').textContent).toBe('/sign-in');
    expect(useSessionExpiry.getState()).toMatchObject({ notice: true, redirectPending: false });
  });

  it('noteSessionExpired ignores other codes; clearSessionExpired removes the note', () => {
    expect(noteSessionExpired('forbidden')).toBe(false);
    expect(useSessionExpiry.getState().notice).toBe(false);
    expect(noteSessionExpired('session_expired')).toBe(true);
    clearSessionExpired();
    expect(useSessionExpiry.getState()).toMatchObject({ notice: false, redirectPending: false });
  });

  it('has a plain message for the code', () => {
    expect(plainError('session_expired')).toMatch(/signed out/);
  });
});
