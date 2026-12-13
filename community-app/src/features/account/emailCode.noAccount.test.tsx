/** Joey, Nov 27: Sign in must not make accounts. The code step hands an address with no account back, with its code. */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

const verifyEmailCode = vi.fn();
vi.mock('@/core/api', async (orig) => ({ ...(await orig<typeof import('@/core/api')>()), verifyEmailCode: (...a: unknown[]) => verifyEmailCode(...a) }));

import { EmailCodeStep } from './EmailCode';

describe('EmailCodeStep and an address with no account', () => {
  it('signs nobody in and hands the code to onNoAccount', async () => {
    verifyEmailCode.mockResolvedValue({ ok: true, value: { isNew: false, noAccount: true } });
    const onSignedIn = vi.fn(), onNoAccount = vi.fn();
    render(<EmailCodeStep email="new@b.test" onSignedIn={onSignedIn} onNoAccount={onNoAccount} onChangeEmail={() => {}} />);
    await userEvent.type(screen.getByLabelText(/code/i), '123 456');
    await userEvent.click(screen.getByRole('button', { name: /verify|sign in|continue/i }));
    expect(verifyEmailCode).toHaveBeenCalledWith('new@b.test', '123 456', undefined, undefined);
    expect(onNoAccount).toHaveBeenCalledWith('123456');
    expect(onSignedIn).not.toHaveBeenCalled();
  });

  it('Join asks with join: true and signs in', async () => {
    verifyEmailCode.mockReset().mockResolvedValue({ ok: true, value: { isNew: true } });
    const onSignedIn = vi.fn();
    render(<EmailCodeStep email="new@b.test" name="Nia Brooks" join onSignedIn={onSignedIn} onChangeEmail={() => {}} />);
    await userEvent.type(screen.getByLabelText(/code/i), '123456');
    await userEvent.click(screen.getByRole('button', { name: /verify|sign in|continue/i }));
    expect(verifyEmailCode).toHaveBeenCalledWith('new@b.test', '123456', 'Nia Brooks', true);
    expect(onSignedIn).toHaveBeenCalledWith(true);
  });
});
