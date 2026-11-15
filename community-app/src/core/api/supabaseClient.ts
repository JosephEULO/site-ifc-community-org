import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { functionsConfig, routeFunctionCalls } from './functionsRouter';

/**
 * The one Supabase client. Only the public URL and the anon key ever reach the browser; the
 * database's row-level security decides what each person can read and change.
 */
let client: SupabaseClient | null = null;

export function supabase(): SupabaseClient {
  if (client) return client;
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
  if (!url || !anonKey) throw new Error('VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY must be set to use the Supabase backend.');
  // Server function calls go to Supabase or to Cloudflare, by the functions switch (./functionsRouter.ts).
  const routed = routeFunctionCalls(url, functionsConfig(), (...args) => fetch(...args));
  client = createClient(url, anonKey, { auth: { persistSession: true, autoRefreshToken: true }, global: { fetch: routed } });
  return client;
}

/** Tests swap in a stand-in client. */
export function setSupabaseClient(next: SupabaseClient | null) {
  client = next;
}
