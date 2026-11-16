/** The language a visitor picked (or a member, before signing in): kept in this browser only. */
const KEY = 'ifc-language';
let memory: string | null = null;

export function readVisitorLanguage(): string | null {
  try { return window.localStorage.getItem(KEY) ?? memory; } catch { return memory; }
}

export function saveVisitorLanguage(code: string | null): void {
  memory = code;
  try {
    if (code) window.localStorage.setItem(KEY, code);
    else window.localStorage.removeItem(KEY);
  } catch { /* private window: kept for this visit only */ }
}
