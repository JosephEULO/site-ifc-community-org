// Free-service config, API key status and the AI provider settings: piece 5 of moving the app to Cloudflare. Ported
// from 20261117300000_service_modules.sql (public.service_config, private.service_module_on, service_module_ready,
// service_module_keys and public_key_value, as 20261117500000_newsletter_module.sql left them) and
// 20261113150000_api_keys.sql (api_keys_status, save_api_key, remove_api_key, ai_settings_status, save_ai_settings,
// record_integration_check), with the check-integration Edge Function's checks in front.
//
// The owner's firm rule on Cloudflare: API keys never go through chat or the app, and are never stored where the app
// can read them back. He types each secret into the data service's settings in the Cloudflare dashboard himself. So:
// - A key is "saved" when the Worker's environment has it (env.<NAME>, the names in KEY_ENV below). Nothing of a value
//   is ever read out, not even its last 4 characters (hint is always null), and when it was set isn't known (updatedAt
//   is an empty string).
// - Saving and removing a key refuse with one sentence pointing to the Cloudflare dashboard.
// - "Check connection" makes no outside call: it reports whether every value the service needs is set, and records
//   that in integration_checks like record_integration_check did.
// - A free-service module is on when its switch is on and every key it needs is set in the environment (Supabase read
//   the keys from Vault). The public values the browser needs (Turnstile's site key, PostHog's token and region, the
//   Web Analytics token) come from the environment too.
// - The AI provider settings (model names and prices, no secrets) stay in D1's ai_settings table.
// Custom keys (made up by name in Admin on Supabase) aren't listed: the Worker can't tell them from its own settings.
import { anyone, member } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';
import { auditStatement } from '../audit.js';
import { Problems, btrim } from '../rules/profile.js';
import { gateOpen } from '../modules.js';

const fail = (message, status = 400) => json({ error: 'refused', errors: String(message).split('\n').filter(Boolean) }, status);
const run = async (fn) => {
  try { return await fn(); } catch (e) { if (e instanceof Problems) return fail(e.message); throw e; }
};
const refuse = (message) => { throw new Problems([message]); };
const asText = (v) => (v === undefined || v === null ? null : typeof v === 'string' ? v : JSON.stringify(v));

/**
 * Every built-in key the app knows (BUILT_IN_KEYS in src/core/apiKeys/types.ts), the service it belongs to and the
 * name of the data service's environment secret that holds it. Optional values aren't needed for a check.
 */
