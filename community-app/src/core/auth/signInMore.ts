/**
 * Passkeys and Sign in with Apple (Joey, Nov 27, 2026), on the Cloudflare data service only. Each has its own switch
 * there (signin_passkeys, signin_apple), both off until a Super Admin turns them on; /auth/options says which are on.
 * The browser does the passkey part with navigator.credentials; the data service checks every answer.
 */
import { BACKEND } from '@/core/api/backend';
import { call, setSessionToken, frontSiteReason } from '@/core/api/cloudflareClient';

export interface SignInOptions { passkeys: boolean; apple: boolean }
export interface PasskeyRow { id: string; name: string; createdAt: string; lastUsedAt: string | null }
type Result<T> = { ok: true; value: T } | { ok: false; errors: string[] };

const NONE: SignInOptions = { passkeys: false, apple: false };

/** Which of the two are on. Always both off away from the Cloudflare data service. */
export async function getSignInOptions(): Promise<SignInOptions> {
  if (BACKEND !== 'cloudflare') return NONE;
  const r = await call<SignInOptions>('/auth/options');
  return r.ok ? { passkeys: r.value.passkeys === true, apple: r.value.apple === true } : NONE;
}

/** True when this browser can make and use passkeys at all. */
export const passkeysSupported = () => typeof window !== 'undefined' && 'PublicKeyCredential' in window && Boolean(navigator.credentials);

const toB64url = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

const ALREADY_ADDED = 'This device already has a passkey for your account.';
const SAY: Record<string, string> = {
  refused: 'That passkey didn’t work here. Try again, or sign in with an emailed code.',
  account_paused: 'This account is paused. Contact support if you think that’s a mistake.',
  account_suspended: 'This account is suspended. You can’t sign in while it is. Write to support to ask why or to appeal.',
  sign_in_again: 'For your safety, sign in again (with a code or a passkey) and then try this.',
  too_many: 'You have the most passkeys allowed. Remove one first.',
  already_added: ALREADY_ADDED,
  passkeys_off: 'Passkeys aren’t switched on right now.',
  passkeys_not_set_up: 'Passkeys aren’t set up yet.',
  slow_down: 'Too many tries. Wait a few minutes and try again.',
};
const say = (code: string, fallback: string[]) => { const said = SAY[code]; return said ? [said] : fallback; };
/** The browser's own refusals: the person closed the prompt, or the device has no passkey for the site. */
function browserProblem(e: unknown): string[] {
  const name = e instanceof DOMException ? e.name : '';
  if (name === 'NotAllowedError' || name === 'AbortError') return ['The passkey prompt was closed. Try again when you’re ready.'];
  if (name === 'InvalidStateError') return [ALREADY_ADDED];
  return ['This browser couldn’t use a passkey. Sign in with an emailed code instead.'];
}

/** Sign in with a passkey this device already holds. frontSite: no account has that passkey (switch signin_to_front_site). */
export async function signInWithPasskey(): Promise<{ ok: true; value: { isNew: boolean } } | { ok: false; errors: string[]; frontSite?: true }> {
  const start = await call<{ challenge: string; rpId: string; timeout: number; userVerification: UserVerificationRequirement }>('/auth/passkey/start', { body: {} });
  if (!start.ok) return { ok: false, errors: say(start.error.error, start.error.errors) };
  let cred: PublicKeyCredential;
  try {
    cred = (await navigator.credentials.get({ publicKey: {
      challenge: fromB64url(start.value.challenge), rpId: start.value.rpId, timeout: start.value.timeout,
      userVerification: start.value.userVerification, allowCredentials: [],
    } })) as PublicKeyCredential;
  } catch (e) { return { ok: false, errors: browserProblem(e) }; }
  const a = cred.response as AuthenticatorAssertionResponse;
  const r = await call<{ token: string; isNew: boolean }>('/auth/passkey/finish', { body: { credential: {
    id: cred.id, type: cred.type,
    response: { clientDataJSON: toB64url(a.clientDataJSON), authenticatorData: toB64url(a.authenticatorData), signature: toB64url(a.signature), userHandle: a.userHandle ? toB64url(a.userHandle) : null },
  } } });
  if (!r.ok) return { ok: false, errors: say(r.error.error, r.error.errors), ...(frontSiteReason(r.error.reason) ? { frontSite: true as const } : {}) };
  setSessionToken(r.value.token);
  return { ok: true, value: { isNew: r.value.isNew } };
}

interface CreateOptions {
  challenge: string; rp: { id: string; name: string }; user: { id: string; name: string; displayName: string };
  pubKeyCredParams: PublicKeyCredentialParameters[]; timeout: number; attestation: AttestationConveyancePreference;
  authenticatorSelection: AuthenticatorSelectionCriteria; excludeCredentials: { type: 'public-key'; id: string; transports?: AuthenticatorTransport[] }[];
}

