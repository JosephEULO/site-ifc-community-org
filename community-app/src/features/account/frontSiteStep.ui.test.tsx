/**
 * Who leaves Sign in and Join for the main site, and that they leave at once (switches signin_to_front_site and
 * finish_signup_first; owner, Dec 25, 2026).
 */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ verifyEmailCode: vi.fn(), startEmailCode: vi.fn(), leave: vi.fn(), passkey: vi.fn(), finishFacebook: vi.fn(), pending: null as string | null, preview: vi.fn(), invite: null as string | null, remember: vi.fn(), accept: vi.fn() }));
vi.mock('@/core/api', async (orig) => ({ ...(await orig<typeof import('@/core/api')>()), BACKEND: 'cloudflare',
  verifyEmailCode: (...a: unknown[]) => h.verifyEmailCode(...a), startEmailCode: (...a: unknown[]) => h.startEmailCode(...a) }));
vi.mock('@/core/chapters', async (orig) => ({ ...(await orig<typeof import('@/core/chapters')>()), leaveForFrontSite: (what: string) => h.leave(what) }));
vi.mock('@/core/onboardingSignups', async (orig) => ({ ...(await orig<typeof import('@/core/onboardingSignups')>()),
  onboardingInvitePreview: (...a: unknown[]) => h.preview(...a), rememberedInvite: () => h.invite, rememberInvite: (t: string) => h.remember(t) }));
vi.mock('@/core/auth/signInMore', async (orig) => ({ ...(await orig<typeof import('@/core/auth/signInMore')>()),
  getSignInOptions: async () => ({ passkeys: true, apple: true }), passkeysSupported: () => true, signInWithPasskey: () => h.passkey() }));
vi.mock('@/core/auth/facebookEmail', async (orig) => ({ ...(await orig<typeof import('@/core/auth/facebookEmail')>()),
  takeFacebookPending: () => h.pending, facebookPendingInfo: async () => ({ firstName: 'Rosa' }), finishFacebookEmail: (...a: unknown[]) => h.finishFacebook(...a) }));

vi.mock('@/core/operations', async (orig) => ({ ...(await orig<typeof import('@/core/operations')>()), acceptMemberInvite: () => h.accept() }));

import { adminStore } from '@/core/api/adminStore';
import { useSession } from '@/core/auth/session';
import { AcceptInvitePage } from './AcceptInvitePage';
import { AuthCallbackPage } from './PasswordPages';
import { SignInPage } from './SignInPage';
import { JoinPage } from './JoinPage';

