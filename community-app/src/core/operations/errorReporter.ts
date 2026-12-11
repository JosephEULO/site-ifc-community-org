/**
 * Site health (milestone 7): errors in the browser are reported to Admin > Health, with the page (without its query)
 * and the browser, never what the member typed. Repeats of the same error are counted, not stored again, and a
 * page reports at most 20 errors, so a loop can't flood the log.
 */
import { reportClientError } from './index';

const MAX_PER_PAGE_LOAD = 20;
let sent = 0;
let installed = false;

export function errorReport(error: unknown): { message: string; stack?: string } {
  if (error instanceof Error) return { message: `${error.name}: ${error.message}`.slice(0, 500), stack: error.stack?.slice(0, 4000) };
  return { message: String(error ?? 'Unknown error').slice(0, 500) };
}

export function sendErrorReport(error: unknown) {
  if (sent >= MAX_PER_PAGE_LOAD) return;
  sent += 1;
  const { message, stack } = errorReport(error);
  void reportClientError({
    message, stack, page: typeof window !== 'undefined' ? window.location.pathname : undefined,
    browser: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 300) : undefined,
    appVersion: (import.meta.env.VITE_APP_VERSION as string | undefined) ?? undefined,
  }).catch(() => { /* reporting must never break the page */ });
}

export function installErrorReporter() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('error', (e) => sendErrorReport(e.error ?? e.message));
  window.addEventListener('unhandledrejection', (e) => sendErrorReport(e.reason));
}

/** For tests. */
export function resetErrorReporter() { sent = 0; }
