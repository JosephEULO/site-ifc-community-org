/**
 * Which backend the app talks to. 'mock' (the default) keeps everything in this browser, as in
 * Phase 1. 'supabase' sends the functions that have moved to the real backend to Supabase.
 * 'cloudflare' sends them to the Cloudflare data service instead (VITE_DATA_URL), piece by piece
 * (App-Switch-Map.md); a function that hasn't moved yet refuses rather than reaching Supabase.
 * Set VITE_BACKEND=supabase with VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY, or
 * VITE_BACKEND=cloudflare with VITE_DATA_URL, to switch. Switching back is the same setting.
 */
export type BackendKind = 'mock' | 'supabase' | 'cloudflare';

const wanted = import.meta.env.VITE_BACKEND;
export const BACKEND: BackendKind = wanted === 'supabase' || wanted === 'cloudflare' ? wanted : 'mock';

/** A real backend (Supabase or Cloudflare): who you are comes from sign-in, not the preview's demo switcher. */
export const IS_LIVE = BACKEND !== 'mock';
