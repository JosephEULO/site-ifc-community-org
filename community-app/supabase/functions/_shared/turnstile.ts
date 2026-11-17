/**
 * Cloudflare Turnstile on the server: asks Cloudflare whether a token from the page's check is real (siteverify) and reads
 * the answer. The secret key comes from Admin, API keys (or the server secret TURNSTILE_SECRET_KEY); it is never sent
 * anywhere but Cloudflare. Plain TypeScript, so the app's test runner checks it with fakes.
 */
import type { EnvReader } from './keys.ts';

export const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
export const TURNSTILE_NOT_CONNECTED = 'The “I’m human” check isn’t set up yet.';

/** Actions the page's checks send (core/services/turnstile.ts); Cloudflare echoes the one the token was made for. */
export const HUMAN_ACTIONS = ['post', 'comment'] as const;
export type HumanAction = (typeof HUMAN_ACTIONS)[number];
export const isHumanAction = (v: unknown): v is HumanAction => typeof v === 'string' && (HUMAN_ACTIONS as readonly string[]).includes(v);

export function readTurnstileSecret(keys: EnvReader): string | null {
  const s = keys('TURNSTILE_SECRET_KEY')?.trim();
  return s && /^(0x|1x|2x|3x)[A-Za-z0-9_-]{16,120}$/.test(s) ? s : null;
}

/** A token is at most 2,048 characters, letters, digits and a few signs. */
export const isTokenShape = (t: unknown): t is string => typeof t === 'string' && t.length >= 10 && t.length <= 2048 && /^[A-Za-z0-9._:-]+$/.test(t);

export function siteverifyRequest(secret: string, token: string, remoteIp: string | null, idempotencyKey: string): { url: string; init: RequestInit } {
  const body = new URLSearchParams({ secret, response: token, idempotency_key: idempotencyKey });
  if (remoteIp) body.set('remoteip', remoteIp);
  return { url: SITEVERIFY, init: { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body } };
}

export interface SiteverifyOutcome { ok: boolean; message: string }

/**
 * What Cloudflare's answer means. The token must be for this action and, when the app's own address is known, one of
 * its host names (a token made on another site is refused).
 */
/** The visitors' newsletter sign-up box (file 56). Not a HumanAction: it never gives a posting pass. */
export const NEWSLETTER_ACTION = 'newsletter';
/** The public front site's sign-up card (file 67). Not a HumanAction either. */
export const ONBOARDING_ACTION = 'onboarding';
export function readSiteverify(status: number, body: unknown, expected: { action: HumanAction | typeof NEWSLETTER_ACTION | typeof ONBOARDING_ACTION; hostnames?: string[] }): SiteverifyOutcome {
  const b = (body ?? {}) as { success?: unknown; action?: unknown; hostname?: unknown; 'error-codes'?: unknown };
  const codes = Array.isArray(b['error-codes']) ? (b['error-codes'] as unknown[]).map(String) : [];
  if (status !== 200) return { ok: false, message: 'The check couldn’t be confirmed just now. Try again.' };
  if (codes.includes('invalid-input-secret') || codes.includes('missing-input-secret')) return { ok: false, message: TURNSTILE_NOT_CONNECTED };
  if (b.success !== true) {
    return { ok: false, message: codes.includes('timeout-or-duplicate') ? 'That check has expired. Let it run again, then try again.' : 'The check didn’t pass. Let it run again, then try again.' };
  }
  if (typeof b.action === 'string' && b.action !== '' && b.action !== expected.action) return { ok: false, message: 'The check didn’t pass. Let it run again, then try again.' };
  if (expected.hostnames?.length && typeof b.hostname === 'string' && !expected.hostnames.includes(b.hostname)) {
    return { ok: false, message: 'The check didn’t pass. Let it run again, then try again.' };
  }
  return { ok: true, message: 'Human.' };
}

/** The app's host names, from APP_ORIGIN (a comma-separated list of addresses). Localhost is allowed while testing. */
export function appHostnames(appOrigin: string | undefined): string[] {
  const hosts = (appOrigin ?? '').split(',').map((o) => { try { return new URL(o.trim()).hostname; } catch { return ''; } }).filter(Boolean);
  return hosts.length ? [...new Set([...hosts, 'localhost'])] : [];
}

/** "Check connection" for Turnstile: a made-up token tells a good secret (the token is refused) from a bad one. */
export function describeTurnstileCheck(status: number, body: unknown): SiteverifyOutcome {
  const codes = Array.isArray((body as { 'error-codes'?: unknown } | null)?.['error-codes']) ? ((body as { 'error-codes': unknown[] })['error-codes']).map(String) : [];
  if (status !== 200) return { ok: false, message: `Cloudflare didn’t answer as expected (${status}). Try again.` };
  if (codes.includes('invalid-input-secret')) return { ok: false, message: 'Cloudflare turned the secret key down. Copy it again from the Turnstile widget’s settings.' };
  return { ok: true, message: 'Cloudflare accepted the secret key.' };
}
