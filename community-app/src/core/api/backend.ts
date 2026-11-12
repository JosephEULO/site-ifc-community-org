/**
 * Which backend the app talks to. 'mock' (the default) keeps everything in this browser, as in
 * Phase 1. 'supabase' sends the functions that have moved to the real backend to Supabase.
 * Set VITE_BACKEND=supabase with VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to switch.
 */
export type BackendKind = 'mock' | 'supabase';

export const BACKEND: BackendKind = import.meta.env.VITE_BACKEND === 'supabase' ? 'supabase' : 'mock';
