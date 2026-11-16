/**
 * "Check connection" in Admin, API keys (the check-integration Edge Function): one harmless read per service, and what
 * its answer means in plain words. No keys are written, nothing is sent to members, and a value is never echoed.
 *   anthropic          the Claude API's model list (the function uses the official SDK: models.list)
 *   openai             OpenAI's model list (used when picked as the AI provider)
 *   gemini             Google Gemini's model list (used when picked as the AI provider)
 *   cloudflare_stream  the account's Stream signing keys (metadata only), which also confirms the signing key ID
 *   resend             the account's sending domains, which also confirms the sender's domain is verified
 *   agora              no simple read exists, so only the saved values' shape is checked
 *   zoom               the same: the Video SDK and Meeting SDK credentials have no harmless read, so only their shape
 *   tmdb               TMDB's configuration, a harmless read
 *   turnstile          Cloudflare's siteverify with a made-up token: a good secret gets the token refused, a bad one is named
 *   cloudflare_realtime a new, unused Realtime session (it expires by itself)
 *   posthog, cloudflare_web_analytics  public values with no harmless read, so only their shape is checked
 * Plain TypeScript, so the app's test runner checks it with fakes.
 */
import { readAgoraConfig } from './agora.ts';
import { readResendConfig } from './email.ts';
import type { EnvReader, KeyService } from './keys.ts';
import { readStreamConfig } from './stream.ts';
import { readZoomMeetingConfig, readZoomVideoConfig } from './zoom.ts';
import { readTmdbKey } from './tmdb.ts';
import { readTurnstileSecret } from './turnstile.ts';
import { readRealtimeConfig } from './realtime.ts';

export interface CheckResult { ok: boolean; message: string }

export const CHECKABLE: readonly KeyService[] = ['anthropic', 'openai', 'gemini', 'cloudflare_stream', 'agora', 'zoom', 'resend', 'tmdb', 'turnstile', 'posthog', 'cloudflare_realtime', 'cloudflare_web_analytics'];

export function isCheckable(v: unknown): v is KeyService {
  return typeof v === 'string' && (CHECKABLE as readonly string[]).includes(v);
}

/** What's missing before a check can run, or null when everything a service needs is there. */
export function missingForCheck(service: KeyService, keys: EnvReader): CheckResult | null {
  if (service === 'anthropic') return keys('ANTHROPIC_API_KEY') ? null : { ok: false, message: 'No Claude API key is saved here or set as a server secret.' };
  if (service === 'openai') return keys('OPENAI_API_KEY') ? null : { ok: false, message: 'No OpenAI API key is saved here or set as a server secret.' };
  if (service === 'gemini') return keys('GEMINI_API_KEY') ? null : { ok: false, message: 'No Gemini API key is saved here or set as a server secret.' };
  if (service === 'cloudflare_stream') return readStreamConfig(keys) ? null : { ok: false, message: 'Some Cloudflare Stream values are missing or look wrong: all five are needed.' };
  if (service === 'resend') return readResendConfig(keys) ? null : { ok: false, message: 'The Resend API key and the sender (EMAIL_FROM) are both needed.' };
  if (service === 'tmdb') return readTmdbKey(keys) ? null : { ok: false, message: 'No TMDB API key or read access token is saved here or set as a server secret.' };
  if (service === 'zoom') return readZoomVideoConfig(keys) || readZoomMeetingConfig(keys) ? null : { ok: false, message: 'Save a Zoom Video SDK key and secret, a Meeting SDK client ID and secret, or both.' };
  if (service === 'turnstile') return readTurnstileSecret(keys) ? null : { ok: false, message: 'No Turnstile secret key is saved here or set as a server secret.' };
  if (service === 'cloudflare_realtime') return readRealtimeConfig(keys) ? null : { ok: false, message: 'The Realtime app ID and app secret are both needed.' };
  if (service === 'posthog' || service === 'cloudflare_web_analytics') return null;
  return readAgoraConfig(keys) ? null : { ok: false, message: 'The Agora App ID and App Certificate are both needed, 32 letters and digits each.' };
}

