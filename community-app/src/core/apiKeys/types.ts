/**
 * API keys in Admin (Super Admin only; Joey, 2026-11-13). Values are kept encrypted on the server (Supabase Vault);
 * the browser only ever sees a key's last 4 characters. OpenAI and Gemini keys are used only when picked as the AI provider. The same rules as the database
 * (supabase/migrations/20261113150000_api_keys.sql). Stripe's keys stay in Admin, Billing.
 */
import { t } from '@/core/i18n';
export type KeyService = 'anthropic' | 'openai' | 'gemini' | 'cloudflare_stream' | 'agora' | 'zoom' | 'resend' | 'tmdb' | 'turnstile' | 'posthog' | 'cloudflare_realtime' | 'cloudflare_web_analytics' | 'brevo' | 'onesignal';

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

/** Where each service's keys are made, from the provider's own docs (checked 2026-11-14; Agora 2026-11-16). Every page needs signing in. */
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
    links: [{ label: 'Agora Console', url: 'https://console.agora.io/' }] },
  { id: 'zoom', label: 'Zoom', about: 'Video SDK: camera Live (if you switch to Zoom in Admin, Live) and Meetings. Meeting SDK: Zoom meeting links shown in the page, which isn’t added yet; its keys can wait.',
    links: [
      { label: 'Zoom Platform Studio (Video SDK)', url: 'https://platform.zoom.us/' },
      { label: 'Zoom App Marketplace (Meeting SDK)', url: 'https://marketplace.zoom.us/' },
    ] },
  { id: 'resend', label: 'Resend', about: 'Every email the site sends. The sender must be on a domain verified in Resend.',
    links: [{ label: 'Resend: API keys', url: 'https://resend.com/api-keys' }, { label: 'Resend: domains', url: 'https://resend.com/domains' }] },
  { id: 'tmdb', label: 'TMDB (The Movie Database)', about: 'Lets members import their film and TV credits from their IMDb link. Until a key is saved, the import button stays hidden. TMDB’s free API is for non-commercial use: check its commercial terms before paid tiers turn on.',
    links: [{ label: 'TMDB: API settings', url: 'https://www.themoviedb.org/settings/api' }, { label: 'TMDB API terms', url: 'https://www.themoviedb.org/api-terms-of-use' }] },
  // Free services as modules (Joey, 2026-11-16). Each module in Admin, Modules switches on once its keys are saved here.
  { id: 'turnstile', label: 'Cloudflare Turnstile', about: 'The quiet “I’m human” check on sign-up, sign-in, password reset, new posts and comments. Free. Make a widget for your site address (e.g. community.theindiefilmcollective.org) and localhost in Managed mode, save both keys, then switch Turnstile on in Admin, Modules. Last, put the same secret key in Supabase (Authentication, Attack Protection, Enable CAPTCHA protection, Cloudflare Turnstile).',
    links: [{ label: 'Cloudflare: Turnstile widgets', url: 'https://dash.cloudflare.com/?to=/:account/turnstile' }, { label: 'Supabase: CAPTCHA protection', url: 'https://supabase.com/docs/guides/auth/auth-captcha' }] },
  { id: 'posthog', label: 'PostHog', about: 'How members use the site, and errors as they happen. Free up to 1 million events and 100,000 errors a month; without a card on file it never charges. Session recordings stay off, typing and page text are never sent, and members are counted by an id, never a name or email.',
    links: [{ label: 'PostHog: project settings', url: 'https://us.posthog.com/settings/project' }] },
  { id: 'cloudflare_realtime', label: 'Cloudflare Realtime', about: 'Video for workshops and Lounge calls (Meetings), inside the page. The first 1,000 GB of video each month is free, then $0.05 per GB: the monthly cap in Admin, Live stops calls before that. Pick Cloudflare Realtime as the Meetings provider in Admin, Live, and switch it on in Admin, Modules.',
    links: [{ label: 'Cloudflare: Realtime apps', url: 'https://dash.cloudflare.com/?to=/:account/realtime/sfu' }, { label: 'Realtime pricing', url: 'https://developers.cloudflare.com/realtime/sfu/platform/pricing/' }] },
  { id: 'cloudflare_web_analytics', label: 'Cloudflare Web Analytics', about: 'Simple visitor counts and top pages, free, with no cookies and no banner. Add the site in Cloudflare’s Web Analytics, open Manage site and copy only the token from the snippet. Don’t also switch on Web Analytics in the Pages project: one counter per page.',
    links: [{ label: 'Cloudflare: Web Analytics', url: 'https://dash.cloudflare.com/?to=/:account/web-analytics' }] },
  // Services builder, Joey 2026-11-16: the newsletter (Brevo) and phone and browser notifications (OneSignal).
  { id: 'brevo', label: 'Brevo', about: 'The community newsletter (Admin, Newsletter & push). Free: 300 emails a day. The sender must be added and confirmed in Brevo, Senders. Resend still sends the site’s own emails.',
    links: [{ label: 'Brevo: API keys', url: 'https://app.brevo.com/settings/keys/api' }, { label: 'Brevo: senders', url: 'https://app.brevo.com/senders/list' }] },
  { id: 'onesignal', label: 'OneSignal', about: 'Phone and browser notifications for members who turn them on in Settings. Both values are in OneSignal, Settings, Keys & IDs; each web address needs its own OneSignal app.',
    links: [{ label: 'OneSignal: dashboard', url: 'https://dashboard.onesignal.com/' }, { label: 'OneSignal: keys and IDs help', url: 'https://documentation.onesignal.com/docs/en/keys-and-ids' }] },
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
  { name: 'BREVO_API_KEY', service: 'brevo', label: 'API key', help: 'Starts with xkeysib-. Brevo shows it only once.', pattern: /^xkeysib-[A-Za-z0-9-]{20,200}$/, problem: 'A Brevo API key starts with xkeysib-.' },
  { name: 'BREVO_SENDER_EMAIL', service: 'brevo', label: 'Sender email', help: 'An address added and confirmed in Brevo, Senders.', pattern: /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/, problem: 'The sender is one email address, added and confirmed in Brevo, Senders.' },
  { name: 'BREVO_SENDER_NAME', service: 'brevo', label: 'Sender name', help: 'Like Indie Film Collective.', pattern: /^[^<>@\u0000-\u001f]{1,70}$/, problem: 'The sender name is up to 70 characters, without < > or @.' },
  { name: 'ONESIGNAL_APP_ID', service: 'onesignal', label: 'App ID', help: 'Looks like 8a1b2c3d-4e5f-6a7b-8c9d-0e1f2a3b4c5d.', pattern: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/, problem: 'The OneSignal App ID looks like 8a1b2c3d-4e5f-6a7b-8c9d-0e1f2a3b4c5d (Settings, Keys & IDs).' },
  { name: 'ONESIGNAL_API_KEY', service: 'onesignal', label: 'App API key', help: 'Starts with os_v2_app_. Made with Add Key; shown only once.', pattern: /^os_v2_app_[A-Za-z0-9]{20,255}$/, problem: 'A OneSignal App API key starts with os_v2_app_ (Settings, Keys & IDs, Add Key).' },
  { name: 'EMAIL_REPLY_TO', service: 'resend', label: 'Reply-to (optional)', help: 'One email address.', pattern: /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/, problem: 'The reply-to is one email address.', optional: true },
  { name: 'TURNSTILE_SITE_KEY', service: 'turnstile', label: 'Site key', help: 'Starts with 0x. A public value: it sits in the page.', pattern: /^0x[A-Za-z0-9_-]{16,80}$/, problem: 'A Turnstile site key starts with 0x, as Cloudflare shows it.' },
  { name: 'TURNSTILE_SECRET_KEY', service: 'turnstile', label: 'Secret key', help: 'Starts with 0x. Only the server uses it.', pattern: /^0x[A-Za-z0-9_-]{16,120}$/, problem: 'A Turnstile secret key starts with 0x, as Cloudflare shows it.' },
  { name: 'POSTHOG_PROJECT_TOKEN', service: 'posthog', label: 'Project token', help: 'Starts with phc_. A public value: it sits in the page.', pattern: /^phc_[A-Za-z0-9]{20,100}$/, problem: 'A PostHog project token starts with phc_.' },
  { name: 'POSTHOG_REGION', service: 'posthog', label: 'Region (optional)', help: 'Type us or eu: the region you picked at sign-up. US if not saved.', pattern: /^(us|eu)$/, problem: 'Choose US or EU, the region you picked when you signed up for PostHog.', optional: true },
  { name: 'CLOUDFLARE_REALTIME_APP_ID', service: 'cloudflare_realtime', label: 'App ID', help: '32 letters and digits, from the Realtime app.', pattern: /^[a-f0-9]{32}$/, problem: 'The Realtime App ID is 32 letters and digits (a to f, 0 to 9).' },
  { name: 'CLOUDFLARE_WEB_ANALYTICS_TOKEN', service: 'cloudflare_web_analytics', label: 'Site token', help: 'Only the token from the snippet: the letters and digits after "token":, without the quotes. A public value.', pattern: /^[A-Za-z0-9]{16,64}$/, problem: 'Paste only the token from the Web Analytics snippet: the letters and digits after "token":, without the quotes.' },
  { name: 'CLOUDFLARE_REALTIME_APP_SECRET', service: 'cloudflare_realtime', label: 'App secret', help: 'The same app’s secret (sometimes called the App Token).', pattern: /^[A-Za-z0-9_-]{32,200}$/, problem: 'Paste the Realtime App Secret as Cloudflare shows it.' },
];

