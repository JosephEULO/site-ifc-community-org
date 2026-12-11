/**
 * How each data module picks its backend. With VITE_BACKEND=cloudflare a module answers from its Cloudflare twin; a
 * function the twin doesn't have yet refuses plainly with NotOnCloudflareYet, instead of reaching Supabase or showing
 * demo data as if it were real (App-Switch-Map.md). Modules without a twin yet keep their old choice (the preview).
 */
import { BACKEND } from './backend';

/** With VITE_BACKEND=cloudflare, a function that hasn't moved yet says so, instead of quietly reaching Supabase. */
export class NotOnCloudflareYet extends Error {
  constructor(readonly fn: string) { super(`This part of the Collective hasn’t moved to the new data service yet (${fn}).`); }
}
export const notMoved = (name: string) => ((..._args: unknown[]) => Promise.reject(new NotOnCloudflareYet(name))) as never;

/** The module's functions for the backend in use: the mock, Supabase, or the Cloudflare twin (with plain refusals for gaps). */
export function chooseBackend<T extends object>(mock: T, live: T, cf: Partial<T>): T {
  if (BACKEND === 'supabase') return live;
  if (BACKEND !== 'cloudflare') return mock;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(mock)) {
    const twin = (cf as Record<string, unknown>)[key];
    out[key] = twin !== undefined ? twin : typeof (mock as Record<string, unknown>)[key] === 'function' ? notMoved(key) : (mock as Record<string, unknown>)[key];
  }
  return out as T;
}
