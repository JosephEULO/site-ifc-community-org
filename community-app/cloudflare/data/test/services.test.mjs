// Piece 5 on the data service: free-service config, API key status and the AI provider settings
// (data-worker/src/modules/services.js). Keys live only in the Worker's environment (set in Cloudflare's dashboard):
// these tests give it some through startWorker's bindings and check that no value ever comes back.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';

const SECRETS = {
  ANTHROPIC_API_KEY: 'sk-ant-test-0000000000000000000000secretw8x2',
  TURNSTILE_SITE_KEY: '0x4AAAAAAAAAAAAAAAAAAAAA',
  TURNSTILE_SECRET_KEY: '0x4BBBBBBBBBBBBBBBBBBBBB9q7z',
  POSTHOG_PROJECT_TOKEN: 'phc_' + 'a'.repeat(30),
  POSTHOG_REGION: 'eu',
  RESEND_API_KEY: 're_secretvalue123456',
  EMAIL_FROM: '   ',
};

let w;
let bare;
let n = 0;

async function person(worker, { name = 'Test Person', role = 'member', extra = {} } = {}) {
  const id = crypto.randomUUID();
  const token = 'svc' + String(++n).padStart(4, '0') + 'k'.repeat(40);
  await worker.db.batch([
    worker.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, ?5, ?6)').bind(id, `sv${n}@example.test`, name, 'sv' + n, role, ''),
    worker.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  for (const [k, v] of Object.entries(extra)) await worker.db.prepare(`update profiles set ${k} = ?2 where id = ?1`).bind(id, v).run();
  return { id, token };
}
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const get = (who, path) => w.call(path, { token: who?.token });
const errors = (r) => r.body?.errors;
const setModule = (worker, id, on) => worker.db.prepare('insert or replace into community_modules (id, enabled) values (?1, ?2)').bind(id, on ? 1 : 0).run();
const noSecretIn = (r) => {
  for (const v of Object.values(SECRETS).filter((x) => x.trim() && !x.startsWith('0x4A') && !x.startsWith('phc_') && x !== 'eu')) {
    assert.equal(r.text.includes(v), false, 'no secret value comes back');
    assert.equal(r.text.includes(v.slice(-4)), false, 'not even its last 4 characters');
  }
};

let admin; let mod; let aiAdmin;

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789', ...SECRETS } });
  bare = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  admin = await person(w, { name: 'Joey Admin', role: 'super_admin' });
  mod = await person(w, { name: 'Mo Moderator', role: 'moderator' });
  aiAdmin = await person(w, { name: 'Bot Admin', role: 'super_admin', extra: { is_ai: 1 } });
});
after(async () => { await w?.mf.dispose(); await bare?.mf.dispose(); });

test('service_config: a module is on when its switch is on and its keys are set; only public values come out', async () => {
  let r = await get(null, '/services/config');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, {
    turnstile: { on: false, siteKey: null }, posthog: { on: false, token: null, region: 'eu' }, realtime: { on: false }, webAnalytics: { on: false, token: null },
  }, 'a missing switch is off (private.service_module_on)');
  await setModule(w, 'turnstile', true);
  await setModule(w, 'posthog', true);
  await setModule(w, 'realtime_video', true);
  await setModule(w, 'web_analytics', true);
  r = await get(null, '/services/config');
  assert.deepEqual(r.body.turnstile, { on: true, siteKey: SECRETS.TURNSTILE_SITE_KEY });
  assert.deepEqual(r.body.posthog, { on: true, token: SECRETS.POSTHOG_PROJECT_TOKEN, region: 'eu' });
  assert.deepEqual(r.body.realtime, { on: false }, 'Realtime’s keys aren’t set');
  assert.deepEqual(r.body.webAnalytics, { on: false, token: null });
  assert.equal(r.text.includes(SECRETS.TURNSTILE_SECRET_KEY), false, 'never the secret key');
  noSecretIn(r);

  await setModule(bare, 'turnstile', true);
  const b = await bare.call('/services/config');
  assert.deepEqual(b.body.turnstile, { on: false, siteKey: null }, 'switched on but no keys set: off');
  assert.equal(b.body.posthog.region, 'us');
});