/** Add a passkey on this device to the signed-in member's account. */
export async function addPasskey(name: string): Promise<Result<true>> {
  const start = await call<CreateOptions>('/auth/passkeys/add/start', { body: {} });
  if (!start.ok) return { ok: false, errors: say(start.error.error, start.error.errors) };
  const o = start.value;
  let cred: PublicKeyCredential;
  try {
    cred = (await navigator.credentials.create({ publicKey: {
      ...o, challenge: fromB64url(o.challenge), user: { ...o.user, id: fromB64url(o.user.id) },
      excludeCredentials: o.excludeCredentials.map((c) => ({ ...c, id: fromB64url(c.id) })),
    } })) as PublicKeyCredential;
  } catch (e) { return { ok: false, errors: browserProblem(e) }; }
  const att = cred.response as AuthenticatorAttestationResponse;
  const r = await call<{ result: string }>('/auth/passkeys/add/finish', { body: { name, credential: {
    id: cred.id, type: cred.type,
    response: { clientDataJSON: toB64url(att.clientDataJSON), attestationObject: toB64url(att.attestationObject), transports: att.getTransports?.() ?? [] },
  } } });
  return r.ok ? { ok: true, value: true } : { ok: false, errors: say(r.error.error, r.error.errors) };
}

export async function listPasskeys(): Promise<PasskeyRow[]> {
  const r = await call<PasskeyRow[]>('/auth/passkeys');
  return r.ok ? r.value : [];
}

export async function renamePasskey(id: string, name: string): Promise<Result<true>> {
  const r = await call(`/auth/passkeys/${encodeURIComponent(id)}`, { method: 'PATCH', body: { name } });
  return r.ok ? { ok: true, value: true } : { ok: false, errors: say(r.error.error, r.error.errors) };
}

export async function removePasskey(id: string): Promise<Result<true>> {
  const r = await call(`/auth/passkeys/${encodeURIComponent(id)}`, { method: 'DELETE' });
  return r.ok ? { ok: true, value: true } : { ok: false, errors: say(r.error.error, r.error.errors) };
}

// Settings > Sign-in methods (Dec 12, 2026) ------------------------------------------------------------------------

export type LinkProvider = 'google' | 'facebook' | 'apple';
export const LINK_PROVIDERS: LinkProvider[] = ['google', 'facebook', 'apple'];
export interface ProviderMethod { connected: boolean; available: boolean; email: string | null; connectedAt: string | null; lastUsedAt: string | null }
/** linking: the signin_linking switch (Admin > Modules). Off hides Connect; disconnecting still works. */
export interface SignInMethods { email: { address: string | null; works: boolean }; providers: Record<LinkProvider, ProviderMethod>; passkeys: number; linking?: boolean }
/** A refusal's fixed code (the screen words it), with the service's own words as a fallback. */
export type CodeResult<T> = { ok: true; value: T } | { ok: false; code: string; errors: string[] };

/** The member's own ways in (Cloudflare only; null elsewhere or on a refusal). */
export async function getSignInMethods(): Promise<SignInMethods | null> {
  if (BACKEND !== 'cloudflare') return null;
  const r = await call<SignInMethods>('/auth/methods');
  return r.ok ? r.value : null;
}

/**
 * Step 1 of connecting Google, Facebook or Apple to the signed-in account: a one-time ticket for this member, inside the
 * address to send the browser to. The data service brings the browser back to redirectTo with #ifc_linked=<provider> or
 * #ifc_error=<code>.
 */
export async function startConnect(provider: LinkProvider, redirectTo: string): Promise<CodeResult<{ url: string }>> {
  const r = await call<{ url: string }>('/auth/link/start', { body: { provider, redirect_to: redirectTo } });
  return r.ok ? { ok: true, value: { url: r.value.url } } : { ok: false, code: r.error.error, errors: r.error.errors };
}

export async function disconnectMethod(provider: LinkProvider): Promise<CodeResult<true>> {
  const r = await call(`/auth/methods/${provider}`, { method: 'DELETE' });
  return r.ok ? { ok: true, value: true } : { ok: false, code: r.error.error, errors: r.error.errors };
}

/** What a connect brought back in the address (#ifc_linked=... or #ifc_error=...), read once and wiped. */
export function takeConnectResult(): { linked: LinkProvider } | { error: string } | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.hash.slice(1));
  const linked = params.get('ifc_linked'), error = params.get('ifc_error');
  if (!linked && !error) return null;
  window.history.replaceState(null, '', window.location.pathname + window.location.search);
  if (linked && (LINK_PROVIDERS as string[]).includes(linked)) return { linked: linked as LinkProvider };
  return { error: error ?? 'unknown' };
}
