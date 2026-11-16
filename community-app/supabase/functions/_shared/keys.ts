/**
 * API keys for the Edge Functions: a key the Super Admin saved in Admin, API keys (Supabase Vault, read with the service
 * role through public.api_key_values) comes first; the function's own Supabase secret is the fallback. Values never
 * leave the server, and a key that can't be read from the database just falls back, so a function keeps working on its
 * secrets alone. Plain TypeScript, so the app's test runner checks it with fakes.
 */

export type EnvReader = (name: string) => string | undefined;

/** The one database call this needs: a Supabase client made with the service role key. */
export interface KeyStoreClient {
  rpc(fn: 'api_key_values', args: { key_names: string[] }): PromiseLike<{ data: unknown; error: unknown }>;
}

/** The names each service reads. Stripe isn't here: its keys stay in Admin, Billing (stripe_server_config). */
export const KEY_NAMES = {
  anthropic: ['ANTHROPIC_API_KEY'],
  // Used when picked as the AI provider (Admin, AI guide).
  openai: ['OPENAI_API_KEY'],
  gemini: ['GEMINI_API_KEY'],
  cloudflare_stream: ['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_STREAM_API_TOKEN', 'CLOUDFLARE_STREAM_KEY_ID', 'CLOUDFLARE_STREAM_KEY_JWK', 'CLOUDFLARE_STREAM_CUSTOMER_CODE'],
  agora: ['AGORA_APP_ID', 'AGORA_APP_CERTIFICATE'],
  // Camera Live and Meetings (Video SDK), and Zoom meeting links played in the page (Meeting SDK).
  zoom: ['ZOOM_VIDEO_SDK_KEY', 'ZOOM_VIDEO_SDK_SECRET', 'ZOOM_MEETING_SDK_KEY', 'ZOOM_MEETING_SDK_SECRET'],
  resend: ['RESEND_API_KEY', 'EMAIL_FROM', 'EMAIL_REPLY_TO'],
  // Importing members' credits from their IMDb link, through The Movie Database.
  tmdb: ['TMDB_API_KEY'],
  // Free services as modules (2026-11-16): Turnstile's secret checks posts and comments; Realtime runs Meetings' video.
  turnstile: ['TURNSTILE_SITE_KEY', 'TURNSTILE_SECRET_KEY'],
  posthog: ['POSTHOG_PROJECT_TOKEN', 'POSTHOG_REGION'],
  cloudflare_realtime: ['CLOUDFLARE_REALTIME_APP_ID', 'CLOUDFLARE_REALTIME_APP_SECRET'],
  cloudflare_web_analytics: ['CLOUDFLARE_WEB_ANALYTICS_TOKEN'],
} as const;

export type KeyService = keyof typeof KEY_NAMES;

/**
 * A reader for the names asked: the saved key if there is one, otherwise the Supabase secret. Asks the database once.
 * Any other name goes straight to the environment.
 */
export async function keyReader(client: KeyStoreClient | null, names: readonly string[], env: EnvReader): Promise<EnvReader> {
  let saved: Record<string, string> = {};
  if (client && names.length) {
    try {
      const { data, error } = await client.rpc('api_key_values', { key_names: [...names] });
      if (!error && data && typeof data === 'object' && !Array.isArray(data)) {
        saved = Object.fromEntries(Object.entries(data as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === 'string' && e[1].trim() !== ''));
      }
    } catch {
      // The database couldn't be asked: the secrets still work.
    }
  }
  const wanted = new Set(names);
  return (name) => (wanted.has(name) && saved[name] !== undefined ? saved[name] : env(name));
}
