/**
 * The server functions module's switch (Joey, 2026-11-14: every piece is a module that can move to Cloudflare on its
 * own). The app calls its server functions the usual Supabase way (supabase.functions.invoke); this decides where each
 * call actually goes:
 *
 *   VITE_FUNCTIONS_BACKEND=supabase     (the default) Supabase Edge Functions.
 *   VITE_FUNCTIONS_BACKEND=cloudflare   the functions Worker (cloudflare/functions) at VITE_FUNCTIONS_URL.
 *   VITE_FUNCTIONS_ON_CLOUDFLARE        optional: only these functions (comma separated) move; the rest stay.
 *
 * It works by changing the address of the call and nothing else, so the sign-in the Supabase client adds goes with it
 * and every call site stays as it is. optimise-image never moves: its job moved to the media Worker.
 */

export const STAYS_ON_SUPABASE = ['optimise-image'] as const;

export interface FunctionsConfig {
  backend: 'supabase' | 'cloudflare';
  /** The functions Worker's address, when backend is cloudflare. */
  url: string;
  /** Only these move, or null for all of them. */
  only: string[] | null;
}

const trim = (s: string | undefined) => (s ?? '').trim().replace(/\/$/, '');

export function functionsConfig(env: Record<string, unknown> = import.meta.env): FunctionsConfig {
  const str = (k: string) => (typeof env[k] === 'string' ? (env[k] as string) : undefined);
  const url = trim(str('VITE_FUNCTIONS_URL'));
  const backend = str('VITE_FUNCTIONS_BACKEND') === 'cloudflare' && /^https?:\/\//.test(url) ? 'cloudflare' : 'supabase';
  const list = (str('VITE_FUNCTIONS_ON_CLOUDFLARE') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  return { backend, url, only: list.length ? list : null };
}

/** Where a call to this function goes now. */
export function runsOnCloudflare(cfg: FunctionsConfig, name: string): boolean {
  if (cfg.backend !== 'cloudflare' || (STAYS_ON_SUPABASE as readonly string[]).includes(name)) return false;
  return cfg.only ? cfg.only.includes(name) : true;
}

/** A fetch for the Supabase client that sends function calls to Cloudflare when the switch says so. */
export function routeFunctionCalls(supabaseUrl: string, cfg: FunctionsConfig, base: typeof fetch = fetch): typeof fetch {
  const prefix = `${trim(supabaseUrl)}/functions/v1/`;
  if (cfg.backend !== 'cloudflare' || !supabaseUrl) return base;
  return (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (!url.startsWith(prefix)) return base(input, init);
    const rest = url.slice(prefix.length);
    const name = rest.split(/[/?#]/)[0] ?? '';
    if (!runsOnCloudflare(cfg, name)) return base(input, init);
    const moved = `${cfg.url}/${rest}`;
    return typeof input === 'string' || input instanceof URL ? base(moved, init) : base(new Request(moved, input), init);
  };
}
