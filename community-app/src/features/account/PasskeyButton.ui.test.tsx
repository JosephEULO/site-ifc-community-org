import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';

// The data service says passkeys are on (and Apple is set up), and this browser can use a passkey.
const signInWithPasskey = vi.fn(async () => ({ ok: true as const, value: undefined }));
vi.mock('@/core/auth/signInMore', () => ({
  getSignInOptions: async () => ({ passkeys: true, apple: true }),
  passkeysSupported: () => true,
  signInWithPasskey: () => signInWithPasskey(),
}));

const { OAuthButtons, PasskeySignInButton } = await import('./AuthParts');

const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);

describe('design F sign-in buttons', () => {
  it('put Apple first, then Google, then Facebook, when Apple is set up', async () => {
    wrap(<OAuthButtons />);
    const apple = await screen.findByRole('button', { name: /Continue with Apple/ });
    const names = screen.getAllByRole('button').map((b) => b.textContent ?? '');
    expect(names.findIndex((n) => n.includes('Apple'))).toBeLessThan(names.findIndex((n) => n.includes('Google')));
    expect(names.findIndex((n) => n.includes('Google'))).toBeLessThan(names.findIndex((n) => n.includes('Facebook')));
    expect(apple.className).toContain('bg-white');
    expect(apple.querySelector('img')).toHaveAttribute('data-brand', 'apple');
  });

  it('keeps passkey sign-in working, and the "?" explains a passkey without starting a sign-in', async () => {
    const user = userEvent.setup();
    const onSignedIn = vi.fn();
    wrap(<PasskeySignInButton onSignedIn={onSignedIn} />);
    const go = await screen.findByRole('button', { name: 'Continue with a passkey' });
    const what = screen.getByRole('button', { name: 'What’s a passkey?' });
    await user.click(what);
    expect(what).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('tooltip')).toHaveTextContent('no password to remember');
    expect(signInWithPasskey).not.toHaveBeenCalled();
    // Escape hides the note again (WCAG 1.4.13).
    await user.keyboard('{Escape}');
    expect(screen.getByRole('tooltip', { hidden: true }).className).toContain('!invisible');
    await user.click(go);
    expect(signInWithPasskey).toHaveBeenCalledTimes(1);
    expect(onSignedIn).toHaveBeenCalledTimes(1);
  });

  it('let long labels wrap instead of running past the edge on a phone, and keep the passkey words clear of the "?" (Governor M1)', async () => {
    wrap(<PasskeySignInButton onSignedIn={() => undefined} />);
    const go = await screen.findByRole('button', { name: 'Continue with a passkey' });
    expect(go.className).toContain('min-h-12');
    expect(go.className).not.toContain('whitespace-nowrap');
    expect(go.className).not.toMatch(/(^| )h-12( |$)/);
    expect(go.className).toContain('px-12');
  });
});
