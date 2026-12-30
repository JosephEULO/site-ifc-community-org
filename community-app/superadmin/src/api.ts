/**
 * The Super Admin site's connection to the data service (api.theindiefilmcollective.org). It keeps its own session
 * token in this site's storage (separate from the community app), sends it as a Bearer header, and never asks for more
 * than the data service allows: every /admin route refuses anyone who isn't the Super Admin.
 */
export const DATA_URL = String(import.meta.env.VITE_DATA_URL || 'https://api.theindiefilmcollective.org').replace(/\/+$/, '');
const TOKEN_KEY = 'ifc.superadmin.session';

function storage(): Storage | null {
  try { return typeof window === 'undefined' ? null : window.localStorage; } catch { return null; }
}
export const sessionToken = () => storage()?.getItem(TOKEN_KEY) ?? null;
export function setSessionToken(token: string | null) {
  const s = storage();
  if (token) s?.setItem(TOKEN_KEY, token); else s?.removeItem(TOKEN_KEY);
}

export type Answer<T> = { ok: true; status: number; value: T } | { ok: false; status: number; code: string; message: string };

/** One call. A 401 drops this site's session (signed out elsewhere, or expired). */
export async function call<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<Answer<T>> {
  const headers: Record<string, string> = {};
  const token = sessionToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (init.body !== undefined) headers['Content-Type'] = 'application/json';
  let res: Response;
  try {
    res = await fetch(DATA_URL + path, { method: init.method ?? (init.body === undefined ? 'GET' : 'POST'), headers, body: init.body === undefined ? undefined : JSON.stringify(init.body) });
  } catch {
    return { ok: false, status: 0, code: 'network', message: 'The data service can’t be reached. Check your connection and try again.' };
  }
  const body = await res.json().catch(() => null);
  if (res.ok) return { ok: true, status: res.status, value: body as T };
  if (res.status === 401 && token) setSessionToken(null);
  const code = String(body?.error ?? body?.result ?? 'error');
  const message = Array.isArray(body?.errors) && body.errors[0] ? String(body.errors[0]) : MESSAGES[code] ?? 'Something went wrong. Try again.';
  return { ok: false, status: res.status, code, message };
}

const MESSAGES: Record<string, string> = {
  invalid: 'Check the email address.',
  slow_down: 'Too many tries. Wait a few minutes and try again.',
  busy: 'Sign-in codes are busy right now. Try again in a little while.',
  wrong_code: 'That code isn’t right. Check the email and try again.',
  expired: 'That code has expired. Ask for a new one.',
  no_account: 'There’s no account for that address.',
  account_paused: 'This account is paused.',
  account_suspended: 'This account is suspended.',
  forbidden: 'This is for the Super Admin only.',
  sign_in_needed: 'Sign in first.',
  read_only_maintenance: 'The Collective is read-only for maintenance. Try again later.',
  google_cancelled: 'Google sign-in was cancelled.',
  google_failed: 'Google didn’t finish the sign-in. Try again, or use an emailed code.',
  google_unverified: 'Google didn’t confirm an email address for this account.',
  google_not_set_up: 'Google sign-in isn’t set up.',
};
export const messageFor = (code: string) => MESSAGES[code] ?? 'Sign-in didn’t finish. Try again.';

// Sign-in ------------------------------------------------------------------------------------------------------------

/** Asks for an emailed code. The data service answers the same for every address; 'human_check' still sends to members. */
export async function startEmail(email: string): Promise<Answer<true>> {
  const r = await call<{ result: string }>('/auth/email/start', { body: { email: email.trim().toLowerCase() } });
  if (r.ok || r.code === 'human_check') return { ok: true, status: r.status, value: true };
  return r;
}

/** Signs in with the code. Never makes an account (no join flag). */
export async function verifyEmail(email: string, code: string): Promise<Answer<true>> {
  const r = await call<{ token: string }>('/auth/email/verify', { body: { email: email.trim().toLowerCase(), code: code.replace(/\s+/g, '') } });
  if (!r.ok) return r;
  setSessionToken(r.value.token);
  return { ok: true, status: r.status, value: true };
}

/** Google: the data service sends the browser back here with #ifc_handoff=… (or #ifc_error=…). No join=1: never makes an account. */
export const googleStartUrl = () => `${DATA_URL}/auth/google/start?redirect_to=${encodeURIComponent(window.location.origin + '/')}`;

/** Swaps a hand-off code in the address for a session, once, and wipes it from the address bar. */
export async function finishHandoff(): Promise<{ error: string } | null> {
  const params = new URLSearchParams(window.location.hash.slice(1));
  const code = params.get('ifc_handoff'), error = params.get('ifc_error');
  if (!code && !error) return null;
  window.history.replaceState(null, '', window.location.pathname + window.location.search);
  if (error) return { error };
  const r = await call<{ token: string }>('/auth/exchange', { body: { code } });
  if (!r.ok) return { error: r.code };
  setSessionToken(r.value.token);
  return null;
}

export async function signOut() {
  if (sessionToken()) await call('/auth/sign-out', { body: {} });
  setSessionToken(null);
}

/** Who is signed in. Only a Super Admin passes the gate; anyone else sees nothing of the admin screens. */
export async function whoAmI(): Promise<{ name: string; superAdmin: boolean } | null> {
  if (!sessionToken()) return null;
  const r = await call<{ profile: { display_name?: string; platform_role?: string } | null }>('/viewer');
  if (!r.ok || !r.value.profile) return null;
  return { name: r.value.profile.display_name ?? '', superAdmin: r.value.profile.platform_role === 'super_admin' };
}

// Modules ------------------------------------------------------------------------------------------------------------

export type Level = 'core' | 'module' | 'feature' | 'connector' | 'app' | 'lab';
export interface CatalogModule {
  id: string; label: string; description: string; group: string; defaultOn: boolean; optIn: boolean;
  level: Exclude<Level, 'core'>; code: string; parent: string | null;
  /** The module this switch folds under: while it is off this one counts as off, keeping its own setting. */
  gate: string | null;
  on: boolean; set: boolean; effective: boolean; needsSetup: boolean;
}
export interface CoreArea { id: string; label: string; description: string; level: 'core'; code: string }
export interface Catalog { levels: Level[]; groups: { id: string; label: string }[]; core: CoreArea[]; modules: CatalogModule[] }

export const loadCatalog = () => call<Catalog>('/admin/modules/catalog');
/** The same switch the community app's Admin > Modules uses (audited there as "Turned on/off <id>"). */
export const setModule = (id: string, on: boolean) => call<true>(`/admin/modules/${encodeURIComponent(id)}`, { body: { on } });

export interface ModuleChange { id: string; at: string; module: string; on: boolean; actor: { id: string; name: string | null } | null }
/** The last switch changes, newest first (audit area 'module'). */
export const loadChanges = () => call<ModuleChange[]>('/admin/modules/changes');