export const KEY_ENV = [
  // key id                          service                      env secret                          optional
  ['ANTHROPIC_API_KEY',              'anthropic',                 'ANTHROPIC_API_KEY'],
  ['OPENAI_API_KEY',                 'openai',                    'OPENAI_API_KEY'],
  ['GEMINI_API_KEY',                 'gemini',                    'GEMINI_API_KEY'],
  ['CLOUDFLARE_ACCOUNT_ID',          'cloudflare_stream',         'CLOUDFLARE_ACCOUNT_ID'],
  ['CLOUDFLARE_STREAM_API_TOKEN',    'cloudflare_stream',         'CLOUDFLARE_STREAM_API_TOKEN'],
  ['CLOUDFLARE_STREAM_KEY_ID',       'cloudflare_stream',         'CLOUDFLARE_STREAM_KEY_ID'],
  ['CLOUDFLARE_STREAM_KEY_JWK',      'cloudflare_stream',         'CLOUDFLARE_STREAM_KEY_JWK'],
  ['CLOUDFLARE_STREAM_CUSTOMER_CODE', 'cloudflare_stream',        'CLOUDFLARE_STREAM_CUSTOMER_CODE'],
  ['AGORA_APP_ID',                   'agora',                     'AGORA_APP_ID'],
  ['AGORA_APP_CERTIFICATE',          'agora',                     'AGORA_APP_CERTIFICATE'],
  ['ZOOM_VIDEO_SDK_KEY',             'zoom',                      'ZOOM_VIDEO_SDK_KEY'],
  ['ZOOM_VIDEO_SDK_SECRET',          'zoom',                      'ZOOM_VIDEO_SDK_SECRET'],
  ['ZOOM_MEETING_SDK_KEY',           'zoom',                      'ZOOM_MEETING_SDK_KEY',             true],
  ['ZOOM_MEETING_SDK_SECRET',        'zoom',                      'ZOOM_MEETING_SDK_SECRET',          true],
  ['RESEND_API_KEY',                 'resend',                    'RESEND_API_KEY'],
  ['EMAIL_FROM',                     'resend',                    'EMAIL_FROM'],
  ['EMAIL_REPLY_TO',                 'resend',                    'EMAIL_REPLY_TO',                   true],
  ['TMDB_API_KEY',                   'tmdb',                      'TMDB_API_KEY'],
  ['TURNSTILE_SITE_KEY',             'turnstile',                 'TURNSTILE_SITE_KEY'],
  ['TURNSTILE_SECRET_KEY',           'turnstile',                 'TURNSTILE_SECRET_KEY'],
  ['POSTHOG_PROJECT_TOKEN',          'posthog',                   'POSTHOG_PROJECT_TOKEN'],
  ['POSTHOG_REGION',                 'posthog',                   'POSTHOG_REGION',                   true],
  ['CLOUDFLARE_REALTIME_APP_ID',     'cloudflare_realtime',       'CLOUDFLARE_REALTIME_APP_ID'],
  ['CLOUDFLARE_REALTIME_APP_SECRET', 'cloudflare_realtime',       'CLOUDFLARE_REALTIME_APP_SECRET'],
  ['CLOUDFLARE_WEB_ANALYTICS_TOKEN', 'cloudflare_web_analytics',  'CLOUDFLARE_WEB_ANALYTICS_TOKEN'],
  ['BREVO_API_KEY',                  'brevo',                     'BREVO_API_KEY'],
  ['BREVO_SENDER_EMAIL',             'brevo',                     'BREVO_SENDER_EMAIL'],
  ['BREVO_SENDER_NAME',              'brevo',                     'BREVO_SENDER_NAME'],
  ['ONESIGNAL_APP_ID',               'onesignal',                 'ONESIGNAL_APP_ID'],
  ['ONESIGNAL_API_KEY',              'onesignal',                 'ONESIGNAL_API_KEY'],
].map(([name, service, env, optional = false]) => ({ name, service, env, optional }));

const SERVICES = [...new Set(KEY_ENV.map((k) => k.service))];

/** The one sentence saving or removing a key answers with on Cloudflare. */
export const KEYS_IN_DASHBOARD = 'API keys are added and removed in the data service’s settings in the Cloudflare dashboard, not here.';

/** Whether the environment has a non-empty value for a key id. The value itself never leaves this function. */
const keySet = (env, name) => {
  const k = KEY_ENV.find((x) => x.name === name);
  const v = k ? env[k.env] : undefined;
  return typeof v === 'string' && v.trim() !== '';
};
/** private.public_key_value: only these public values, and only from the environment. */
const PUBLIC_KEYS = ['TURNSTILE_SITE_KEY', 'POSTHOG_PROJECT_TOKEN', 'POSTHOG_REGION', 'CLOUDFLARE_WEB_ANALYTICS_TOKEN', 'ONESIGNAL_APP_ID'];
const publicValue = (env, name) => (PUBLIC_KEYS.includes(name) && keySet(env, name) ? env[KEY_ENV.find((x) => x.name === name).env].trim() : null);