test('API key status: the Super Admin sees which keys are set, by name only (api_keys_status)', async () => {
  assert.deepEqual(errors(await get(mod, '/api-keys')), ['Only the Super Admin can see API keys.']);
// An AI account's session counts as signed out (AI and demo accounts never sign in).
  assert.equal((await get(aiAdmin, '/api-keys')).status, 401, 'not an AI account');
  assert.equal((await get(null, '/api-keys')).status, 401);
  const r = await get(admin, '/api-keys');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.keys.map((k) => k.name), ['ANTHROPIC_API_KEY', 'POSTHOG_PROJECT_TOKEN', 'POSTHOG_REGION', 'RESEND_API_KEY', 'TURNSTILE_SECRET_KEY', 'TURNSTILE_SITE_KEY'],
    'EMAIL_FROM is only spaces: not set');
  assert.deepEqual(r.body.keys[0], { name: 'ANTHROPIC_API_KEY', service: 'anthropic', hint: null, updatedAt: '' });
  assert.deepEqual(r.body.checks, {});
  noSecretIn(r);
});

test('saving and removing a key refuse plainly: keys go in the Cloudflare dashboard (save_api_key, remove_api_key)', async () => {
  const words = 'API keys are added and removed in the data service’s settings in the Cloudflare dashboard, not here.';
  assert.deepEqual(errors(await post(admin, '/api-keys', { key_name: 'OPENAI_API_KEY', key_value: 'sk-' + 'x'.repeat(30) })), [words]);
  assert.deepEqual(errors(await post(admin, '/api-keys/remove', { key_name: 'ANTHROPIC_API_KEY' })), [words]);
  assert.deepEqual(errors(await post(mod, '/api-keys', { key_name: 'OPENAI_API_KEY', key_value: 'x' })), ['Only the Super Admin saves API keys.']);
  assert.deepEqual(errors(await post(mod, '/api-keys/remove', { key_name: 'X' })), ['Only the Super Admin removes API keys.']);
  assert.equal(await w.db.prepare('select 1 from api_keys').first(), null, 'nothing is stored');
});

test('checking a connection reports set or not set, makes no outside call, and is recorded (check-integration, record_integration_check)', async () => {
  assert.deepEqual(errors(await post(mod, '/api-keys/check', { service: 'anthropic' })), ['Only the Super Admin can check connections.']);
  assert.deepEqual(errors(await post(admin, '/api-keys/check', { service: 'stripe' })), ['Choose one of the services listed in Admin, API keys.']);
  let r = await post(admin, '/api-keys/check', { service: 'anthropic' });
  assert.equal(r.status, 200);
  assert.equal(r.body.result.ok, true);
  assert.match(r.body.result.message, /isn’t tested from here/);
  assert.ok(r.body.result.checkedAt);
  assert.equal(r.body.status.checks.anthropic.ok, true);
  r = await post(admin, '/api-keys/check', { service: 'resend' });
  assert.equal(r.body.result.ok, false);
  assert.equal(r.body.result.message, 'Not set yet in the data service’s settings in the Cloudflare dashboard: EMAIL_FROM.', 'the optional reply-to isn’t needed');
  r = await post(admin, '/api-keys/check', { service: 'zoom' });
  assert.match(r.body.result.message, /ZOOM_VIDEO_SDK_KEY, ZOOM_VIDEO_SDK_SECRET\.$/);
  const st = (await get(admin, '/api-keys')).body;
  assert.deepEqual(Object.keys(st.checks).sort(), ['anthropic', 'resend', 'zoom']);
  assert.equal(st.checks.resend.ok, false);
  noSecretIn(r);
});

