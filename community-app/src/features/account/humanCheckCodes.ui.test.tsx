/**
 * SIGNIN-002: with the "I'm human" check on, every screen that asks for an emailed code shows the check and sends its
 * answer: Sign in, Join, "Send a new code" and the Facebook email form. With it off, no check shows. The real app code
 * runs against a stand-in data service that refuses a code without a token, as the real one does, and a stand-in for
 * Cloudflare's script that gives a new token at each reset.
 */
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const WAIT = { timeout: 15_000 };
let checkOn = true;
let used: string[] = [];
let starts: { email: string; token?: string }[] = [];
let rendered: string[] = [];
let n = 0;
/** Set to hold the data service's next answer until it resolves. */
let hold: Promise<void> | null = null;

function standInTurnstile() {
  const widgets = new Map<string, Record<string, unknown>>();
  const give = (id: string) => {
    const w = widgets.get(id)!;
    setTimeout(() => { if (widgets.has(id)) (w.callback as (t: string) => void)(`${String(w.action)}-token-${++n}`); }, 0);
  };
  return {
    render(_el: HTMLElement, options: Record<string, unknown>) {
      const id = `w${++n}`;
      widgets.set(id, options);
      rendered.push(String(options.action));
      give(id);
      return id;
    },
    reset: give,
    remove(id: string) { widgets.delete(id); },
  };
}

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('VITE_BACKEND', 'cloudflare');
  vi.stubEnv('VITE_DATA_URL', 'https://api.test');
  checkOn = true; hold = null; used = []; starts = []; rendered = [];
  window.turnstile = standInTurnstile();
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    const path = String(url).replace('https://api.test', '');
    let status = 404; let body: unknown = { error: 'not_found' };
    if (path === '/services/config') { status = 200; body = { turnstile: { on: checkOn, siteKey: checkOn ? '0x4AAAAAAAAAAAAAAAAAAAAA' : null } }; }
    if (path === '/auth/facebook/email/pending') { status = 200; body = { result: 'ok', firstName: 'Nia' }; }
    if (path === '/auth/email/start') {
      const b = JSON.parse(String(init.body)) as { email: string; token?: string };
      starts.push(b);
      if (hold) await hold;
      const passed = !checkOn || (Boolean(b.token) && !used.includes(b.token!) && /^(signin|signup)-/.test(b.token!));
      if (b.token) used.push(b.token);
      status = passed ? 200 : 400;
      body = passed ? { result: 'sent' } : { result: 'human_check', error: 'Finish the quick “I’m human” check first.' };
    }
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  }));
});
afterEach(() => {
  cleanup();
  delete window.turnstile;
  window.sessionStorage.clear();
  window.history.replaceState(null, '', '/');
  vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetModules();
});

/** One screen, from a fresh copy of the app that talks to the stand-in data service. */
async function open(screenName: 'signin' | 'join' | 'facebook') {
  const { createMemoryRouter, RouterProvider } = await import('react-router');
  const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
  const { SignInPage } = await import('./SignInPage');
  const { JoinPage } = await import('./JoinPage');
  const { AuthCallbackPage } = await import('./PasswordPages');
  const el = { signin: <SignInPage />, join: <JoinPage />, facebook: <AuthCallbackPage /> }[screenName];
  const router = createMemoryRouter([{ path: '*', element: el }], { initialEntries: ['/'] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
}
/** The check has shown for this action and given its token. */
const checked = async (action: string, times = 1) => {
  await waitFor(() => expect(rendered.filter((a) => a === action)).toHaveLength(times), WAIT);
  await new Promise((r) => setTimeout(r, 20));
};
const codeField = () => screen.findByLabelText(/6-digit code|code/i, { selector: 'input' }, WAIT);

describe('emailed codes with the check on', () => {
  it('Sign in: the code step shows, and a new code goes with a new token', async () => {
    const user = userEvent.setup();
    await open('signin');
    await user.type(await screen.findByLabelText('Email', undefined, WAIT), 'maya@example.test');
    await checked('signin');
    await user.click(screen.getByRole('button', { name: /email me a code/i }));
    await codeField();
    await checked('signin', 2);
    let answer = () => {};
    hold = new Promise((r) => { answer = r; });
    await user.click(screen.getByRole('button', { name: /new code/i }));
    await user.click(screen.getByRole('button', { name: /new code/i })); // a second press while the first is sending does nothing
    answer();
    await waitFor(() => expect(starts).toHaveLength(2), WAIT);
    expect(await screen.findByRole('status', undefined, WAIT)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(starts.every((s) => s.token?.startsWith('signin-'))).toBe(true);
    expect(new Set(starts.map((s) => s.token)).size).toBe(2);
  }, 60_000);

  it('Join: the join screen’s token goes with the address, and again for a new code', async () => {
    const user = userEvent.setup();
    await open('join');
    await user.type(await screen.findByLabelText('First name', undefined, WAIT), 'Nia');
    await user.type(screen.getByLabelText('Last name'), 'Brooks');
    await user.type(screen.getByLabelText(/^Email/), 'nia@example.test');
    for (const box of screen.queryAllByRole('checkbox')) await user.click(box);
    await checked('signup');
    await user.click(screen.getByRole('button', { name: /create|join/i }));
    await codeField();
    await checked('signup', 2);
    await user.click(screen.getByRole('button', { name: /new code/i }));
    await waitFor(() => expect(starts).toHaveLength(2), WAIT);
    expect(starts.every((s) => s.email === 'nia@example.test' && s.token?.startsWith('signup-'))).toBe(true);
  }, 60_000);

  it('the Facebook email form: the check shows and its token goes with the address', async () => {
    const user = userEvent.setup();
    window.sessionStorage.setItem('ifc.facebookSignInStarted', String(Date.now()));
    window.history.replaceState(null, '', `/auth/callback#ifc_fb_email=${'f'.repeat(43)}`);
    await open('facebook');
    await user.type(await screen.findByLabelText('Email', undefined, WAIT), 'nia@example.test');
    await checked('signin');
    await user.click(screen.getByRole('button', { name: /email me a code/i }));
    await codeField();
    expect(starts).toEqual([{ email: 'nia@example.test', token: expect.stringMatching(/^signin-/) }]);
  }, 60_000);

  it('pressed before the check has finished: says to finish it, and nothing is sent', async () => {
    const user = userEvent.setup();
    window.turnstile = { render: (_e, o) => { rendered.push(String(o.action)); return 'slow'; }, reset: () => {}, remove: () => {} };
    await open('signin');
    await user.type(await screen.findByLabelText('Email', undefined, WAIT), 'maya@example.test');
    await checked('signin');
    await user.click(screen.getByRole('button', { name: /email me a code/i }));
    expect(await screen.findByRole('alert', undefined, WAIT)).toHaveTextContent('Finish the quick “I’m human” check first.');
    expect(starts).toEqual([]);
  }, 60_000);
});

it('with the check off no check shows, and the address goes alone', async () => {
  checkOn = false;
  const user = userEvent.setup();
  await open('signin');
  await user.type(await screen.findByLabelText('Email', undefined, WAIT), 'maya@example.test');
  await user.click(screen.getByRole('button', { name: /email me a code/i }));
  await codeField();
  expect(rendered).toEqual([]);
  expect(starts).toEqual([{ email: 'maya@example.test' }]);
}, 60_000);
