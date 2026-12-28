/**
 * Facebook and Google sign-in errors (Joey, Nov 28, 2026): each code the data service sends back gets a plain
 * message, not the generic "Something went wrong", so members know what to do next.
 */
import { describe, expect, it } from 'vitest';
import { plainError } from './cloudflareClient';

const GENERIC = 'Something went wrong. Try again.';

describe('plainError: Facebook and Google sign-in codes', () => {
  for (const code of ['facebook_email_not_shared', 'facebook_email_declined', 'facebook_cancelled', 'facebook_failed']) {
    it(`${code} has its own message`, () => {
      const text = plainError(code);
      expect(text).not.toBe(GENERIC);
      expect(text).toMatch(/Facebook/);
    });
  }

  for (const code of ['google_cancelled', 'google_failed', 'google_unverified']) {
    it(`${code} has its own message`, () => {
      const text = plainError(code);
      expect(text).not.toBe(GENERIC);
      expect(text).toMatch(/Google/);
    });
  }

  it('email not shared does not send people to Settings, where Connect hits the same refusal', () => {
    expect(plainError('facebook_email_not_shared')).not.toMatch(/Settings/);
  });

  it('unknown codes still fall back to the generic message', () => {
    expect(plainError('not_a_real_code')).toBe(GENERIC);
  });
});