/** The keys each free-service module needs before it can be switched on (the database's private.service_module_keys). */
export const SERVICE_MODULE_KEYS = {
  turnstile: ['TURNSTILE_SITE_KEY', 'TURNSTILE_SECRET_KEY'],
  posthog: ['POSTHOG_PROJECT_TOKEN'],
  realtime_video: ['CLOUDFLARE_REALTIME_APP_ID', 'CLOUDFLARE_REALTIME_APP_SECRET'],
  web_analytics: ['CLOUDFLARE_WEB_ANALYTICS_TOKEN'],
  // Services builder, Joey 2026-11-16.
  newsletter: ['BREVO_API_KEY', 'BREVO_SENDER_EMAIL', 'BREVO_SENDER_NAME'],
  push_notifications: ['ONESIGNAL_APP_ID', 'ONESIGNAL_API_KEY'],
} as const;
export type ServiceModuleId = keyof typeof SERVICE_MODULE_KEYS;
export const SERVICE_MODULE_NEEDS: Record<ServiceModuleId, string> = {
  turnstile: 'Save the Turnstile site key and secret key in Admin, API keys first.',
  posthog: 'Save the PostHog project token in Admin, API keys first.',
  realtime_video: 'Save the Cloudflare Realtime app ID and app secret in Admin, API keys first.',
  web_analytics: 'Save the Cloudflare Web Analytics site token in Admin, API keys first.',
  newsletter: 'Save the Brevo API key, sender email and sender name in Admin, API keys first.',
  push_notifications: 'Save the OneSignal App ID and App API key in Admin, API keys first.',
};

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
      if (!Number.isFinite(s[k]) || s[k] < 0 || s[k] > 1000) { out.push(t('core:ApiKeys.prices')); break; }
    }
  }
  return [...new Set(out)];
}
