/**
 * Facebook email fallback (Joey, Nov 27, 2026; switch facebook_email_fallback, off by default; Cloudflare only).
 * When Facebook keeps a person's email back, the data service sends them here with #ifc_fb_email=<code>: they type
 * their email, get the usual 6-digit code, and the right code links their Facebook login. Nothing is made before that.
 */
import type { FrontSiteSignup } from '@/core/chapters/site';
import { call, setSessionToken, frontSiteReason } from '@/core/api/cloudflareClient';
import type { WriteResult } from '@/core/profile/schema';

const STARTED_KEY = 'ifc.facebookSignInStarted';

/** Called as this tab leaves for Facebook, so the "one more step" screen opens only in the tab that started it. */
export function markFacebookSignInStarted() {
  try { window.sessionStorage.setItem(STARTED_KEY, String(Date.now())); } catch { /* storage off: the screen just won't open */ }
}

/**
 * The waiting Facebook sign-in's code in the address, taken out of the address bar as it is read. 'refused' when this
 * tab never went to Facebook in the last 20 minutes (a pasted or sent link). The data service also refuses any
 * browser that didn't sign in with that Facebook login (its own cookie): this is the first, cheaper layer.
 */
export function takeFacebookPending(): string | 'refused' | null {
  if (typeof window === 'undefined') return null;
  const code = new URLSearchParams(window.location.hash.slice(1)).get('ifc_fb_email');
  if (!code) return null;
  window.history.replaceState(null, '', window.location.pathname + window.location.search);
  let started = 0;
  try { started = Number(window.sessionStorage.getItem(STARTED_KEY) ?? 0); window.sessionStorage.removeItem(STARTED_KEY); } catch { /* no storage */ }
  if (!/^[A-Za-z0-9_-]{40,64}$/.test(code) || !(Date.now() - started < 20 * 60e3)) return 'refused';
  return code;
}

/** Still waiting (it lives 15 minutes)? With the first name Facebook gave, for the greeting. */
export async function facebookPendingInfo(pending: string): Promise<{ firstName: string | null } | null> {
  const r = await call<{ result: string; firstName: string | null }>('/auth/facebook/email/pending', { body: { pending }, credentials: 'include' });
  return r.ok ? { firstName: r.value.firstName } : null;
}

/**
 * The emailed code: a right one links Facebook to that email's account and signs in. A new account only when Facebook was
 * started on Join; started on Sign in, an email with no account answers noAccount and nothing is made.
 */
export async function finishFacebookEmail(pending: string, email: string, code: string): Promise<WriteResult<{ isNew: boolean; noAccount?: true; frontSite?: FrontSiteSignup }>> {
  const digits = code.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(digits)) return { ok: false, errors: ['Enter the 6-digit code from the email.'] };
  const r = await call<{ token: string; isNew: boolean }>('/auth/facebook/email/finish', { body: { pending, email: email.trim().toLowerCase(), code: digits }, credentials: 'include' });
  const frontSite = r.ok ? null : frontSiteReason(r.error.reason);
  if (frontSite) return { ok: true, value: { isNew: false, noAccount: true, frontSite } };
  if (!r.ok && r.error.error === 'no_account') return { ok: true, value: { isNew: false, noAccount: true } };
  if (!r.ok) return { ok: false, errors: r.error.error === 'expired' ? ['That code has expired, or this Facebook sign-in waited too long. Ask for a new code, or start again with Facebook.'] : r.error.errors };
  setSessionToken(r.value.token);
  return { ok: true, value: { isNew: r.value.isNew } };
}
