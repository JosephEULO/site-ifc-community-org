import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { DEMO_AUTH_MESSAGE } from '@/core/api/mockApi';
import { adminStore } from '@/core/api/adminStore';
import { enabledOAuthProviders, oauthComingSoon } from '@/core/auth/account';
import { useSession } from '@/core/auth/session';
import { clearSessionExpired, noteSessionExpired } from '@/core/api/sessionExpiry';
import { passwordRules } from './AuthParts';

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

describe('sign in', () => {
  it('says why, when the member was sent here because their session ended (audit M3)', async () => {
    useSession.setState({ accountId: 'visitor' });
    noteSessionExpired('session_expired');
    renderAt('/sign-in');
    expect(await screen.findByText(/For your security, you were signed out/)).toBeInTheDocument();
    clearSessionExpired();
  });

  it('shows no such note on a plain visit', async () => {
    useSession.setState({ accountId: 'visitor' });
    clearSessionExpired();
    renderAt('/sign-in');
    await screen.findByRole('button', { name: 'Sign in' });
    expect(screen.queryByText(/For your security, you were signed out/)).not.toBeInTheDocument();
  });

  it('checks the email and password before asking, then explains the preview’s demo accounts', async () => {
    useSession.setState({ accountId: 'visitor' });
    const user = userEvent.setup();
    renderAt('/sign-in');
    await user.click(await screen.findByRole('button', { name: 'Sign in' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Enter a valid email address.');
    expect(alert).toHaveTextContent('Enter your password.');
    await user.type(screen.getByLabelText('Email'), 'maya@example.com');
    await user.type(screen.getByLabelText('Password'), 'whatever123');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText(DEMO_AUTH_MESSAGE)).toBeInTheDocument();
    // The same demo accounts as the switcher, one tap each.
    await user.click(screen.getByRole('button', { name: /Lab member/ }));
    await waitFor(() => expect(useSession.getState().accountId).toBe('lab'));
  });

  it('shows and hides the password', async () => {
    useSession.setState({ accountId: 'visitor' });
    const user = userEvent.setup();
    renderAt('/sign-in');
    const field = await screen.findByLabelText('Password');
    expect(field).toHaveAttribute('type', 'password');
    await user.click(screen.getByRole('button', { name: 'Show password' }));
    expect(field).toHaveAttribute('type', 'text');
    expect(screen.getByRole('button', { name: 'Hide password' })).toBeInTheDocument();
  });

  it('says signed-in members are already signed in, and signs out', async () => {
    useSession.setState({ accountId: 'member' });
    const user = userEvent.setup();
    renderAt('/sign-in');
    expect(await screen.findByRole('heading', { level: 1, name: "You're signed in" })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(useSession.getState().accountId).toBe('visitor'));
  });
});

describe('Google and Facebook', () => {
  it('are off until their sign-in apps exist, and say so', async () => {
    expect(enabledOAuthProviders(undefined)).toEqual([]);
    expect(enabledOAuthProviders('google, Facebook, twitter')).toEqual(['google', 'facebook']);
    expect(oauthComingSoon('Google')).toBe('Signing in with Google is coming soon. Use your email for now.');
    useSession.setState({ accountId: 'visitor' });
    const user = userEvent.setup();
    renderAt('/join');
    const google = await screen.findByRole('button', { name: /Continue with Google/ });
    expect(google).toHaveTextContent('Coming soon');
    await user.click(google);
    // In the preview, the mock's answer: the demo accounts.
    expect(await screen.findByText(DEMO_AUTH_MESSAGE)).toBeInTheDocument();
  });
});

describe('official sign-in buttons (SIGNIN-BRAND-001)', () => {
  it('show Google then Facebook, each with its own mark and style, stacked full width', async () => {
    useSession.setState({ accountId: 'visitor' });
    renderAt('/sign-in');
    const google = await screen.findByRole('button', { name: /Continue with Google/ });
    const facebook = screen.getByRole('button', { name: /Continue with Facebook/ });
    expect(google).toHaveClass('signin-brand', 'signin-brand-google');
    expect(facebook).toHaveClass('signin-brand', 'signin-brand-facebook');
    expect(google.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(google.compareDocumentPosition(facebook) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(google.parentElement).toHaveClass('flex-col');
  });
});

describe('password reset', () => {
  it('asks for a valid email, then answers the same way whether or not it has an account', async () => {
    useSession.setState({ accountId: 'visitor' });
    const user = userEvent.setup();
    renderAt('/sign-in');
    await user.click(await screen.findByRole('link', { name: 'Forgot your password?' }));
    await screen.findByRole('heading', { level: 1, name: 'Forgot your password?' });
    await user.type(screen.getByLabelText('Email'), 'not-an-email');
    await user.click(screen.getByRole('button', { name: 'Send the link' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter a valid email address.');
    await user.clear(screen.getByLabelText('Email'));
    await user.type(screen.getByLabelText('Email'), 'nobody@example.com');
    await user.click(screen.getByRole('button', { name: 'Send the link' }));
    expect(await screen.findByText(/a link to set a new password is on its way/)).toBeInTheDocument();
    expect(screen.getByText(/no email is sent/)).toBeInTheDocument();
  });

  it('sets a new password only when it follows the rules and both copies match', async () => {
    useSession.setState({ accountId: 'visitor' });
    const user = userEvent.setup();
    renderAt('/reset-password');
    const [first, second] = await screen.findAllByLabelText(/password|Type it again/i, { selector: 'input' });
    await user.type(first!, 'abc');
    expect(screen.getByText('At least 10 characters').closest('li')).toHaveTextContent('not yet');
    await user.click(screen.getByRole('button', { name: 'Save new password' }));
    expect(await screen.findByText('Use at least 10 characters.')).toBeInTheDocument();
    await user.clear(first!);
    await user.type(first!, 'lights-camera-2026');
    await user.type(second!, 'lights-camera-2025');
    await user.click(screen.getByRole('button', { name: 'Save new password' }));
    expect(await screen.findByText('The two passwords don’t match.')).toBeInTheDocument();
    await user.clear(second!);
    await user.type(second!, 'lights-camera-2026');
    await user.click(screen.getByRole('button', { name: 'Save new password' }));
    expect(await screen.findByText(DEMO_AUTH_MESSAGE)).toBeInTheDocument();
  });

  it('ticks the rules off as they are met', () => {
    expect(passwordRules('abcdefghij').map((r) => r.met)).toEqual([true, false]);
    expect(passwordRules('abcdefghi1').map((r) => r.met)).toEqual([true, true]);
  });
});

describe('join', () => {
  it('says the newsletter comes by default, below the whole form, only while the Newsletter is on', async () => {
    useSession.setState({ accountId: 'visitor' });
    adminStore.setModule('newsletter', false);
    renderAt('/join');
    await screen.findByRole('button', { name: 'Create my account' });
    expect(screen.queryByText(/You'll get our newsletter/)).not.toBeInTheDocument();
    cleanup();
    adminStore.setModule('newsletter', true);
    renderAt('/join');
    await screen.findByRole('button', { name: 'Create my account' });
    const line = screen.getByText("You'll get our newsletter. You can turn it off anytime in Settings.");
    // After the form, so people joining with Google or Facebook see it too.
    expect(line.closest('form')).toBeNull();
    expect(screen.queryByRole('checkbox', { name: /newsletter/i })).not.toBeInTheDocument();
    adminStore.setModule('newsletter', false);
  });
});