/** private.service_module_keys */
export const SERVICE_MODULE_KEYS = {
  turnstile: ['TURNSTILE_SITE_KEY', 'TURNSTILE_SECRET_KEY'],
  posthog: ['POSTHOG_PROJECT_TOKEN'],
  realtime_video: ['CLOUDFLARE_REALTIME_APP_ID', 'CLOUDFLARE_REALTIME_APP_SECRET'],
  web_analytics: ['CLOUDFLARE_WEB_ANALYTICS_TOKEN'],
  newsletter: ['BREVO_API_KEY', 'BREVO_SENDER_EMAIL', 'BREVO_SENDER_NAME'],
  push_notifications: ['ONESIGNAL_APP_ID', 'ONESIGNAL_API_KEY'],
};
/** private.service_module_ready: every key the module needs is set. */
export const serviceModuleReady = (env, module) => Boolean(SERVICE_MODULE_KEYS[module]) && SERVICE_MODULE_KEYS[module].every((n) => keySet(env, n));
/** private.service_module_on: its switch is on (a missing row is off, as on Supabase) and its keys are set. */
export async function serviceModuleOn(env, module) {
  const row = await env.DB.prepare('select enabled from community_modules where id = ?1').bind(module).first();
  return (row?.enabled ?? 0) === 1 && serviceModuleReady(env, module) && (await gateOpen(env, module));
}

/** private.is_super_admin() and not private.is_ai_account(auth.uid()) */
async function superAdminPerson(env, actor) {
  if (!actor.signedIn || actor.role !== 'super_admin') return false;
  const p = await env.DB.prepare('select is_ai from profiles where id = ?1').bind(actor.id).first();
  return (p?.is_ai ?? 0) !== 1;
}

// The free services, for the browser ---------------------------------------------------------------------------------

/** public.service_config: whether each module is on, and the public values it needs (for everyone). */
async function serviceConfig({ env }) {
  const [turnstile, posthog, realtime, webAnalytics] = await Promise.all(['turnstile', 'posthog', 'realtime_video', 'web_analytics'].map((m) => serviceModuleOn(env, m)));
  return json({
    turnstile: { on: turnstile, siteKey: turnstile ? publicValue(env, 'TURNSTILE_SITE_KEY') : null },
    posthog: { on: posthog, token: posthog ? publicValue(env, 'POSTHOG_PROJECT_TOKEN') : null, region: publicValue(env, 'POSTHOG_REGION') ?? 'us' },
    realtime: { on: realtime },
    webAnalytics: { on: webAnalytics, token: webAnalytics ? publicValue(env, 'CLOUDFLARE_WEB_ANALYTICS_TOKEN') : null },
  });
}

// API keys ------------------------------------------------------------------------------------------------------------

/** private.api_keys_status_json: the keys that are set (by name and service only) and the last check per service. */
async function keysStatus(env) {
  const checks = (await env.DB.prepare('select service, checked_at, ok, message from integration_checks order by service').all()).results;
  return {
    keys: KEY_ENV.filter((k) => keySet(env, k.name)).map((k) => ({ name: k.name, service: k.service, hint: null, updatedAt: '' }))
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)),
    checks: Object.fromEntries(checks.map((c) => [c.service, { checkedAt: c.checked_at, ok: c.ok === 1, message: c.message }])),
  };
}

/** public.api_keys_status */
async function apiKeysStatus({ env, actor }) {
  return run(async () => {
    if (!(await superAdminPerson(env, actor))) refuse('Only the Super Admin can see API keys.');
    return json(await keysStatus(env));
  });
}

/** public.save_api_key: on Cloudflare a key is typed into the dashboard, never sent here. The body isn't read. */
async function saveApiKey({ env, actor }) {
  return run(async () => {
    if (!(await superAdminPerson(env, actor))) refuse('Only the Super Admin saves API keys.');
    refuse(KEYS_IN_DASHBOARD);
  });
}

/** public.remove_api_key: the same on Cloudflare. */
async function removeApiKey({ env, actor }) {
  return run(async () => {
    if (!(await superAdminPerson(env, actor))) refuse('Only the Super Admin removes API keys.');
    refuse(KEYS_IN_DASHBOARD);
  });
}

/**
 * The check-integration Edge Function, without any outside call: whether every value the service needs is set in the
 * data service's settings, recorded like public.record_integration_check. Answers { result, status }.
 */
