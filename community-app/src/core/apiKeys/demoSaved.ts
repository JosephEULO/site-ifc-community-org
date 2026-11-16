/**
 * The preview's saved key names (./mockApiKeys.ts keeps names and last 4 characters only, in this browser). Read
 * separately so the demo community API can check a module's keys without importing the key store.
 */
export const DEMO_KEYS_STORAGE = 'ifc-demo-api-keys-v1';

export function demoSavedKeyNames(): string[] {
  try {
    const raw = window.localStorage.getItem(DEMO_KEYS_STORAGE);
    const keys = raw ? (JSON.parse(raw) as { keys?: { name?: unknown }[] }).keys : [];
    return (keys ?? []).map((k) => k.name).filter((n): n is string => typeof n === 'string');
  } catch {
    return [];
  }
}
