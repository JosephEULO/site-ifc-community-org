/**
 * API keys in Admin (Super Admin only; Joey, 2026-11-13). Values are kept encrypted on the server (Supabase Vault);
 * the browser only ever sees a key's last 4 characters. OpenAI and Gemini keys are used only when picked as the AI provider. The same rules as the database
 * (supabase/migrations/20261113150000_api_keys.sql). Stripe's keys stay in Admin, Billing.
 */
export type KeyService = 'anthropic' | 'openai' | 'gemini' | 'cloudflare_stream' | 'agora' | 'zoom' | 'resend' | 'tmdb';

export interface BuiltInKey {
  name: string;
  service: KeyService;
  label: string;
  help: string;
  pattern: RegExp;
  problem: string;
  /** Not a secret as such (for example the sender address), but kept the same way. */
  optional?: boolean;
}

/** Where each service's keys are made, from the provider's own docs (checked 2026-11-14). Every page needs signing in. */
export interface KeyLink { label: string; url: string }

export const SERVICES: { id: KeyService; label: string; about: string; links: KeyLink[] }[] = [
  { id: 'anthropic', label: 'Claude API (Anthropic)', about: 'The AI community guide and the support helper. Create a key in the Claude Console, with a monthly spend limit.',
    links: [{ label: 'Claude Console: API keys', url: 'https://platform.claude.com/settings/keys' }] },
  { id: 'openai', label: 'OpenAI', about: 'Used only if you pick it as the AI provider in Admin, AI guide.',
    links: [{ label: 'OpenAI platform: API keys', url: 'https://platform.openai.com/api-keys' }] },
  { id: 'gemini', label: 'Google Gemini', about: 'Used only if you pick it as the AI provider in Admin, AI guide.',
    links: [{ label: 'Google AI Studio: API keys', url: 'https://aistudio.google.com/apikey' }] },
  { id: 'cloudflare_stream', label: 'Cloudflare Stream', about: 'Your videos and camera Live (the default provider). All five values are needed. The customer code is the part after customer- in a video’s manifest address (Stream, Videos, a video’s Settings).',
    links: [
      { label: 'Cloudflare: API tokens', url: 'https://dash.cloudflare.com/profile/api-tokens/' },
      { label: 'Cloudflare: find your account ID', url: 'https://developers.cloudflare.com/fundamentals/account/find-account-and-zone-ids/' },
      { label: 'Cloudflare Stream: videos (for the customer code)', url: 'https://dash.cloudflare.com/?to=/:account/stream/videos' },
      { label: 'How to make a Stream signing key', url: 'https://developers.cloudflare.com/stream/viewing-videos/securing-your-stream/' },
    ] },
  { id: 'agora', label: 'Agora', about: 'Camera Live, if you switch to Agora in Admin, Live.',
    links: [{ label: 'Agora Console: projects', url: 'https://console.agora.io/v2/project-management' }] },
  { id: 'zoom', label: 'Zoom', about: 'Video SDK: camera Live (if you switch to Zoom in Admin, Live) and Meetings. Meeting SDK: Zoom meeting links shown in the page, which isn’t added yet; its keys can wait.',
    links: [
      { label: 'Zoom Platform Studio (Video SDK)', url: 'https://platform.zoom.us/' },
      { label: 'Zoom App Marketplace (Meeting SDK)', url: 'https://marketplace.zoom.us/' },
    ] },
  { id: 'resend', label: 'Resend', about: 'Every email the site sends. The sender must be on a domain verified in Resend.',
    links: [{ label: 'Resend: API keys', url: 'https://resend.com/api-keys' }, { label: 'Resend: domains', url: 'https://resend.com/domains' }] },
  { id: 'tmdb', label: 'TMDB (The Movie Database)', about: 'Lets members import their film and TV credits from their IMDb link. Until a key is saved, the import button stays hidden. TMDB’s free API is for non-commercial use: check its commercial terms before paid tiers turn on.',
    links: [{ label: 'TMDB: API settings', url: 'https://www.themoviedb.org/settings/api' }, { label: 'TMDB API terms', url: 'https://www.themoviedb.org/api-terms-of-use' }] },
];

/** Stripe's pages, shown in Admin, Billing and on its card in API keys. */
export const STRIPE_LINKS: KeyLink[] = [
  { label: 'Stripe: API keys', url: 'https://dashboard.stripe.com/apikeys' },
  { label: 'Stripe: webhooks', url: 'https://dashboard.stripe.com/webhooks' },
];

