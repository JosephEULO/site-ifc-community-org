/** The free services in the browser: what service_config may switch on, PostHog's privacy options, the Web Analytics beacon and the Turnstile token map. */
import { describe, expect, it } from 'vitest';
import { posthogOptions, withoutQuery } from './analytics';
import { SERVICES_OFF, toServiceConfig } from './config';
import { HUMAN_CHECK_FIRST, humanPassValid, isHumanCheckError, registerHumanReset, setHumanPass, setHumanToken, takeHumanToken } from './turnstile';
import { BEACON_SRC, syncWebAnalytics } from './webAnalytics';

const PHC = 'phc_' + 'a'.repeat(30);
const WA = 'f'.repeat(32);

describe('service_config in the browser', () => {
  it('turns on only what is on and well formed', () => {
    const c = toServiceConfig({ turnstile: { on: true, siteKey: '0x4AAAAAAAAAAAAAAAAAAAAA' }, posthog: { on: true, token: PHC, region: 'eu' }, realtime: { on: true }, webAnalytics: { on: true, token: WA } });
    expect(c.turnstile).toEqual({ on: true, siteKey: '0x4AAAAAAAAAAAAAAAAAAAAA' });
    expect(c.posthog).toEqual({ on: true, token: PHC, region: 'eu' });
    expect(c.realtime.on).toBe(true);
    expect(c.webAnalytics).toEqual({ on: true, token: WA });
  });

  it('counts junk and missing values as off', () => {
    expect(toServiceConfig(null)).toEqual(SERVICES_OFF);
    const c = toServiceConfig({ turnstile: { on: true, siteKey: '<script>' }, posthog: { on: true, token: 'nope' }, webAnalytics: { on: true, token: '"x"' } });
    expect(c.turnstile.on).toBe(false);
    expect(c.posthog.on).toBe(false);
    expect(c.webAnalytics.on).toBe(false);
  });
});

describe('PostHog privacy', () => {
  it('records nothing members write', () => {
    const o = posthogOptions('us');
    expect(o.api_host).toBe('https://us.i.posthog.com');
    expect(o.disable_session_recording).toBe(true);
    expect(o.mask_all_text).toBe(true);
    expect(o.mask_all_element_attributes).toBe(true);
    expect(o.respect_dnt).toBe(true);
    expect(o.person_profiles).toBe('identified_only');
    expect(o.autocapture).toEqual({ capture_copied_text: false });
    expect(posthogOptions('eu').api_host).toBe('https://eu.i.posthog.com');
  });

  it('sends addresses without their query or fragment', () => {
    expect(withoutQuery('https://x.dev/join?code=SECRET#top')).toBe('https://x.dev/join');
    const clean = posthogOptions('us').sanitize_properties!({ $current_url: 'https://x.dev/a?q=1', other: 'kept?x' }, '$pageview');
    expect(clean.$current_url).toBe('https://x.dev/a');
    expect(clean.other).toBe('kept?x');
  });
});

describe('Cloudflare Web Analytics beacon', () => {
  const on = { ...SERVICES_OFF, webAnalytics: { on: true, token: WA } };
  const beacons = () => document.querySelectorAll(`script[src="${BEACON_SRC}"]`);

  it('adds one beacon with the token, and removes it when switched off', () => {
    syncWebAnalytics(on);
    syncWebAnalytics(on);
    expect(beacons()).toHaveLength(1);
    expect(JSON.parse(beacons()[0]!.getAttribute('data-cf-beacon')!)).toEqual({ token: WA, spa: true });
    syncWebAnalytics(SERVICES_OFF);
    expect(beacons()).toHaveLength(0);
  });

  it('swaps the beacon when the token changes', () => {
    syncWebAnalytics(on);
    syncWebAnalytics({ ...on, webAnalytics: { on: true, token: 'b'.repeat(32) } });
    expect(beacons()).toHaveLength(1);
    expect(beacons()[0]!.getAttribute('data-cf-beacon')).toContain('bbbb');
    syncWebAnalytics(SERVICES_OFF);
  });
});

describe('Turnstile tokens in the browser', () => {
  it('uses each token once and resets the check', () => {
    let resets = 0;
    registerHumanReset('signin', () => { resets += 1; });
    setHumanToken('signin', 'tok-1');
    expect(takeHumanToken('signin')).toBe('tok-1');
    expect(takeHumanToken('signin')).toBeNull();
    expect(resets).toBe(1);
    expect(takeHumanToken('post')).toBeNull();
    registerHumanReset('signin', null);
  });

  it('knows a valid human pass and the database’s refusal', () => {
    setHumanPass(new Date(Date.now() + 10 * 60_000).toISOString());
    expect(humanPassValid()).toBe(true);
    setHumanPass(new Date(Date.now() + 30_000).toISOString());
    expect(humanPassValid()).toBe(false);
    setHumanPass(null);
    expect(isHumanCheckError('human_check_needed: Finish the quick check')).toBe(true);
    expect(isHumanCheckError('other')).toBe(false);
    expect(HUMAN_CHECK_FIRST).toMatch(/human/);
  });
});