const POSTHOG_TOKEN = /^phc_[A-Za-z0-9]{20,100}$/;
const BEACON_TOKEN = /^[A-Za-z0-9]{16,64}$/;

/** PostHog's project token and Web Analytics' site token are public and have no harmless read: their shape is the check. */
export function publicTokenCheck(service: 'posthog' | 'cloudflare_web_analytics', keys: EnvReader): CheckResult {
  if (service === 'posthog') {
    const token = keys('POSTHOG_PROJECT_TOKEN');
    if (!token || !POSTHOG_TOKEN.test(token)) return { ok: false, message: 'No PostHog project token (it starts with phc_) is saved.' };
    const region = keys('POSTHOG_REGION') ?? 'us';
    return { ok: true, message: `The project token looks right (${region === 'eu' ? 'EU' : 'US'} region). Visits show in PostHog a minute after the module is on.` };
  }
  const token = keys('CLOUDFLARE_WEB_ANALYTICS_TOKEN');
  return token && BEACON_TOKEN.test(token)
    ? { ok: true, message: 'The site token looks right. Visits show in Cloudflare’s Web Analytics a few minutes after the module is on.' }
    : { ok: false, message: 'No Web Analytics site token is saved.' };
}

/** Zoom has no harmless read for SDK credentials, so its check is the values' shape. */
export function zoomCheck(keys: EnvReader): CheckResult {
  const video = Boolean(readZoomVideoConfig(keys));
  const meeting = Boolean(readZoomMeetingConfig(keys));
  if (!video && !meeting) return { ok: false, message: 'Save a Zoom Video SDK key and secret, a Meeting SDK client ID and secret, or both.' };
  const parts = [video ? 'the Video SDK pair (camera Live and Meetings)' : null, meeting ? 'the Meeting SDK pair (Zoom meeting links in the page)' : null].filter(Boolean).join(' and ');
  return { ok: true, message: `The shape of ${parts} looks right. Zoom can’t be asked without starting a session, so the first session is the real test.` };
}

/** Agora has no harmless read, so its check is the values' shape. */
export function agoraCheck(keys: EnvReader): CheckResult {
  return readAgoraConfig(keys)
    ? { ok: true, message: 'Both Agora values look right. Agora can’t be asked without starting a session, so the first camera session is the real test.' }
    : { ok: false, message: 'The Agora App ID and App Certificate are both needed, 32 letters and digits each.' };
}

// Cloudflare Stream ------------------------------------------------------------------------------------------------------

export function cloudflareCheckRequest(keys: EnvReader): { url: string; init: RequestInit } | null {
  const config = readStreamConfig(keys);
  if (!config) return null;
  return {
    url: `https://api.cloudflare.com/client/v4/accounts/${config.accountId}/stream/keys`,
    init: { method: 'GET', headers: { Authorization: `Bearer ${config.apiToken}` } },
  };
}

export function describeCloudflareCheck(status: number, body: unknown, keyId: string | undefined): CheckResult {
  const b = body as { success?: boolean; result?: { id?: unknown }[] } | null;
  if (status === 401 || status === 403) return { ok: false, message: 'Cloudflare turned the API token down. It needs "Stream: Edit" on this account.' };
  if (status === 404) return { ok: false, message: 'Cloudflare doesn’t know that account ID.' };
  if (status !== 200 || !b?.success || !Array.isArray(b.result)) return { ok: false, message: `Cloudflare didn’t answer as expected (${status}). Try again.` };
  if (!b.result.some((k) => k?.id === keyId)) return { ok: false, message: 'The token works, but the signing key ID isn’t one of this account’s Stream signing keys.' };
  return { ok: true, message: 'Cloudflare Stream accepted the token and the signing key is there.' };
}

// Resend -----------------------------------------------------------------------------------------------------------------

