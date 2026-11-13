/**
 * "Check connection" in Admin, API keys (the check-integration Edge Function): one harmless read per service, and what
 * its answer means in plain words. No keys are written, nothing is sent to members, and a value is never echoed.
 *   anthropic          the Claude API's model list (the function uses the official SDK: models.list)
 *   cloudflare_stream  the account's Stream signing keys (metadata only), which also confirms the signing key ID
 *   resend             the account's sending domains, which also confirms the sender's domain is verified
 *   agora              no simple read exists, so only the saved values' shape is checked
 * Plain TypeScript, so the app's test runner checks it with fakes.
 */
import { readAgoraConfig } from './agora.ts';
import { readResendConfig } from './email.ts';
import type { EnvReader, KeyService } from './keys.ts';
import { readStreamConfig } from './stream.ts';

export interface CheckResult { ok: boolean; message: string }

export const CHECKABLE: readonly KeyService[] = ['anthropic', 'cloudflare_stream', 'agora', 'resend'];

export function isCheckable(v: unknown): v is KeyService {
  return typeof v === 'string' && (CHECKABLE as readonly string[]).includes(v);
}

/** What's missing before a check can run, or null when everything a service needs is there. */
export function missingForCheck(service: KeyService, keys: EnvReader): CheckResult | null {
  if (service === 'anthropic') return keys('ANTHROPIC_API_KEY') ? null : { ok: false, message: 'No Claude API key is saved here or set as a server secret.' };
  if (service === 'cloudflare_stream') return readStreamConfig(keys) ? null : { ok: false, message: 'Some Cloudflare Stream values are missing or look wrong: all five are needed.' };
  if (service === 'resend') return readResendConfig(keys) ? null : { ok: false, message: 'The Resend API key and the sender (EMAIL_FROM) are both needed.' };
  return readAgoraConfig(keys) ? null : { ok: false, message: 'The Agora App ID and App Certificate are both needed, 32 letters and digits each.' };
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

// Claude API -------------------------------------------------------------------------------------------------------------

/** What the SDK's models.list answer (or its error's status) means. */
export function describeAnthropicCheck(outcome: { ok: true } | { ok: false; status?: number }): CheckResult {
  if (outcome.ok) return { ok: true, message: 'The Claude API accepted the key.' };
  if (outcome.status === 401) return { ok: false, message: 'The Claude API turned the key down.' };
  if (outcome.status === 403) return { ok: false, message: 'The key works but isn’t allowed to read models. Check its permissions in the Claude Console.' };
  return { ok: false, message: `The Claude API didn’t answer as expected${outcome.status ? ` (${outcome.status})` : ''}. Try again.` };
}
