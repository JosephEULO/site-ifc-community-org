/**
 * Cloudflare Turnstile in the browser: loads Cloudflare's script once, renders the check where a form asks for it, and
 * keeps the newest token until a form takes it. A token is good once, for about 5 minutes; taking it resets the check so
 * the next attempt gets a fresh one. The server side: on Cloudflare the data service checks emailed sign-in codes and the
 * newsletter box; on Supabase, Auth checks sign-up, sign-in and password reset, and the verify-human function checks
 * posts and comments (supabase/migrations/20261117310000_turnstile_human_pass.sql).
 */

export const TURNSTILE_SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

export type HumanAction = 'signup' | 'signin' | 'reset' | 'post' | 'comment' | 'newsletter';

interface TurnstileApi {
  render(el: HTMLElement, options: Record<string, unknown>): string;
  reset(id: string): void;
  remove(id: string): void;
}
declare global { interface Window { turnstile?: TurnstileApi } }

let loading: Promise<TurnstileApi> | null = null;

export function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  loading ??= new Promise<TurnstileApi>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = TURNSTILE_SCRIPT;
    s.async = true;
    s.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error('The check didn’t load.')));
    s.onerror = () => { loading = null; reject(new Error('The check didn’t load. Check your connection and try again.')); };
    document.head.appendChild(s);
  });
  return loading;
}

// The newest token per action, and how to reset each check on the page. -------------------------------------------------

const tokens = new Map<HumanAction, string>();
const resets = new Map<HumanAction, () => void>();

export function setHumanToken(action: HumanAction, token: string | null) {
  if (token) tokens.set(action, token); else tokens.delete(action);
}

export function registerHumanReset(action: HumanAction, reset: (() => void) | null) {
  if (reset) resets.set(action, reset); else resets.delete(action);
}

/** The token for this action, used once: the check resets for the next try. */
export function takeHumanToken(action: HumanAction): string | null {
  const t = tokens.get(action) ?? null;
  tokens.delete(action);
  if (t) resets.get(action)?.();
  return t;
}

export const HUMAN_CHECK_FIRST = 'Finish the quick “I’m human” check first.';
/** The server asked for a check this page isn't showing (switched on after it loaded): a reload brings it. */
export const HUMAN_CHECK_RELOAD = 'The “I’m human” check didn’t go through. Reload the page, let the check finish, then try again.';

/** A member's human pass for posts and comments, as the verify-human function last gave it. */
let passUntil = 0;
export const humanPassValid = (now = Date.now()) => passUntil > now + 60_000;
export function setHumanPass(until: string | null) { passUntil = until ? Date.parse(until) || 0 : 0; }
export const isHumanCheckError = (message: string | undefined) => Boolean(message && /human_check_needed/.test(message));