async function checkIntegration({ env, actor, request }) {
  return run(async () => {
    if (!(await superAdminPerson(env, actor))) refuse('Only the Super Admin can check connections.');
    const { service = null } = await readJson(request);
    if (!SERVICES.includes(service)) refuse('Choose one of the services listed in Admin, API keys.');
    const missing = KEY_ENV.filter((k) => k.service === service && !k.optional && !keySet(env, k.name)).map((k) => k.name);
    const result = {
      ok: missing.length === 0,
      message: missing.length
        ? `Not set yet in the data service’s settings in the Cloudflare dashboard: ${missing.join(', ')}.`
        : 'Every value this service needs is set in the data service’s settings. The connection itself isn’t tested from here.',
    };
    const at = nowIso();
    await env.DB.prepare(`insert into integration_checks (service, checked_at, ok, message) values (?1, ?2, ?3, ?4)
      on conflict (service) do update set checked_at = excluded.checked_at, ok = excluded.ok, message = excluded.message`)
      .bind(service, at, result.ok ? 1 : 0, [...result.message].slice(0, 300).join('')).run();
    return json({ result: { checkedAt: at, ...result }, status: await keysStatus(env) });
  });
}

// The AI provider -----------------------------------------------------------------------------------------------------

/** The single ai_settings row. Supabase's migration always made it; here a missing row reads as that default. */
const DEFAULT_AI = {
  id: 1, provider: 'anthropic', anthropic_model: 'claude-haiku-5-5', openai_model: 'gpt-5.4-mini', gemini_model: 'gemini-3.1-flash-lite',
  anthropic_input_price: 0.1, anthropic_output_price: 0.5, openai_input_price: 0.75, openai_output_price: 4.5, gemini_input_price: 0.25, gemini_output_price: 1.5,
  updated_at: null, updated_by: null,
};
const aiRow = async (env) => (await env.DB.prepare('select * from ai_settings order by id desc limit 1').first()) ?? DEFAULT_AI;
const PRICE_KEYS = [
  ['anthropicInputPrice', 'anthropic_input_price'], ['anthropicOutputPrice', 'anthropic_output_price'],
  ['openaiInputPrice', 'openai_input_price'], ['openaiOutputPrice', 'openai_output_price'],
  ['geminiInputPrice', 'gemini_input_price'], ['geminiOutputPrice', 'gemini_output_price'],
];
const AI_KEYS = ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'GEMINI_API_KEY'];

/** private.ai_settings_json, with keysSaved read from the environment. */
async function aiJson(env) {
  const a = await aiRow(env);
  const { id: _i, updated_by: _u, ...settings } = a;
  const p = a.provider === 'openai' ? 'openai' : a.provider === 'gemini' ? 'gemini' : 'anthropic';
  const month = nowIso().slice(0, 7) + '-01';
  const spend = (await env.DB.prepare('select coalesce(sum(cost_usd), 0) as v from ai_usage where day >= ?1').bind(month).first())?.v ?? 0;
  const limit = (await env.DB.prepare('select monthly_spend_limit_usd as v from guide_settings order by id desc limit 1').first())?.v ?? null;
  return {
    settings,
    current: { provider: a.provider, model: a[`${p}_model`], inputPrice: a[`${p}_input_price`], outputPrice: a[`${p}_output_price`] },
    spendThisMonth: Math.round(Number(spend) * 100) / 100,
    monthlySpendLimitUsd: limit,
    keysSaved: AI_KEYS.filter((n) => keySet(env, n)),
  };
}

/** public.ai_settings_status */
async function aiSettingsStatus({ env, actor }) {
  return run(async () => {
    if (!(await superAdminPerson(env, actor))) refuse('Only the Super Admin sees the AI provider.');
    return json(await aiJson(env));
  });
}

