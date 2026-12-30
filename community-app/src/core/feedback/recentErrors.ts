/**
 * The few browser errors a Send Feedback card carries to the team (FEEDBACK-001). A small ring buffer of the last five
 * uncaught errors, rejected promises and console.error lines, each trimmed to 300 characters and redacted: bearer
 * tokens, JWTs, key=value secrets, query strings, email addresses and long opaque strings are hidden. Only the message
 * text is kept, never arguments that are objects, form contents or request bodies. The data service redacts again.
 */
export const MAX_RECENT_ERRORS = 5;
const MAX_CHARS = 300;
let buffer: string[] = [];
let installed = false;

/** The same rules as cloudflare/data/src/modules/feedbackCard.js redact(). */
export function redactLine(line: string): string {
  return String(line ?? '')
    .replace(/\bBearer\s+\S+/gi, 'Bearer [hidden]')
    .replace(/\beyJ[\w-]+\.[\w-]+(\.[\w-]+)?/g, '[hidden]')
    .replace(/\b(token|access_token|refresh_token|id_token|key|api_key|apikey|secret|password|passwd|pwd|code|auth|session|signature|sig)\s*([=:])\s*[^\s&"',;]+/gi, '$1$2[hidden]')
    .replace(/(https?:\/\/[^\s?#"']+)[?#][^\s"']*/gi, '$1')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]')
    .replace(/[A-Za-z0-9_\-+/=]{24,}/g, '[hidden]');
}

/** Adds one line (already text) to the buffer. */
export function noteError(line: unknown): void {
  let text = '';
  if (typeof line === 'string') text = line;
  else if (line instanceof Error) text = `${line.name}: ${line.message}`;
  else return; // objects, form values and the like are never kept
  const clean = redactLine(text.replace(/\s+/g, ' ').trim()).slice(0, MAX_CHARS);
  if (!clean) return;
  buffer = [...buffer, clean].slice(-MAX_RECENT_ERRORS);
}

/** The recent errors, oldest first. */
export const recentErrors = (): string[] => [...buffer];
/** Forget them (tests). */
export function clearRecentErrors(): void { buffer = []; }

/** Starts listening, once: window errors, unhandled rejections and console.error's first text argument. */
export function installRecentErrors(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('error', (e) => noteError(e.error instanceof Error ? e.error : e.message));
  window.addEventListener('unhandledrejection', (e) => noteError(e.reason instanceof Error ? e.reason : typeof e.reason === 'string' ? e.reason : 'Unhandled promise rejection'));
  const original = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    const first = args.find((a) => typeof a === 'string' || a instanceof Error);
    if (first !== undefined) noteError(first);
    original(...args);
  };
}
