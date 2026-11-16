import { describe, expect, it } from 'vitest';
import { confirmLink, evenOutDelay, looksLikeEmail, SIGNUP_DONE, signupAnswer } from './newsletterSignup';

describe('newsletter sign-up answers', () => {
  it('answers the same whether or not the address is already on the list', () => {
    expect(signupAnswer('ok')).toEqual(signupAnswer('send'));
    expect(signupAnswer('ok')).toEqual({ status: 200, body: { ok: true, message: SIGNUP_DONE } });
  });
  it('says plainly when it is closed, the address is wrong, or it is busy', () => {
    expect(signupAnswer('off').status).toBe(404);
    expect(signupAnswer('invalid')).toEqual({ status: 400, body: { error: 'Enter a valid email address.' } });
    expect(signupAnswer('slow_down').status).toBe(429);
    expect(signupAnswer('busy').status).toBe(503);
    expect(signupAnswer(undefined).status).toBe(500);
  });
  it('takes a quick look at the address and builds the confirm link on the site', () => {
    expect(looksLikeEmail(' sam@example.org ')).toBe(true);
    expect(looksLikeEmail('sam@example')).toBe(false);
    expect(looksLikeEmail(42)).toBe(false);
    expect(confirmLink('https://ifc-staging.pages.dev/, https://other.test', 'ab12')).toBe('https://ifc-staging.pages.dev/newsletter/confirm?token=ab12');
    expect(evenOutDelay(0)).toBe(250);
    expect(evenOutDelay(0.999)).toBeLessThan(650);
  });
});