export const BUILT_IN_KEYS: BuiltInKey[] = [
  { name: 'ANTHROPIC_API_KEY', service: 'anthropic', label: 'API key', help: 'Starts with sk-ant-.', pattern: /^sk-ant-[A-Za-z0-9_-]{20,250}$/, problem: 'A Claude API key starts with sk-ant-.' },
  { name: 'OPENAI_API_KEY', service: 'openai', label: 'API key', help: 'Starts with sk-. Create one in the OpenAI platform, with a spend limit.', pattern: /^sk-[A-Za-z0-9_-]{20,250}$/, problem: 'An OpenAI API key starts with sk-.' },
  { name: 'GEMINI_API_KEY', service: 'gemini', label: 'API key', help: 'Starts with AIza (39 characters). Create one in Google AI Studio.', pattern: /^AIza[0-9A-Za-z_-]{35}$/, problem: 'A Gemini API key starts with AIza and is 39 characters long.' },
  { name: 'CLOUDFLARE_ACCOUNT_ID', service: 'cloudflare_stream', label: 'Account ID', help: '32 letters and digits, on the Cloudflare dashboard’s overview.', pattern: /^[a-f0-9]{32}$/, problem: 'The Cloudflare account ID is 32 letters and digits (a to f, 0 to 9).' },
  { name: 'CLOUDFLARE_STREAM_API_TOKEN', service: 'cloudflare_stream', label: 'API token', help: 'A token with “Stream: Edit” only.', pattern: /^[A-Za-z0-9_-]{30,200}$/, problem: 'Paste the Stream API token as Cloudflare shows it.' },
  { name: 'CLOUDFLARE_STREAM_KEY_ID', service: 'cloudflare_stream', label: 'Signing key ID', help: 'From a Stream signing key you create.', pattern: /^[a-f0-9]{32}$/, problem: 'The signing key ID is 32 letters and digits (a to f, 0 to 9).' },
  { name: 'CLOUDFLARE_STREAM_KEY_JWK', service: 'cloudflare_stream', label: 'Signing key (jwk)', help: 'The long “jwk” value of the same signing key.', pattern: /^[A-Za-z0-9+/=]{100,}$/, problem: 'Paste the signing key’s “jwk” value (a long base64 text).' },
  { name: 'CLOUDFLARE_STREAM_CUSTOMER_CODE', service: 'cloudflare_stream', label: 'Customer code', help: 'The part after customer- in Stream’s playback addresses.', pattern: /^[a-z0-9]{6,64}$/, problem: 'The customer code is the part after customer- in Stream’s playback addresses.' },
  { name: 'AGORA_APP_ID', service: 'agora', label: 'App ID', help: '32 letters and digits, from the Agora project.', pattern: /^[0-9a-fA-F]{32}$/, problem: 'The Agora App ID is 32 letters and digits.' },
  { name: 'AGORA_APP_CERTIFICATE', service: 'agora', label: 'App Certificate', help: 'The project’s primary certificate.', pattern: /^[0-9a-fA-F]{32}$/, problem: 'The Agora App Certificate is 32 letters and digits.' },
  { name: 'ZOOM_VIDEO_SDK_KEY', service: 'zoom', label: 'Video SDK key', help: 'From a Zoom Video SDK app (Zoom’s developer site).', pattern: /^[A-Za-z0-9_-]{16,64}$/, problem: 'The Zoom Video SDK key is 16 to 64 letters and digits, from the Video SDK app.' },
  { name: 'ZOOM_VIDEO_SDK_SECRET', service: 'zoom', label: 'Video SDK secret', help: 'The same Video SDK app’s secret.', pattern: /^[A-Za-z0-9_-]{24,128}$/, problem: 'The Zoom Video SDK secret is 24 to 128 letters and digits, from the Video SDK app.' },
  { name: 'ZOOM_MEETING_SDK_KEY', service: 'zoom', label: 'Meeting SDK client ID (optional)', help: 'From a Zoom Meeting SDK app. Only for Zoom meeting links shown in the page.', pattern: /^[A-Za-z0-9_-]{16,64}$/, problem: 'The Zoom Meeting SDK client ID is 16 to 64 letters and digits, from the Meeting SDK app.', optional: true },
  { name: 'ZOOM_MEETING_SDK_SECRET', service: 'zoom', label: 'Meeting SDK client secret (optional)', help: 'The same Meeting SDK app’s secret.', pattern: /^[A-Za-z0-9_-]{24,128}$/, problem: 'The Zoom Meeting SDK client secret is 24 to 128 letters and digits, from the Meeting SDK app.', optional: true },
  { name: 'RESEND_API_KEY', service: 'resend', label: 'API key', help: 'Starts with re_.', pattern: /^re_[A-Za-z0-9_]{10,200}$/, problem: 'A Resend API key starts with re_.' },
  { name: 'EMAIL_FROM', service: 'resend', label: 'Sender', help: 'Like Indie Film Lab <lab@theindiefilmcollective.org>.', pattern: /^([^<>@]{1,80} <)?[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}>?$/, problem: 'Write the sender like Indie Film Lab <lab@theindiefilmcollective.org>.' },
  { name: 'TMDB_API_KEY', service: 'tmdb', label: 'API key or read access token', help: 'In your TMDB account settings, under API: the API key (32 letters and digits) or the API read access token (starts with eyJ).', pattern: /^([a-f0-9]{32}|eyJ[A-Za-z0-9._-]{100,})$/, problem: 'Paste the TMDB API key (32 letters and digits) or the API read access token (it starts with eyJ).' },
  { name: 'EMAIL_REPLY_TO', service: 'resend', label: 'Reply-to (optional)', help: 'One email address.', pattern: /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/, problem: 'The reply-to is one email address.', optional: true },
];

