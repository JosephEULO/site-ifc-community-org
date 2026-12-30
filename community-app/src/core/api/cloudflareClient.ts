/**
 * The app's connection to the Cloudflare data service (VITE_BACKEND=cloudflare, address in VITE_DATA_URL).
 * Sign-in leaves a session token in this browser; every call sends it, and the data service decides what the
 * person may read and change. Google and Facebook come back with a one-time code in the address
 * (#ifc_handoff=...), swapped here for a session and then wiped from the address bar.
 */
import { viewAsLevelForCall } from '../viewAs';
import { withLevelNames } from '../membership/levelWords';
import { noteMaintenanceRefusal } from './maintenance';
import { noteSessionExpired } from './sessionExpiry';

const TOKEN_KEY = 'ifc.dataSession';

/** reason: a fixed code some routes add beside the words (the Engagement Tracker's check-in refusals). */
export interface DataError { status: number; error: string; errors: string[]; reason?: string; /** The form field a refusal is about, when the service names one. */ field?: string; code?: string }

type Listener = () => void;
const listeners = new Set<Listener>();
let handoff: Promise<void> | null = null;

export const dataUrl = () => String(import.meta.env.VITE_DATA_URL ?? '').replace(/\/+$/, '');

function storage(): Storage | null {
  try { return typeof window === 'undefined' ? null : window.localStorage; } catch { return null; }
}

export function sessionToken(): string | null {
  return storage()?.getItem(TOKEN_KEY) ?? null;
}

export function setSessionToken(token: string | null) {
  const s = storage();
  if (token) s?.setItem(TOKEN_KEY, token); else s?.removeItem(TOKEN_KEY);
  for (const l of listeners) l();
}

/** Someone signed in or out, in this tab or another. */
export function onSessionChange(listener: Listener): () => void {
  listeners.add(listener);
  const fromOtherTab = (e: StorageEvent) => { if (e.key === TOKEN_KEY) listener(); };
  if (typeof window !== 'undefined') window.addEventListener('storage', fromOtherTab);
  return () => { listeners.delete(listener); if (typeof window !== 'undefined') window.removeEventListener('storage', fromOtherTab); };
}

/** The sign-in error Google or Facebook came back with, if any (#ifc_error=...). */
export function handoffError(): string | null {
  if (typeof window === 'undefined') return null;
  return new URLSearchParams(window.location.hash.slice(1)).get('ifc_error');
}

/** Swaps a Google or Facebook hand-off code in the address for a session, once. */
export function completeHandoff(): Promise<void> {
  const code = typeof window === 'undefined' ? null : new URLSearchParams(window.location.hash.slice(1)).get('ifc_handoff');
  if (!code) return handoff ?? Promise.resolve();
  handoff = (async () => {
    // The code works once and only for two minutes; it leaves the address bar either way.
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    const res = await fetch(`${dataUrl()}/auth/exchange`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) });
    const body = await res.json().catch(() => ({}));
    if (res.ok && typeof body.token === 'string') setSessionToken(body.token);
  })();
  return handoff;
}

/**
 * While a Super Admin views the site as a member level (core/viewAs), every call says so: the data service then answers as
 * a plain member of that tier and refuses every change ("You're viewing the site as a member. Exit View as to make
 * changes."), which reaches the screen like any other refusal (errors[]). It ignores the header for anyone else.
 */
export function viewAsHeaders(path = ''): Record<string, string> {
  const tier = viewAsLevelForCall(path);
  return tier ? { 'X-View-As': tier } : {};
}

/** One call to the data service. Refusals come back as { ok: false } with the service's own words. */
/** credentials 'include' sends the data service's own cookies (only the Facebook email fallback needs them). */
export async function call<T>(path: string, init: { method?: string; body?: unknown; credentials?: RequestCredentials } = {}): Promise<{ ok: true; value: T } | { ok: false; error: DataError }> {
  await completeHandoff();
  const viewing = viewAsHeaders(path);
  const headers: Record<string, string> = { ...viewing };
  const token = sessionToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (init.body !== undefined) headers['Content-Type'] = 'application/json';
  let res: Response;
  try {
    res = await fetch(`${dataUrl()}${path}`, { method: init.method ?? (init.body === undefined ? 'GET' : 'POST'), headers, body: init.body === undefined ? undefined : JSON.stringify(init.body), ...(init.credentials ? { credentials: init.credentials } : {}) });
  } catch {
    return { ok: false, error: { status: 0, error: 'offline', errors: ['The Collective couldn’t be reached. Check your connection and try again.'] } };
  }
  const body = await res.json().catch(() => null);
  if (res.ok) return { ok: true, value: body as T };
  // A session that has ended is dropped, so the app shows the visitor view instead of failing over and over.
  // Not while viewing the site as a Visitor: those answers ask to sign in on purpose, and the session is fine.
  if (res.status === 401 && token && viewing['X-View-As'] !== 'visitor') setSessionToken(null);
  // A refused "I'm human" check is the one answer with its code in result and its own words, ready to show, in error.
  const human = body?.result === 'human_check';
  const error = human ? 'human_check' : String(body?.error ?? body?.result ?? 'server_error');
  // Audit M3: the session reached its maximum age (or sat idle too long). The member is sent to sign in again.
  if (res.status === 401 && token) noteSessionExpired(error);
  // The maintenance write-pause: the bar at the top says the Collective is read-only for now.
  noteMaintenanceRefusal(error);
  const errors = Array.isArray(body?.errors) ? body.errors.map((e: unknown) => withLevelNames(String(e))) : [human && typeof body?.error === 'string' ? body.error : plainError(error)];
  return { ok: false, error: { status: res.status, error, errors, ...(typeof body?.reason === 'string' ? { reason: body.reason } : {}),
    ...(typeof body?.field === 'string' ? { field: body.field } : {}), ...(typeof body?.code === 'string' ? { code: body.code } : {}) } };
}

