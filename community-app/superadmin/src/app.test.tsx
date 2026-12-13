/** The Super Admin site: sign-in, the super_admin gate, and the Modules screen from the catalog. Synthetic data only. */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { DATA_URL } from './api';

type Reply = { status?: number; body: unknown };
let routes: Record<string, (init: RequestInit) => Reply>;
const calls: { path: string; method: string; body: unknown; auth: string | null }[] = [];

beforeEach(() => {
  localStorage.clear();
  calls.length = 0;
  window.history.replaceState(null, '', '/');
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    const path = url.replace(DATA_URL, '');
    const method = init.method ?? 'GET';
    calls.push({ path, method, body: init.body ? JSON.parse(String(init.body)) : null, auth: (init.headers as Record<string, string>)?.Authorization ?? null });
    const handler = routes[`${method} ${path}`];
    const r = handler ? handler(init) : { status: 404, body: { error: 'not_found' } };
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  }));
});
afterEach(() => vi.unstubAllGlobals());

const catalog = (signinLinkingOn = true) => ({
  levels: ['core', 'module', 'feature', 'connector', 'app', 'lab'], core: [],
  groups: [{ id: 'signin', label: 'Sign-in & safety' }],
  modules: [
    { id: 'signin_apple', label: 'Sign in with Apple', description: 'Apple button.', group: 'signin', defaultOn: false, optIn: true, on: false, set: true, level: 'connector', code: 'C-SIGNIN-APPLE', parent: 'core_signin', effective: false, needsSetup: true },
    { id: 'signin_linking', label: 'Connect sign-in methods', description: 'Connect providers.', group: 'signin', defaultOn: true, optIn: false, on: signinLinkingOn, set: !signinLinkingOn, level: 'feature', code: 'F-SIGNIN-LINKING', parent: 'core_signin', effective: signinLinkingOn, needsSetup: false },
  ],
});
const admin = { profile: { display_name: 'Test Admin', platform_role: 'super_admin' } };

describe('Super Admin site', () => {
  it('signs in with an emailed code, then shows the catalog and switches a module with the shared route', async () => {
    let linking = true;
    routes = {
      'POST /auth/email/start': () => ({ body: { result: 'sent' } }),
      'POST /auth/email/verify': () => ({ body: { result: 'ok', token: 'tok-1' } }),
      'GET /viewer': () => ({ body: admin }),
      'GET /admin/modules/catalog': () => ({ body: catalog(linking) }),
      'POST /admin/modules/signin_linking': (init) => { linking = JSON.parse(String(init.body)).on; return { body: true }; },
    };
    render(<App />);
    await userEvent.type(await screen.findByLabelText('Email'), 'admin@example.test');
    await userEvent.click(screen.getByRole('button', { name: 'Email me a code' }));
    await userEvent.type(await screen.findByLabelText('Code'), '123 456');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    const sw = await screen.findByRole('switch', { name: 'Connect sign-in methods' });
    expect(sw).toBeChecked();
    expect(screen.getByRole('switch', { name: 'Sign in with Apple' })).not.toBeChecked();
    expect(screen.getByText('Sign-in & safety')).toBeInTheDocument();
    expect(calls.find((c) => c.path === '/auth/email/verify')?.body).toEqual({ email: 'admin@example.test', code: '123456' });
    expect(calls.find((c) => c.path === '/admin/modules/catalog')?.auth).toBe('Bearer tok-1');

    await userEvent.click(sw);
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Connect sign-in methods' })).not.toBeChecked());
    expect(calls.find((c) => c.method === 'POST' && c.path === '/admin/modules/signin_linking')?.body).toEqual({ on: false });
  });

  it('a signed-in member who is not the Super Admin sees one line and nothing is loaded', async () => {
    localStorage.setItem('ifc.superadmin.session', 'tok-member');
    routes = { 'GET /viewer': () => ({ body: { profile: { display_name: 'A Member', platform_role: 'member' } } }) };
    render(<App />);
    expect(await screen.findByRole('alert')).toHaveTextContent('This site is for the Super Admin only.');
    expect(screen.queryByRole('switch')).toBeNull();
    expect(calls.some((c) => c.path.startsWith('/admin'))).toBe(false);
  });

  it('finishes a Google sign-in from the address and wipes the hand-off code', async () => {
    window.history.replaceState(null, '', '/#ifc_handoff=' + 'h'.repeat(43));
    routes = {
      'POST /auth/exchange': () => ({ body: { result: 'ok', token: 'tok-g' } }),
      'GET /viewer': () => ({ body: admin }),
      'GET /admin/modules/catalog': () => ({ body: catalog() }),
    };
    render(<App />);
    expect(await screen.findByRole('switch', { name: 'Sign in with Apple' })).toBeInTheDocument();
    expect(window.location.hash).toBe('');
    expect(localStorage.getItem('ifc.superadmin.session')).toBe('tok-g');
    expect(calls.find((c) => c.path === '/auth/exchange')?.body).toEqual({ code: 'h'.repeat(43) });
  });

  it('a Google sign-in for an address with no account is refused, and Google never makes one here', async () => {
    window.history.replaceState(null, '', '/#ifc_error=no_account');
    routes = {};
    render(<App />);
    expect(await screen.findByRole('alert')).toHaveTextContent('There’s no account for that address.');
    const href = screen.getByRole('link', { name: 'Continue with Google' }).getAttribute('href')!;
    expect(href.startsWith(`${DATA_URL}/auth/google/start?redirect_to=`)).toBe(true);
    expect(decodeURIComponent(href)).not.toContain('join=1');
  });

  it('a session the data service no longer accepts is dropped', async () => {
    localStorage.setItem('ifc.superadmin.session', 'tok-old');
    routes = { 'GET /viewer': () => ({ status: 401, body: { error: 'sign_in_needed' } }) };
    render(<App />);
    expect(await screen.findByLabelText('Email')).toBeInTheDocument();
    expect(localStorage.getItem('ifc.superadmin.session')).toBeNull();
  });
});
