/**
 * Live from the camera (Phase 2 plan, section 2l item 12): the provider-neutral side of a pass. A pass lets a host
 * broadcast, or a viewer watch, one session for a short time. Which provider issues them (Cloudflare Stream or Agora)
 * is Joey's pick and isn't made yet, so no provider is wired: readLiveProvider() always answers null and the live-pass
 * function answers 503 "Not connected yet". Either provider drops in by implementing LivePassProvider here, reading its
 * own server secrets, and nothing else changes: the database already decides who is host or viewer
 * (public.live_pass_role) and counts minutes against the monthly ceiling.
 */

export const LIVE_NOT_CONNECTED = 'Not connected yet: Live from the camera (no provider chosen).';

export type LiveRole = 'host' | 'viewer';

export interface LivePass {
  /** What the browser's player or broadcaster needs; shape set by the provider. */
  credentials: Record<string, string>;
  expiresAt: string;
}

export interface LivePassProvider {
  readonly name: string;
  issuePass(input: { sessionId: string; userId: string; role: LiveRole; ttlSeconds: number }): Promise<LivePass>;
}

/** Passes last 10 minutes at most; the player asks again while the session runs. */
export const PASS_TTL_SECONDS = 600;

/** The provider configured in the server's environment. None is wired yet, whatever the environment says. */
export function readLiveProvider(_env: (name: string) => string | undefined): LivePassProvider | null {
  return null;
}

export function isLiveRole(v: unknown): v is LiveRole {
  return v === 'host' || v === 'viewer';
}