export function resendCheckRequest(keys: EnvReader): { url: string; init: RequestInit } | null {
  const config = readResendConfig(keys);
  if (!config) return null;
  return { url: 'https://api.resend.com/domains', init: { method: 'GET', headers: { Authorization: `Bearer ${config.apiKey}` } } };
}

const senderDomain = (from: string) => from.match(/@([A-Za-z0-9.-]+)>?\s*$/)?.[1]?.toLowerCase() ?? '';

export function describeResendCheck(status: number, body: unknown, from: string | undefined): CheckResult {
  const b = body as { name?: string; data?: { name?: unknown; status?: unknown }[] } | null;
  if (status === 401 && b?.name === 'restricted_api_key') {
    return { ok: true, message: 'Resend accepted the key. It can only send email, so the sender’s domain couldn’t be checked from here.' };
  }
  if (status === 401 || status === 403) return { ok: false, message: 'Resend turned the API key down.' };
  if (status !== 200 || !Array.isArray(b?.data)) return { ok: false, message: `Resend didn’t answer as expected (${status}). Try again.` };
  const domain = senderDomain(from ?? '');
  const match = b.data.find((d) => typeof d?.name === 'string' && d.name.toLowerCase() === domain);
  if (!match) return { ok: false, message: `The key works, but ${domain || 'the sender’s domain'} isn’t added in Resend yet.` };
  if (match.status !== 'verified') return { ok: false, message: `The key works, but ${domain} isn’t verified in Resend yet.` };
  return { ok: true, message: `Resend accepted the key and ${domain} is verified.` };
}

// OpenAI and Google Gemini (used when picked as the AI provider) ---------------------------------------------------------

export function openaiCheckRequest(keys: EnvReader): { url: string; init: RequestInit } | null {
  const key = keys('OPENAI_API_KEY');
  return key ? { url: 'https://api.openai.com/v1/models', init: { method: 'GET', headers: { Authorization: `Bearer ${key}` } } } : null;
}

export function geminiCheckRequest(keys: EnvReader): { url: string; init: RequestInit } | null {
  const key = keys('GEMINI_API_KEY');
  // The key goes in a header, never in the address, so it can't end up in a log of addresses.
  return key ? { url: 'https://generativelanguage.googleapis.com/v1beta/models', init: { method: 'GET', headers: { 'x-goog-api-key': key } } } : null;
}

/** What a model-list answer means, for OpenAI and Gemini alike. */
export function describeModelListCheck(service: 'openai' | 'gemini', status: number, body: unknown): CheckResult {
  const name = service === 'openai' ? 'OpenAI' : 'Google Gemini';
  const b = body as { data?: unknown; models?: unknown } | null;
  if (status === 401 || status === 403 || (service === 'gemini' && status === 400)) return { ok: false, message: `${name} turned the key down.` };
  if (status === 429) return { ok: false, message: `${name} accepted the key but says it’s over its limit or has no credit.` };
  if (status !== 200 || !Array.isArray(service === 'openai' ? b?.data : b?.models)) return { ok: false, message: `${name} didn’t answer as expected (${status}). Try again.` };
  return { ok: true, message: `${name} accepted the key. It’s used when ${name} is picked as the AI provider.` };
}

// Claude API -------------------------------------------------------------------------------------------------------------

/** What the SDK's models.list answer (or its error's status) means. */
export function describeAnthropicCheck(outcome: { ok: true } | { ok: false; status?: number }): CheckResult {
  if (outcome.ok) return { ok: true, message: 'The Claude API accepted the key.' };
  if (outcome.status === 401) return { ok: false, message: 'The Claude API turned the key down.' };
  if (outcome.status === 403) return { ok: false, message: 'The key works but isn’t allowed to read models. Check its permissions in the Claude Console.' };
  return { ok: false, message: `The Claude API didn’t answer as expected${outcome.status ? ` (${outcome.status})` : ''}. Try again.` };
}