test('the AI provider: read and saved by the Super Admin, with the same refusals and an audit line (ai_settings_status, save_ai_settings)', async () => {
  assert.deepEqual(errors(await get(mod, '/ai-settings')), ['Only the Super Admin sees the AI provider.']);
  let r = await get(admin, '/ai-settings');
  assert.equal(r.status, 200);
  assert.equal(r.body.settings.provider, 'anthropic');
  assert.equal(r.body.settings.anthropic_model, 'claude-haiku-5-5');
  assert.equal('id' in r.body.settings, false);
  assert.deepEqual(r.body.current, { provider: 'anthropic', model: 'claude-haiku-5-5', inputPrice: 0.1, outputPrice: 0.5 });
  assert.equal(r.body.spendThisMonth, 0);
  assert.deepEqual(r.body.keysSaved, ['ANTHROPIC_API_KEY']);

  assert.deepEqual(errors(await post(mod, '/ai-settings', { settings: { provider: 'gemini' } })), ['Only the Super Admin changes the AI provider.']);
  for (const [settings, words] of [
    [{ provider: 'mistral' }, 'Choose Claude, Google Gemini or OpenAI.'],
    [{ anthropicModel: 'haiku' }, 'A Claude model name starts with claude-, like claude-haiku-5-5.'],
    [{ openaiModel: 'chat' }, 'An OpenAI model name starts with gpt- (or o and a digit), like gpt-5.4-mini.'],
    [{ geminiModel: 'flash' }, 'A Gemini model name starts with gemini-, like gemini-3.1-flash-lite.'],
    [{ geminiInputPrice: 'cheap' }, 'invalid input syntax for type numeric: "cheap"'],
    [{ openaiOutputPrice: 2000 }, 'new row for relation "ai_settings" violates check constraint "ai_settings_openai_output_price_check"'],
  ]) assert.deepEqual(errors(await post(admin, '/ai-settings', { settings })), [words], JSON.stringify(settings));

  const month = new Date().toISOString().slice(0, 7);
  await w.db.prepare("insert into ai_usage (day, feature, calls, cost_usd) values (?1, 'guide', 3, 1.23456)").bind(month + '-01').run();
  r = await post(admin, '/ai-settings', { settings: { provider: 'gemini', geminiModel: ' gemini-3.1-pro ', geminiInputPrice: '1.23456', anthropicModel: '  ' } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.settings.provider, 'gemini');
  assert.equal(r.body.settings.gemini_model, 'gemini-3.1-pro');
  assert.equal(r.body.settings.anthropic_model, 'claude-haiku-5-5', 'a blank model keeps the old one');
  assert.equal(r.body.settings.gemini_input_price, 1.2346, 'four decimal places');
  assert.deepEqual(r.body.current, { provider: 'gemini', model: 'gemini-3.1-pro', inputPrice: 1.2346, outputPrice: 1.5 });
  assert.equal(r.body.spendThisMonth, 1.23);
  const audit = await w.db.prepare("select * from audit_log where summary = 'Changed the AI provider settings' order by id desc limit 1").first();
  assert.equal(audit.area, 'ai');
  assert.equal(JSON.parse(audit.before).provider, 'anthropic');
  assert.equal(JSON.parse(audit.after).provider, 'gemini');
  assert.equal((await get(admin, '/ai-settings')).body.settings.provider, 'gemini');
});

test('every services route declares its module and access rule, and the key table covers the app’s built-in keys', async () => {
  const { servicesRoutes, KEY_ENV } = await import('../src/modules/services.js');
  assert.equal(servicesRoutes.length, 7);
  for (const r of servicesRoutes) {
    assert.equal(r.module, 'services');
    assert.equal(typeof r.allow, 'function');
  }
  assert.equal(KEY_ENV.length, 30);
  assert.equal(new Set(KEY_ENV.map((k) => k.name)).size, 30);
});