export interface SavedKey { name: string; service: KeyService | 'custom'; hint: string | null; updatedAt: string }
export interface IntegrationCheck { checkedAt: string; ok: boolean; message: string }
export interface ApiKeysStatus { keys: SavedKey[]; checks: Partial<Record<KeyService, IntegrationCheck>> }

export const CUSTOM_NAME = /^[A-Z][A-Z0-9_]{1,63}$/;

export function customNameProblem(name: string): string | null {
  const n = name.trim().toUpperCase();
  if (!CUSTOM_NAME.test(n)) return 'Name the key in capitals, digits and underscores, like MY_TOOL_API_KEY.';
  if (BUILT_IN_KEYS.some((k) => k.name === n) || /^(SUPABASE_|SB_|STRIPE_)/.test(n) || n === 'APP_ORIGIN' || n === 'DENO_DEPLOYMENT_ID') return 'That name is taken: choose another name for a custom key.';
  return null;
}

export function keyValueProblem(name: string, value: string): string | null {
  const v = value.trim();
  if (!v) return 'Paste the key.';
  if (v.length > 10000 || /[\u0000-\u001f\u007f]/.test(v)) return 'That key can’t be saved: it’s too long or has line breaks in it.';
  const rule = BUILT_IN_KEYS.find((k) => k.name === name);
  return rule && !rule.pattern.test(v) ? rule.problem : null;
}

/** The last 4 characters, or nothing for a value too short to show any of it (as the database does). */
export const hintOf = (value: string): string | null => (value.trim().length >= 12 ? value.trim().slice(-4) : null);

// The AI provider (Joey, 2026-11-13: "Make them selectable") ------------------------------------------------------------

/** Which AI writes for the guide and the support helper: one setting for both. */
export type AiProviderId = 'anthropic' | 'gemini' | 'openai';

export const AI_PROVIDERS: { id: AiProviderId; label: string; keyName: string; modelPattern: RegExp; modelProblem: string; modelHint: string }[] = [
  { id: 'anthropic', label: 'Claude (Anthropic, default)', keyName: 'ANTHROPIC_API_KEY', modelPattern: /^claude-[a-z0-9.-]{3,60}$/, modelProblem: 'A Claude model name starts with claude-, like claude-haiku-5-5.', modelHint: 'Default claude-haiku-5-5.' },
  { id: 'gemini', label: 'Google Gemini', keyName: 'GEMINI_API_KEY', modelPattern: /^gemini-[a-z0-9.-]{3,60}$/, modelProblem: 'A Gemini model name starts with gemini-, like gemini-3.1-flash-lite.', modelHint: 'Default gemini-3.1-flash-lite (a small, low-cost model).' },
  { id: 'openai', label: 'OpenAI', keyName: 'OPENAI_API_KEY', modelPattern: /^(gpt-|o[0-9])[a-z0-9.-]{1,60}$/, modelProblem: 'An OpenAI model name starts with gpt- (or o and a digit), like gpt-5.4-mini.', modelHint: 'Default gpt-5.4-mini (a small, low-cost model).' },
];

export interface AiSettings {
  provider: AiProviderId;
  anthropicModel: string; geminiModel: string; openaiModel: string;
  /** US dollars per million tokens, input and output, for the model picked: estimates from each price list on 2026-11-13. */
  anthropicInputPrice: number; anthropicOutputPrice: number;
  geminiInputPrice: number; geminiOutputPrice: number;
  openaiInputPrice: number; openaiOutputPrice: number;
}

export interface AiSettingsStatus { settings: AiSettings; spendThisMonth: number; monthlySpendLimitUsd: number; keysSaved: string[] }

export const DEFAULT_AI_SETTINGS: AiSettings = {
  provider: 'anthropic',
  anthropicModel: 'claude-haiku-5-5', geminiModel: 'gemini-3.1-flash-lite', openaiModel: 'gpt-5.4-mini',
  anthropicInputPrice: 0.1, anthropicOutputPrice: 0.5,
  geminiInputPrice: 0.25, geminiOutputPrice: 1.5,
  openaiInputPrice: 0.75, openaiOutputPrice: 4.5,
};

export function aiSettingsProblems(s: AiSettings): string[] {
  const out: string[] = [];
  for (const p of AI_PROVIDERS) {
    const model = s[`${p.id}Model` as const];
    if (!p.modelPattern.test(model)) out.push(p.modelProblem);
    for (const k of [`${p.id}InputPrice`, `${p.id}OutputPrice`] as const) {
      if (!Number.isFinite(s[k]) || s[k] < 0 || s[k] > 1000) { out.push('Prices are US dollars per million tokens, from 0 to 1,000.'); break; }
    }
  }
  return [...new Set(out)];
}
