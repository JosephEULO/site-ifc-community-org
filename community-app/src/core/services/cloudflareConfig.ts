/**
 * The free services' config on the Cloudflare data service (VITE_BACKEND=cloudflare): the stand-in for
 * supabase().rpc('service_config') in ./config.ts. The data service (data-worker/src/modules/services.js) answers the
 * same object as public.service_config(): whether Turnstile, PostHog, Realtime and Web Analytics are on, and their
 * public values. A module is on there when its switch is on and its keys are set in the data service's settings.
 *
 * It answers { data, error } like the rpc call, so config.ts can keep `cached = error ? SERVICES_OFF : toServiceConfig(data)`.
 * It never throws.
 */
import { call, type DataError } from '../api/cloudflareClient';

export async function serviceConfigFromDataService(): Promise<{ data: unknown; error: DataError | null }> {
  try {
    const r = await call<unknown>('/services/config');
    return r.ok ? { data: r.value, error: null } : { data: null, error: r.error };
  } catch {
    return { data: null, error: { status: 0, error: 'offline', errors: ['The Collective couldn’t be reached.'] } };
  }
}
