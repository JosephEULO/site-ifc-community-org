/** The Stripe webhook address in Admin, Billing, and the one to switch back to. */
import { describe, expect, it } from 'vitest';
import { stripeWebhookUrls } from './index';

const SUPA = 'https://puajnxvcjwaptzwfbabx.supabase.co';
const WORKER = 'https://ifc-functions-staging.josepheulo72.workers.dev';

describe('stripeWebhookUrls', () => {
  it('stays on Supabase by default and offers the Worker as the other address', () => {
    expect(stripeWebhookUrls({ VITE_SUPABASE_URL: SUPA, VITE_FUNCTIONS_URL: WORKER })).toEqual({
      active: `${SUPA}/functions/v1/stripe-webhook`, fallback: `${WORKER}/stripe-webhook`, onCloudflare: false,
    });
  });
  it('points Stripe at the Worker when switched, with Supabase to switch back to', () => {
    expect(stripeWebhookUrls({ VITE_SUPABASE_URL: `${SUPA}/`, VITE_FUNCTIONS_URL: `${WORKER}/`, VITE_STRIPE_WEBHOOK_BACKEND: 'cloudflare' })).toEqual({
      active: `${WORKER}/stripe-webhook`, fallback: `${SUPA}/functions/v1/stripe-webhook`, onCloudflare: true,
    });
  });
  it('ignores the switch without an https Worker address', () => {
    expect(stripeWebhookUrls({ VITE_SUPABASE_URL: SUPA, VITE_STRIPE_WEBHOOK_BACKEND: 'cloudflare' })).toEqual({
      active: `${SUPA}/functions/v1/stripe-webhook`, fallback: null, onCloudflare: false,
    });
  });
});
