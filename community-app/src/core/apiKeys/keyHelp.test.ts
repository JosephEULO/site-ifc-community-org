import { describe, expect, it } from 'vitest';
import { BUILT_IN_KEYS, KEY_HELP } from '@/core/apiKeys';

// The providers' own sites only (Joey, Nov 16), checked against their docs.
const OFFICIAL = new Set(['platform.claude.com', 'platform.openai.com', 'aistudio.google.com', 'dash.cloudflare.com', 'developers.cloudflare.com',
  'console.agora.io', 'platform.zoom.us', 'marketplace.zoom.us', 'resend.com', 'www.themoviedb.org', 'app.posthog.com', 'app.brevo.com',
  'help.brevo.com', 'dashboard.onesignal.com']);

describe('help under each key box (Joey, Nov 16)', () => {
  it('covers every key the site has, with 1 to 4 short steps', () => {
    for (const k of BUILT_IN_KEYS) {
      const help = KEY_HELP[k.name];
      expect(help, k.name).toBeDefined();
      expect(help!.steps.length, k.name).toBeGreaterThanOrEqual(1);
      expect(help!.steps.length, k.name).toBeLessThanOrEqual(4);
    }
  });

  it('also has help ready for the free services and the newsletter and push keys', () => {
    for (const name of ['TURNSTILE_SITE_KEY', 'TURNSTILE_SECRET_KEY', 'POSTHOG_PROJECT_TOKEN', 'POSTHOG_REGION', 'CLOUDFLARE_REALTIME_APP_ID',
      'CLOUDFLARE_REALTIME_APP_SECRET', 'CLOUDFLARE_WEB_ANALYTICS_TOKEN', 'BREVO_API_KEY', 'BREVO_SENDER_EMAIL', 'BREVO_SENDER_NAME', 'ONESIGNAL_APP_ID', 'ONESIGNAL_API_KEY']) {
      expect(KEY_HELP[name]?.link, name).toBeDefined();
    }
  });

  it('links only to the providers’ own https pages', () => {
    for (const [name, help] of Object.entries(KEY_HELP)) {
      if (!help.link) continue;
      const url = new URL(help.link.url);
      expect(url.protocol, name).toBe('https:');
      expect(OFFICIAL.has(url.hostname), `${name}: ${url.hostname}`).toBe(true);
    }
  });
});