/** Throws on a refusal, for reads that the screens expect to throw. */
export async function read<T>(path: string, body?: unknown): Promise<T> {
  const r = await call<T>(path, body === undefined ? {} : { body });
  if (!r.ok) throw new Error(r.error.errors[0]);
  return r.value;
}

const PLAIN: Record<string, string> = {
  sign_in_needed: 'Sign in first.',
  session_expired: 'For your security, you were signed out. Sign in again to pick up where you left off.',
  forbidden: "You can't do that here.",
  not_found: 'Not found.',
  join_closed: 'Joining is closed right now. Members can still sign in.',
  invite_only: 'Joining is by invite. Request an invite at theindiefilmcollective.org, and we’ll email you a link to join.',
  no_account: 'There’s no account for that yet. Join first.',
  account_paused: 'This account is paused. Contact support if you think that’s a mistake.',
  account_suspended: 'This account is suspended. You can’t sign in while it is. Write to support to ask why or to appeal.',
  slow_down: 'Too many tries. Wait a few minutes and try again.',
  busy: 'Sign-in codes are busy right now. Try again in a little while.',
  not_on_cloudflare_yet: 'This part of the Collective hasn’t moved yet.',
  google_not_set_up: 'Google sign-in isn’t set up yet.',
  google_cancelled: 'Google sign-in was cancelled. Try again, or use an emailed code.',
  google_failed: 'Google didn’t finish the sign-in. Try again, or use an emailed code.',
  google_unverified: 'Google didn’t confirm an email address for this account, so we couldn’t sign you in.',
  facebook_not_set_up: 'Facebook sign-in isn’t set up yet.',
  facebook_email_not_shared: 'Facebook didn’t share your email with us, so Facebook sign-in can’t finish. Sign in with an emailed code instead.',
  facebook_email_declined: 'Facebook sign-in needs your email. Try again and allow email, or use an emailed code.',
  facebook_cancelled: 'Facebook sign-in was cancelled. Try again, or use an emailed code.',
  facebook_failed: 'Facebook didn’t finish the sign-in. Try again, or use an emailed code.',
  apple_not_set_up: 'Sign in with Apple isn’t set up yet.',
  apple_cancelled: 'Sign in with Apple was cancelled. Try again, or use an emailed code.',
  apple_failed: 'Apple didn’t finish the sign-in. Try again, or use an emailed code.',
  apple_unverified: 'Apple didn’t confirm an email address for this account, so we couldn’t sign you in.',
  email_in_use: 'That hidden Apple email is already on another account. Sign in with an emailed code, then connect Apple in Settings.',
  sign_in_not_set_up: 'Sign-in isn’t set up yet.',
  email_not_set_up: 'Sign-in emails aren’t set up yet.',
  email_failed: 'The sign-in email couldn’t be sent. Try again in a minute.',
  human_check: 'Finish the quick “I’m human” check first.',
  invalid: 'Check the email address and the code.',
  expired: 'That code has expired. Ask for a new one.',
  wrong_code: 'That code isn’t right. Check the email and try again.',
  read_only_maintenance: 'The Collective is read-only for a short while for maintenance. You can still look around; changes are paused. We’ll be back soon.',
};
export const plainError = (code: string) => PLAIN[code] ?? 'Something went wrong. Try again.';

/**
 * A file sent as the whole body of a PUT to the data service (CAST-001: a self-tape), with the member's session and upload
 * progress (0 to 1). Answers like call(): the JSON answer, or the data service's refusal.
 */
export function sendFile<T>(path: string, file: Blob, onProgress?: (share: number) => void): Promise<{ ok: true; value: T } | { ok: false; error: DataError }> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', `${dataUrl()}${path}`);
    const token = sessionToken();
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    if (file.type) xhr.setRequestHeader('Content-Type', file.type);
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress?.(e.loaded / e.total); };
    const fail = (status: number, body: { error?: string; errors?: string[] } | null) => resolve({
      ok: false, error: { status, error: body?.error ?? 'network', errors: body?.errors?.length ? body.errors : [plainError(body?.error ?? 'network')] },
    });
    xhr.onerror = () => fail(0, null);
    xhr.onload = () => {
      let body: unknown = null;
      try { body = JSON.parse(xhr.responseText); } catch { body = null; }
      if (xhr.status >= 200 && xhr.status < 300) resolve({ ok: true, value: body as T });
      else fail(xhr.status, body as { error?: string; errors?: string[] } | null);
    };
    xhr.send(file);
  });
}