const MAIN = 'https://www.theindiefilmcollective.org/?signup=open#join';
function show(path: string, join = <p>JOIN PAGE</p>) {
  const router = createMemoryRouter([
    { path: '/sign-in', element: <SignInPage /> }, { path: '/auth/callback', element: <AuthCallbackPage /> }, { path: '/join', element: join }, { path: '/accept-invite', element: <AcceptInvitePage /> },
  ], { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
async function typeCode() {
  fireEvent.change(await screen.findByLabelText('Email'), { target: { value: 'New@B.test' } });
  fireEvent.click(screen.getByRole('button', { name: 'Email me a code' }));
  fireEvent.change(await screen.findByLabelText('Code'), { target: { value: '123456' } });
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
}
const offer = () => screen.findByRole('heading', { name: 'No membership found' });
const waits = () => screen.findByRole('heading', { name: 'Your sign-up is complete' });
const left = (what: 'open' | 'finish') => waitFor(() => expect(h.leave.mock.calls).toEqual([[what]]));

beforeEach(() => {
  useSession.setState({ accountId: 'visitor' });
  h.startEmailCode.mockResolvedValue({ ok: true, value: true });
  h.leave.mockReset();
  h.remember.mockReset();
  h.preview.mockReset();
  h.pending = null;
  h.invite = null;
  window.location.hash = '';
});
afterEach(() => { cleanup(); window.location.hash = ''; adminStore.replaceModules({}); });

describe('the emailed code', () => {
  it.each(['open', 'finish'] as const)('%s: straight to the main site, with nothing to read or press first', async (what) => {
    h.verifyEmailCode.mockResolvedValue({ ok: true, value: { isNew: false, noAccount: true, frontSite: what } });
    show('/sign-in');
    await typeCode();
    await left(what);
    expect(screen.queryByText('No membership found')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Opening our main site' })).toBeInTheDocument();
  });

  it('someone who opened an invite here and used another address gets the choice, and can go back', async () => {
    h.invite = 'a'.repeat(64);
    h.verifyEmailCode.mockResolvedValue({ ok: true, value: { isNew: false, noAccount: true, frontSite: 'open' } });
    show('/sign-in');
    await typeCode();
    await offer();
    expect(screen.getByRole('link', { name: 'Request an invite' })).toHaveAttribute('href', MAIN);
    fireEvent.click(screen.getByRole('button', { name: 'Sign in another way' }));
    expect(await screen.findByRole('button', { name: 'Email me a code' })).toBeInTheDocument();
    expect(h.leave).not.toHaveBeenCalled();
  });

  it('Apple’s Hide My Email and the like (ask): the offer, and never sent away', async () => {
    h.verifyEmailCode.mockResolvedValue({ ok: true, value: { isNew: false, noAccount: true, frontSite: 'ask' } });
    show('/sign-in');
    await typeCode();
    await offer();
    expect(screen.getByRole('link', { name: 'Request an invite' })).toHaveAttribute('href', MAIN);
    expect(h.leave).not.toHaveBeenCalled();
  });

  it('all done and waiting for the OK (wait): says so, and can go back', async () => {
    h.verifyEmailCode.mockResolvedValue({ ok: true, value: { isNew: false, noAccount: true, frontSite: 'wait' } });
    show('/sign-in');
    await typeCode();
    await waits();
    fireEvent.click(screen.getByRole('button', { name: 'Back to sign in' }));
    expect(await screen.findByRole('button', { name: 'Email me a code' })).toBeInTheDocument();
    expect(h.leave).not.toHaveBeenCalled();
  });

  it('an invited person who has finished, or the switches off, goes on to Join with the code, as before', async () => {
    h.verifyEmailCode.mockResolvedValue({ ok: true, value: { isNew: false, noAccount: true } });
    const router = show('/sign-in');
    await typeCode();
    expect(await screen.findByText('JOIN PAGE')).toBeInTheDocument();
    expect(router.state.location.search).toBe('?email=new%40b.test');
    expect(router.state.location.state).toEqual({ provenCode: '123456' });
    expect(h.leave).not.toHaveBeenCalled();
  });
});

describe('Google, Facebook and Apple coming back', () => {
  it.each([['no_account', 'front_site', 'open'], ['invite_only', 'front_site', 'open'], ['no_account', 'finish_signup', 'finish'], ['invite_only', 'finish_signup', 'finish']] as const)(
    '%s with %s: straight to the main site', async (error, reason, what) => {
      window.location.hash = `#ifc_error=${error}&ifc_reason=${reason}`;
      show('/auth/callback');
      await left(what);
      expect(screen.queryByText('No membership found')).toBeNull();
    });

  it('an invited person, or the switches off: Join, as before', async () => {
    window.location.hash = '#ifc_error=no_account';
    const router = show('/auth/callback');
    expect(await screen.findByText('JOIN PAGE')).toBeInTheDocument();
    expect(router.state.location.state).toEqual({ oauthNoAccount: true });
  });

  it('an invite opened here, then an account with another address: the choice, and never sent away', async () => {
    h.invite = 'a'.repeat(64);
    window.location.hash = '#ifc_error=invite_only&ifc_reason=front_site';
    const router = show('/auth/callback');
    await offer();
    expect(h.leave).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Sign in another way' }));
    expect(router.state.location.pathname).toBe('/sign-in');
  });

  it.each([['no_account'], ['invite_only']])('%s with front_site_ask: the offer; with awaiting_approval: says they wait', async (error) => {
    window.location.hash = `#ifc_error=${error}&ifc_reason=front_site_ask`;
    show('/auth/callback');
    await offer();
    cleanup();
    window.location.hash = `#ifc_error=${error}&ifc_reason=awaiting_approval`;
    const router = show('/auth/callback');
    await waits();
    fireEvent.click(screen.getByRole('button', { name: 'Back to sign in' }));
    expect(router.state.location.pathname).toBe('/sign-in');
    expect(h.leave).not.toHaveBeenCalled();
  });

  it('that same person with the invited address and more to finish still goes', async () => {
    h.invite = 'a'.repeat(64);
    window.location.hash = '#ifc_error=invite_only&ifc_reason=finish_signup';
    show('/auth/callback');
    await left('finish');
  });

  it('Facebook without an email: the same after the code', async () => {
    h.pending = 'S'.padEnd(44, 'x');
    h.finishFacebook.mockResolvedValue({ ok: true, value: { isNew: false, noAccount: true, frontSite: 'open' } });
    show('/auth/callback');
    fireEvent.change(await screen.findByLabelText('Email'), { target: { value: 'rosa@b.test' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Email me a code' }));
    fireEvent.change(await screen.findByLabelText('Code'), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await left('open');
  });
});

describe('an invite link', () => {
  it('the emailed link of someone added in Admin: straight to the main site when there is more to finish', async () => {
    h.accept.mockResolvedValue({ ok: false, errors: ['x'], frontSite: 'finish' });
    show('/accept-invite?code=abc');
    await left('finish');
    expect(screen.queryByText('x')).toBeNull();
  });

  it('the emailed link, all done and waiting for the OK: says so, not the error', async () => {
    h.accept.mockResolvedValue({ ok: false, errors: ['x'], frontSite: 'wait' });
    show('/accept-invite?code=abc');
    await waits();
    expect(screen.queryByText('x')).toBeNull();
    expect(h.leave).not.toHaveBeenCalled();
  });

  const invite = 'b'.repeat(64);
  beforeEach(() => adminStore.replaceModules({ onboarding: true }));

  it('with more to finish: remembers the invite, then straight to the main site', async () => {
    h.preview.mockResolvedValue({ email: 'a@b.test', firstName: 'Ana', lastName: 'Diaz', finishSignup: true });
    show(`/join?invite=${invite}`, <JoinPage />);
    await left('finish');
    expect(h.remember).toHaveBeenCalledWith(invite);
  });

  it('all done and waiting for the OK: remembers the invite and says so, with no form', async () => {
    h.preview.mockResolvedValue({ email: 'a@b.test', firstName: 'Ana', lastName: 'Diaz', awaitingApproval: true });
    show(`/join?invite=${invite}`, <JoinPage />);
    await waits();
    expect(h.remember).toHaveBeenCalledWith(invite);
    expect(screen.queryByLabelText('Email')).toBeNull();
    expect(h.leave).not.toHaveBeenCalled();
  });

  it('back from the main site through Sign in: the invite opened here fills in the name, but only for its own address', async () => {
    adminStore.replaceModules({ onboarding: true, finish_signup_first: true });
    h.invite = invite;
    h.preview.mockResolvedValue({ email: 'a@b.test', firstName: 'Ana', lastName: 'Diaz' });
    show('/join?email=a@b.test', <JoinPage />);
    expect(await screen.findByDisplayValue('Ana')).toBeInTheDocument();
    cleanup();
    show('/join?email=other@b.test', <JoinPage />);
    expect(await screen.findByDisplayValue('other@b.test')).toBeInTheDocument();
    await waitFor(() => expect(h.preview).toHaveBeenCalledTimes(2));
    expect(screen.queryByDisplayValue('Ana')).toBeNull();
    expect(h.leave).not.toHaveBeenCalled();
  });

  it('all done: Join, filled in, as before', async () => {
    h.preview.mockResolvedValue({ email: 'a@b.test', firstName: 'Ana', lastName: 'Diaz' });
    show(`/join?invite=${invite}`, <JoinPage />);
    expect(await screen.findByDisplayValue('a@b.test')).toBeInTheDocument();
    expect(h.leave).not.toHaveBeenCalled();
  });
});

describe('passkeys and the link under Sign in', () => {
  it('a passkey no account has: offers the main site, never leaves by itself', async () => {
    h.passkey.mockResolvedValue({ ok: false, errors: ['x'], frontSite: true });
    show('/sign-in');
    fireEvent.click(await screen.findByRole('button', { name: /passkey/i }));
    await offer();
    expect(h.leave).not.toHaveBeenCalled();
  });

  it('any other passkey refusal shows its message, as before', async () => {
    h.passkey.mockResolvedValue({ ok: false, errors: ['The passkey prompt was closed.'] });
    show('/sign-in');
    fireEvent.click(await screen.findByRole('button', { name: /passkey/i }));
    expect(await screen.findByText('The passkey prompt was closed.')).toBeInTheDocument();
  });

  it('“New here?” leads to the main site only while the switch is on', async () => {
    show('/sign-in');
    expect(await screen.findByRole('link', { name: 'Request an invite' })).toHaveAttribute('href', '/join');
    cleanup();
    adminStore.setModule('onboarding', true);
    adminStore.setModule('signin_to_front_site', true);
    show('/sign-in');
    expect(await screen.findByRole('link', { name: 'Request an invite' })).toHaveAttribute('href', MAIN);
  });
});