/** (text)::numeric, with Postgres's words when it can't be read. */
function pgNumeric(text) {
  if (!/^\s*[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?\s*$/.test(text)) refuse(`invalid input syntax for type numeric: "${text}"`);
  return Number(text);
}

/** public.save_ai_settings: answers the new status. */
async function saveAiSettings({ env, actor, request }) {
  return run(async () => {
    const { settings = null } = await readJson(request);
    if (!(await superAdminPerson(env, actor))) refuse('Only the Super Admin changes the AI provider.');
    const s = settings && typeof settings === 'object' && !Array.isArray(settings) ? settings : {};
    const p = asText(s.provider);
    const model = (k) => { const v = asText(s[k]); return v === null || btrim(v) === '' ? null : btrim(v); };
    const am = model('anthropicModel');
    const om = model('openaiModel');
    const gm = model('geminiModel');
    if (p !== null && !['anthropic', 'openai', 'gemini'].includes(p)) refuse('Choose Claude, Google Gemini or OpenAI.');
    if (am !== null && !/^claude-[a-z0-9.-]{3,60}$/.test(am)) refuse('A Claude model name starts with claude-, like claude-haiku-5-5.');
    if (om !== null && !/^(gpt-|o[0-9])[a-z0-9.-]{1,60}$/.test(om)) refuse('An OpenAI model name starts with gpt- (or o and a digit), like gpt-5.4-mini.');
    if (gm !== null && !/^gemini-[a-z0-9.-]{3,60}$/.test(gm)) refuse('A Gemini model name starts with gemini-, like gemini-3.1-flash-lite.');
    const old = await aiRow(env);
    const next = { ...old, provider: p ?? old.provider, anthropic_model: am ?? old.anthropic_model, openai_model: om ?? old.openai_model, gemini_model: gm ?? old.gemini_model };
    for (const [key, col] of PRICE_KEYS) {
      const t = asText(s[key]);
      // numeric(10, 4): four decimal places are kept.
      if (t !== null) next[col] = Math.round(pgNumeric(t) * 1e4) / 1e4;
    }
    // The ai_settings check constraints, in Postgres's words.
    for (const [, col] of PRICE_KEYS) {
      if (!(next[col] >= 0 && next[col] <= 1000)) refuse(`new row for relation "ai_settings" violates check constraint "ai_settings_${col}_check"`);
    }
    const values = ({ id: _i, updated_at: _a, updated_by: _b, ...r }) => r;
    const at = nowIso();
    await env.DB.batch([
      env.DB.prepare(`insert into ai_settings (id, provider, anthropic_model, openai_model, gemini_model, anthropic_input_price, anthropic_output_price,
          openai_input_price, openai_output_price, gemini_input_price, gemini_output_price, updated_at, updated_by)
        values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)
        on conflict (id) do update set provider = excluded.provider, anthropic_model = excluded.anthropic_model, openai_model = excluded.openai_model,
          gemini_model = excluded.gemini_model, anthropic_input_price = excluded.anthropic_input_price, anthropic_output_price = excluded.anthropic_output_price,
          openai_input_price = excluded.openai_input_price, openai_output_price = excluded.openai_output_price, gemini_input_price = excluded.gemini_input_price,
          gemini_output_price = excluded.gemini_output_price, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
        .bind(old.id ?? 1, next.provider, next.anthropic_model, next.openai_model, next.gemini_model, next.anthropic_input_price, next.anthropic_output_price,
          next.openai_input_price, next.openai_output_price, next.gemini_input_price, next.gemini_output_price, at, actor.id),
      auditStatement(env, actor.id, 'ai', 'Changed the AI provider settings', { before: values(old), after: values(next), action: 'ai_settings' }),
    ]);
    return json(await aiJson(env));
  });
}

// Routes ------------------------------------------------------------------------------------------------------------

export const servicesRoutes = [
  { method: 'GET', path: '/services/config', module: 'services', allow: anyone, handler: serviceConfig },
  { method: 'GET', path: '/api-keys', module: 'services', allow: member, handler: apiKeysStatus },
  { method: 'POST', path: '/api-keys', module: 'services', allow: anyone, handler: saveApiKey },
  { method: 'POST', path: '/api-keys/remove', module: 'services', allow: anyone, handler: removeApiKey },
  { method: 'POST', path: '/api-keys/check', module: 'services', allow: anyone, handler: checkIntegration },
  { method: 'GET', path: '/ai-settings', module: 'services', allow: member, handler: aiSettingsStatus },
  { method: 'POST', path: '/ai-settings', module: 'services', allow: anyone, handler: saveAiSettings },
];
