/**
 * Audit M3: a data service session ends after SESSION_MAX_DAYS from sign-in (and after 30 idle days). When a call made
 * with a session token is refused with "session_expired", the token is dropped (cloudflareClient) and this notes it:
 * SessionExpiredRedirect then sends the member to Sign in once, where a short note says why.
 */
import { create } from 'zustand';

export const SESSION_EXPIRED_CODE = 'session_expired';

interface SessionExpiryState {
  /** Show the "you were signed out" note on Sign in. Cleared by a sign-in. */
  notice: boolean;
  /** Send the member to Sign in once (then they may browse as a visitor). */
  redirectPending: boolean;
  note: () => void;
  redirected: () => void;
  clear: () => void;
}

export const useSessionExpiry = create<SessionExpiryState>((set) => ({
  notice: false,
  redirectPending: false,
  note: () => set({ notice: true, redirectPending: true }),
  redirected: () => set({ redirectPending: false }),
  clear: () => set({ notice: false, redirectPending: false }),
}));

/** A refusal from the data service; true when it said the session has ended. */
export function noteSessionExpired(code: string): boolean {
  if (code !== SESSION_EXPIRED_CODE) return false;
  useSessionExpiry.getState().note();
  return true;
}

/** A new sign-in: the note goes away. */
export function clearSessionExpired() {
  useSessionExpiry.getState().clear();
}
