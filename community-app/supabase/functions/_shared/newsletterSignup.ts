/**
 * The visitors' newsletter sign-up (Services builder, Joey 2026-11-16; file 56). What the newsletter-signup function
 * answers for each result of public.newsletter_signup_request. "ok" (nothing to send: already on the list, or too many
 * tries for that address today) and "send" give the page the same answer, so nobody can check who is on the list.
 * Plain TypeScript with no imports, checked by newsletterSignup.test.ts.
 */

export type SignupResult = 'off' | 'invalid' | 'slow_down' | 'busy' | 'ok' | 'send';
export const SIGNUP_DONE = 'Check your inbox for a link to confirm. If it doesn’t come in a few minutes, look in your spam folder.';
export const SIGNUP_INVALID = 'Enter a valid email address.';
export const SIGNUP_CLOSED = 'Newsletter sign-up isn’t open right now.';

export function signupAnswer(result: SignupResult | string | undefined): { status: number; body: { ok?: true; message?: string; error?: string } } {
  switch (result) {
    case 'ok':
    case 'send': return { status: 200, body: { ok: true, message: SIGNUP_DONE } };
    case 'invalid': return { status: 400, body: { error: SIGNUP_INVALID } };
    case 'off': return { status: 404, body: { error: SIGNUP_CLOSED } };
    case 'slow_down': return { status: 429, body: { error: 'Too many sign-ups from here. Try again in an hour.' } };
    case 'busy': return { status: 503, body: { error: 'Sign-ups are full for today. Try again tomorrow.' } };
    default: return { status: 500, body: { error: 'That didn’t work. Try again.' } };
  }
}

/** A quick first look; the database checks the address properly. */
export const looksLikeEmail = (v: unknown): v is string => typeof v === 'string' && v.trim().length >= 6 && v.trim().length <= 254 && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(v.trim());

/** The confirm page's address, on the site. */
export function confirmLink(appOrigin: string | undefined, token: string): string {
  const site = (appOrigin ?? 'https://community.theindiefilmcollective.org').split(',')[0]!.trim().replace(/\/+$/, '');
  return `${site}/newsletter/confirm?token=${encodeURIComponent(token)}`;
}

/** When there was nothing to send, wait about as long as a send takes, so the time to answer gives nothing away. */
export const evenOutDelay = (random = Math.random()) => 250 + Math.floor(random * 400);
