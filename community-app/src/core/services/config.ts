/**
 * Free services as modules (Joey, 2026-11-16): Cloudflare Turnstile, PostHog and Cloudflare Realtime. What the browser
 * may know about them: whether each is on, Turnstile's site key and PostHog's project token and region (public values,
 * made to sit in web pages). The real site asks public.service_config(); the preview answers from its own switches.
 */
import { BACKEND } from '../api/backend';
import { adminStore, type CommunityModuleId } from '../api/adminStore';
import { supabase } from '../api/supabaseClient';
import { serviceConfigFromDataService } from './cloudflareConfig';
import { demoSavedKeyNames } from '../apiKeys/demoSaved';
import { SERVICE_MODULE_KEYS, type ServiceModuleId } from '../apiKeys/types';

export interface ServiceConfig {
  turnstile: { on: boolean; siteKey: string | null };
  posthog: { on: boolean; token: string | null; region: 'us' | 'eu' };
  realtime: { on: boolean };
  webAnalytics: { on: boolean; token: string | null };
}

export const SERVICES_OFF: ServiceConfig = { turnstile: { on: false, siteKey: null }, posthog: { on: false, token: null, region: 'us' }, realtime: { on: false }, webAnalytics: { on: false, token: null } };

/**
 * Cloudflare's documented test site key: it always passes and shows a "testing only" widget. The preview uses it so the
 * check can be seen; the real site only ever uses the key saved in Admin, API keys.
 */
export const TURNSTILE_TEST_SITE_KEY = '1x00000000000000000000AA';

const SITE_KEY = /^(0x|1x|2x|3x)[A-Za-z0-9_-]{16,80}$/;
const TOKEN = /^phc_[A-Za-z0-9]{20,100}$/;
const BEACON = /^[A-Za-z0-9]{16,64}$/;

/** Only well-formed values get through; anything else counts as off. */
export function toServiceConfig(raw: unknown): ServiceConfig {
  const r = (raw ?? {}) as { turnstile?: { on?: unknown; siteKey?: unknown }; posthog?: { on?: unknown; token?: unknown; region?: unknown }; realtime?: { on?: unknown }; webAnalytics?: { on?: unknown; token?: unknown } };
  const beacon = typeof r.webAnalytics?.token === 'string' && BEACON.test(r.webAnalytics.token) ? r.webAnalytics.token : null;
  const siteKey = typeof r.turnstile?.siteKey === 'string' && SITE_KEY.test(r.turnstile.siteKey) ? r.turnstile.siteKey : null;
  const token = typeof r.posthog?.token === 'string' && TOKEN.test(r.posthog.token) ? r.posthog.token : null;
  return {
    turnstile: { on: r.turnstile?.on === true && siteKey !== null, siteKey },
    posthog: { on: r.posthog?.on === true && token !== null, token, region: r.posthog?.region === 'eu' ? 'eu' : 'us' },
    realtime: { on: r.realtime?.on === true },
    webAnalytics: { on: r.webAnalytics?.on === true && beacon !== null, token: beacon },
  };
}

const demoReady = (id: ServiceModuleId) => adminStore.isModuleOn(id) && SERVICE_MODULE_KEYS[id].every((n) => demoSavedKeyNames().includes(n));

let cached: ServiceConfig = SERVICES_OFF;

/**
 * Grouped menu (code check M2): on the live site the services come from the server's config, not the module switches,
 * so a service whose group is switched off (Sign-in & safety: Turnstile; Outreach & analytics: PostHog, Web Analytics;
 * Meetups: Realtime video) is turned off here too. Nothing changes while Grouped menu is off.
 */
export function withGroups(config: ServiceConfig): ServiceConfig {
  const allows = (id: CommunityModuleId) => adminStore.groupAllows(id);
  return {
    turnstile: allows('turnstile') ? config.turnstile : { on: false, siteKey: null },
    posthog: allows('posthog') ? config.posthog : { ...config.posthog, on: false },
    realtime: allows('realtime_video') ? config.realtime : { on: false },
    webAnalytics: allows('web_analytics') ? config.webAnalytics : { ...config.webAnalytics, on: false },
  };
}

/** The last answer, for code that can't wait (the sign-in calls read Turnstile's state from here). */
export const currentServiceConfig = (): ServiceConfig => cached;

export async function loadServiceConfig(): Promise<ServiceConfig> {
  if (BACKEND !== 'supabase' && BACKEND !== 'cloudflare') {
    // The preview never loads PostHog (it has no real token) and its Realtime is a demo.
    cached = { turnstile: { on: demoReady('turnstile'), siteKey: demoReady('turnstile') ? TURNSTILE_TEST_SITE_KEY : null }, posthog: { on: false, token: null, region: 'us' }, realtime: { on: demoReady('realtime_video') }, webAnalytics: { on: false, token: null } };
    return cached;
  }
  const { data, error } = BACKEND === 'cloudflare' ? await serviceConfigFromDataService() : await supabase().rpc('service_config');
  // Cloudflare: one failed re-read keeps the last answer, or the "I'm human" check would vanish while it is still asked for.
  if (error && BACKEND === 'cloudflare') return cached;
  const served = error ? SERVICES_OFF : toServiceConfig(data);
  cached = withGroups(served);
  // The data service asks for the check whatever the menu's groups say, so there its answer alone decides.
  if (BACKEND === 'cloudflare') cached = { ...cached, turnstile: served.turnstile };
  return cached;
}
