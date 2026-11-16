/**
 * PostHog: product analytics and error tracking (Joey, 2026-11-16), switched on in Admin, Modules once the project token
 * is saved. Loaded only when on, so the site carries none of it otherwise. Privacy first:
 *   - no session recordings at all, so messages and DMs are never recorded;
 *   - no text from the page and no typing: autocapture keeps clicks and page views but masks every element's text and
 *     attributes, and inputs are never read;
 *   - members are known only by their profile id (no name, email or handle), visitors stay anonymous, and browsers that
 *     ask not to be tracked aren't;
 *   - addresses are sent without their query and #fragment, which can hold search words or invite codes.
 */
import type { PostHog, PostHogConfig } from 'posthog-js';
import type { ServiceConfig } from './config';

export const POSTHOG_HOSTS = { us: 'https://us.i.posthog.com', eu: 'https://eu.i.posthog.com' } as const;

/** Drops the query and #fragment from an address. */
export const withoutQuery = (url: unknown) => (typeof url === 'string' ? url.split(/[?#]/)[0] : url);

const URL_PROPS = ['$current_url', '$referrer', '$initial_current_url', '$initial_referrer', '$pathname'] as const;

/** The options the site uses: anything that could carry what members write is off. */
export function posthogOptions(region: 'us' | 'eu'): Partial<PostHogConfig> {
  return {
    api_host: POSTHOG_HOSTS[region],
    defaults: '2026-08-30',
    person_profiles: 'identified_only',
    capture_pageview: 'history_change',
    capture_pageleave: true,
    capture_exceptions: true,
    disable_session_recording: true,
    disable_surveys: true,
    mask_all_text: true,
    mask_all_element_attributes: true,
    respect_dnt: true,
    autocapture: { capture_copied_text: false },
    sanitize_properties: (props) => {
      const out = { ...props };
      for (const k of URL_PROPS) if (k in out) out[k] = withoutQuery(out[k]);
      return out;
    },
  };
}

let client: PostHog | null = null;
let startedWith: string | null = null;

/** Starts PostHog when its module is on, and stops it when switched off. Safe to call on every change. */
export async function syncAnalytics(config: ServiceConfig, memberId: string | null): Promise<void> {
  const want = config.posthog.on && config.posthog.token ? `${config.posthog.token}|${config.posthog.region}` : null;
  if (!want) {
    if (client) { client.opt_out_capturing(); client.reset(); }
    return;
  }
  if (!client || startedWith !== want) {
    const { default: posthog } = await import('posthog-js');
    posthog.init(config.posthog.token!, posthogOptions(config.posthog.region));
    client = posthog;
    startedWith = want;
  } else if (client.has_opted_out_capturing()) {
    client.opt_in_capturing();
  }
  if (memberId) { if (client.get_distinct_id() !== memberId) client.identify(memberId); }
  else if (client.get_property('$user_state') === 'identified') client.reset();
}

/** Errors the site catches itself (error boundaries), sent only while PostHog is on. */
export function reportError(error: unknown, where?: string) {
  if (!client || client.has_opted_out_capturing()) return;
  client.captureException(error instanceof Error ? error : new Error(String(error)), where ? { where } : undefined);
}
