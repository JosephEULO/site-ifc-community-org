// More AIs for the free AI switcher (migrations/0035_ai_providers.sql, src/modules/aiFailover.js): Regolo.ai, Alibaba
// Model Studio, Scaleway on a monthly token budget, and the TEST-ONLY tier (Cohere trial, NVIDIA NIM) that is never asked
// for normal member traffic in production. Every AI is a stand-in (Miniflare's outboundService); nothing leaves the machine.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { planChain, failureKind, restUntil, nextMidnight, TEST_AIS, FREE_AIS } from '../src/modules/aiFailover.js';

const GUIDE = 'a7000000-0000-4000-8000-000000000001';
const GUIDE_ROW = 'a7000000-0000-4000-8000-000000000002';
const NORMAL_SPACE = 'a7000000-0000-4000-8000-000000000010';
const TEST_SPACE = 'a7000000-0000-4000-8000-000000000011';
const PUBLIC_SPACE = 'a7000000-0000-4000-8000-000000000012';

// Production config: every key set, including the test AIs', and NO AI_TEST_PROVIDERS_ALLOWED.
const KEYS = {
  AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789', APP_ORIGIN: 'https://community.example',
  GEMINI_API_KEY: 'gm-test', GROQ_API_KEY: 'gq-test', OPENROUTER_API_KEY: 'or-test', CLOUDFLARE_ACCOUNT_ID: 'acc123', CLOUDFLARE_AI_TOKEN: 'cf-ai-test',
  REGOLO_API_KEY: 'rg-test', DASHSCOPE_API_KEY: 'ds-test', SCW_SECRET_KEY: 'scw-test', COHERE_API_KEY: 'co-test', NVIDIA_API_KEY: 'nv-test',
};
const HOSTS = {
  workers_ai: 'api.cloudflare.com', groq: 'api.groq.com', regolo: 'api.regolo.ai', alibaba: 'dashscope-intl.aliyuncs.com', gemini: 'generativelanguage.googleapis.com',
  openrouter: 'openrouter.ai', scaleway: 'api.scaleway.ai', cohere: 'api.cohere.ai', nvidia: 'integrate.api.nvidia.com',
};
const TEST_HOSTS = [HOSTS.cohere, HOSTS.nvidia];

const calls = [];
const answers = {};
const okOpenai = (text) => ({ body: { choices: [{ message: { content: text }, finish_reason: 'stop' }], usage: { prompt_tokens: 300, completion_tokens: 40 } } });
const busy = () => ({ status: 429, body: { error: { message: 'Rate limit' } } });
const outbound = async (req) => {
  const url = new URL(req.url);
  const body = await req.json().catch(() => null);
  calls.push({ host: url.hostname, path: url.pathname, auth: req.headers.get('authorization'), body });
  const a = (answers[url.hostname] ?? (() => ({ status: 404, body: {} })))(body);
  return new Response(JSON.stringify(a.body), { status: a.status ?? 200, headers: { 'Content-Type': 'application/json', ...(a.headers ?? {}) } });
};

let w; let admin; let ana; let n = 0;
async function person({ name, handle, role = 'member' }) {
  const id = crypto.randomUUID();
  const token = 'ap' + String(++n).padStart(4, '0') + 'p'.repeat(40);
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role) values (?1, ?2, ?3, ?4, ?5)').bind(id, `${handle}@example.test`, name, handle, role),
    w.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return { id, token };
}
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const get = (who, path) => w.call(path, { token: who?.token });
const one = (sql, ...b) => w.db.prepare(sql).bind(...b).first();
const envOf = (extra = {}) => ({ DB: w.db, ...KEYS, ...extra });
const restAll = (except = []) => w.db.batch(FREE_AIS.filter((p) => !except.includes(p)).map((p) => w.db.prepare(`insert into ai_failover_state (provider, resting_until, reason)
  values (?1, ?2, 'limit') on conflict (provider) do update set resting_until = excluded.resting_until, reason = 'limit'`).bind(p, new Date(Date.now() + 3600e3).toISOString())));
const setTestOn = (on) => w.db.prepare('update ai_failover_settings set test_ais_on = ?1 where id = 1').bind(on ? 1 : 0).run();
async function chat(who, text = 'Any tips for sound?') {
  const sent = await post(who, '/guide/chat', { guide_profile: GUIDE, body: text });
  assert.equal(sent.body.status, 'sent', JSON.stringify(sent.body));
  return post(who, '/guide/chat/answer', { jobId: sent.body.jobId });
}

before(async () => {
  w = await startWorker({ bindings: KEYS, outbound });
  await w.db.batch([
    w.db.prepare("insert into profiles (id, email, display_name, handle, is_ai) values (?1, 'g@demo.invalid', 'Reel Guide', 'reelguide', 1)").bind(GUIDE),
    w.db.prepare("insert into guides (id, profile_id, is_default, guide_on, scope, chat_on) values (?1, ?2, 1, 1, 'community', 1)").bind(GUIDE_ROW, GUIDE),
    w.db.prepare('insert into guide_settings (id, guide_profile_id, guide_on, chat_daily_limit) values (1, ?1, 1, 200)').bind(GUIDE),
    w.db.prepare('insert into ai_settings (id) values (1)'),
    w.db.prepare("update community_modules set enabled = 1 where id = 'ai_failover'"),
    w.db.prepare("insert into spaces (id, name, slug, visibility, kind) values (?1, 'Editing Room', 'editing-room-ap', 'private', 'group')").bind(NORMAL_SPACE),
    w.db.prepare("insert into spaces (id, name, slug, visibility, kind) values (?1, 'AI Sandbox', 'ai-sandbox-ap', 'private', 'group')").bind(TEST_SPACE),
    w.db.prepare("insert into spaces (id, name, slug, visibility, kind) values (?1, 'Open Lot', 'open-lot-ap', 'public', 'group')").bind(PUBLIC_SPACE),
  ]);
  admin = await person({ name: 'Joey Admin', handle: 'apadmin', role: 'super_admin' });
  ana = await person({ name: 'Ana Reyes', handle: 'apana' });
});
after(() => w?.mf.dispose());
beforeEach(async () => {
  calls.length = 0;
  for (const h of Object.values(HOSTS)) answers[h] = () => okOpenai(`Hello from ${h}.`);
  answers[HOSTS.gemini] = () => ({ body: { candidates: [{ content: { parts: [{ text: 'Hello from Gemini.' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 300, candidatesTokenCount: 40 } } });
  await w.db.batch([
    w.db.prepare('delete from ai_failover_state'), w.db.prepare('delete from ai_provider_tokens'),
    w.db.prepare("update ai_failover_settings set test_ais_on = 0, skipped = '[]', provider_order = ?1 where id = 1").bind(JSON.stringify(FREE_AIS)),
    w.db.prepare('update spaces set ai_test_space = 0'),
  ]);
});

test('the default order: Workers AI first, then Groq, Regolo, Alibaba, Gemini, OpenRouter, and Scaleway (paid backup) last', async () => {
  const plan = await planChain(envOf());
  assert.deepEqual(plan.ready.map((x) => x.provider), FREE_AIS);
  assert.deepEqual(FREE_AIS, ['workers_ai', 'groq', 'regolo', 'alibaba', 'gemini', 'openrouter', 'scaleway']);
  const s = (await get(admin, '/ai-failover')).body;
  const by = Object.fromEntries(s.providers.map((p) => [p.id, p]));
  assert.match(by.gemini.note, /train/);
  assert.match(by.openrouter.note, /training/);
  assert.equal(by.alibaba.note, 'Turn on Free Quota Only in Alibaba’s console first, or it bills automatically.');
  assert.equal(by.scaleway.note, 'Paid backup (EU, private) — set a spending cap in Scaleway too.');
  assert.deepEqual(by.scaleway.budget.limit, 1000000);
  const nv = s.test.providers.find((p) => p.id === 'nvidia');
  assert.equal(nv.note, 'Testing only — test accounts only. NVIDIA keeps what you send to improve its AI; never real member content.');
  assert.equal(s.test.providers.find((p) => p.id === 'cohere').note, 'Testing only — not for member content in public spaces.');
  assert.equal(JSON.stringify(s).includes('rg-test') || JSON.stringify(s).includes('nv-test'), false, 'no key value is ever answered');
});

test('Regolo answers through its OpenAI-compatible address with a Bearer key', async () => {
  await restAll(['regolo']);
  const r = await chat(ana);
  assert.deepEqual(r.body, { outcome: 'done' });
  const c = calls.find((x) => x.host === HOSTS.regolo);
  assert.equal(c.path, '/v1/chat/completions');
  assert.equal(c.auth, 'Bearer rg-test');
  assert.equal(c.body.model, 'gpt-oss-20b');
});

test('Regolo’s trial ends (402/403): it rests until the next UTC day; after 3 in a row Admin asks “Trial ended?”', async () => {
  const now = new Date('2026-12-12T15:00:00Z');
  assert.equal(failureKind({ status: 402 }, 'regolo'), 'limit');
  assert.equal(failureKind({ status: 403 }, 'regolo'), 'limit');
  assert.equal(restUntil('regolo', 'limit', { status: 403 }, now).toISOString(), nextMidnight('UTC', now).toISOString());
  await restAll(['regolo', 'gemini']);
  answers[HOSTS.regolo] = () => ({ status: 402, body: { error: { message: 'Trial expired' } } });
  for (let i = 0; i < 3; i++) {
    await w.db.prepare("update ai_failover_state set resting_until = null where provider = 'regolo'").run();
    assert.deepEqual((await chat(ana)).body, { outcome: 'done' }, 'Gemini answers instead');
  }
  const st = await one("select resting_until, reason, fail_count from ai_failover_state where provider = 'regolo'");
  assert.equal(st.reason, 'limit');
  assert.equal(st.fail_count, 3);
  assert.equal(st.resting_until.slice(11), '00:00:00.000Z');
  const regolo = (await get(admin, '/ai-failover')).body.providers.find((p) => p.id === 'regolo');
  assert.equal(regolo.trialEnded, true);
  // An answer clears the count.
  answers[HOSTS.regolo] = () => okOpenai('Back.');
  await w.db.prepare("update ai_failover_state set resting_until = null where provider = 'regolo'").run();
  await chat(ana);
  assert.equal((await one("select fail_count from ai_failover_state where provider = 'regolo'")).fail_count, 0);
});

test('Alibaba: 403 AllocationQuota.FreeTierOnly rests it 24 hours; 429 Throttling.RateQuota a minute', async () => {
  const now = new Date('2026-12-12T15:00:00Z');
  assert.equal(failureKind({ status: 403, code: 'AllocationQuota.FreeTierOnly' }, 'alibaba'), 'limit');
  assert.equal(failureKind({ status: 403, code: 'InvalidApiKey' }, 'alibaba'), 'key');
  assert.equal(restUntil('alibaba', 'limit', { status: 403, code: 'AllocationQuota.FreeTierOnly' }, now).toISOString(), '2026-12-13T15:00:00.000Z');
  assert.equal(restUntil('alibaba', 'limit', { status: 429, code: 'Throttling.RateQuota' }, now).toISOString(), '2026-12-12T15:01:00.000Z');
  await restAll(['alibaba', 'gemini']);
  answers[HOSTS.alibaba] = () => ({ status: 403, body: { error: { code: 'AllocationQuota.FreeTierOnly', message: 'The free tier of the model has been exhausted.' } } });
  assert.deepEqual((await chat(ana)).body, { outcome: 'done' });
  const st = await one("select resting_until, reason from ai_failover_state where provider = 'alibaba'");
  assert.equal(st.reason, 'limit');
  const hours = (Date.parse(st.resting_until) - Date.now()) / 3600e3;
  assert.ok(hours > 23.9 && hours <= 24, `rests about 24h, got ${hours}`);
  assert.equal(calls.find((c) => c.host === HOSTS.alibaba).path, '/compatible-mode/v1/chat/completions');
});

test('Scaleway counts its tokens and stops at the monthly budget; Admin shows usage against it', async () => {
  await restAll(['scaleway']);
  const small = await startWorker({ bindings: { ...KEYS, SCALEWAY_TOKEN_BUDGET_MONTH: '500' }, outbound });
  try {
    await small.db.batch([
      small.db.prepare("insert into profiles (id, email, display_name, handle, is_ai) values (?1, 'g@demo.invalid', 'Reel Guide', 'reelguide', 1)").bind(GUIDE),
      small.db.prepare("insert into guides (id, profile_id, is_default, guide_on, scope, chat_on) values (?1, ?2, 1, 1, 'community', 1)").bind(GUIDE_ROW, GUIDE),
      small.db.prepare('insert into guide_settings (id, guide_profile_id, guide_on, chat_daily_limit) values (1, ?1, 1, 200)').bind(GUIDE),
      small.db.prepare('insert into ai_settings (id) values (1)'),
      small.db.prepare("update community_modules set enabled = 1 where id = 'ai_failover'"),
      ...FREE_AIS.filter((p) => p !== 'scaleway').map((p) => small.db.prepare("insert into ai_failover_state (provider, resting_until, reason) values (?1, ?2, 'limit')")
        .bind(p, new Date(Date.now() + 3600e3).toISOString())),
    ]);
    const id = crypto.randomUUID(); const token = 'apscw' + 'q'.repeat(40);
    await small.db.batch([
      small.db.prepare("insert into profiles (id, email, display_name, handle, platform_role) values (?1, 'scw@example.test', 'Scw Admin', 'scwadmin', 'super_admin')").bind(id),
      small.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
      small.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
    ]);
    const boss = { id, token };
    const ask = async () => {
      const sent = await small.call('/guide/chat', { method: 'POST', token, body: { guide_profile: GUIDE, body: 'Lens advice?' } });
      return small.call('/guide/chat/answer', { method: 'POST', token, body: { jobId: sent.body.jobId } });
    };
    calls.length = 0;
    assert.deepEqual((await ask()).body, { outcome: 'done' });
    assert.equal(calls.filter((c) => c.host === HOSTS.scaleway).length, 1);
    assert.equal(calls.find((c) => c.host === HOSTS.scaleway).auth, 'Bearer scw-test');
    let s = (await small.call('/ai-failover', { token: boss.token })).body.providers.find((p) => p.id === 'scaleway');
    assert.deepEqual([s.budget.used, s.budget.limit], [340, 500]);
    // 340 + 340 passes the 500 budget: Scaleway answers once more, then it isn't called at all.
    await ask();
    calls.length = 0;
    const third = await ask();
    assert.notDeepEqual(third.body, { outcome: 'done' }, 'nobody was left to answer');
    assert.equal(calls.filter((c) => c.host === HOSTS.scaleway).length, 0, 'over budget: never called');
    s = (await small.call('/ai-failover', { token: boss.token })).body.providers.find((p) => p.id === 'scaleway');
    assert.equal(s.budget.used, 680);
  } finally { await small.mf.dispose(); }
});

test('TEST AIs, production config: NEVER chosen for a normal space, even with their keys set and every free AI resting', async () => {
  await setTestOn(true); // even with the Super Admin's switch on
  await restAll();
  for (const spaceId of [null, NORMAL_SPACE, PUBLIC_SPACE]) {
    const plan = await planChain(envOf(), { spaceId });
    assert.deepEqual(plan.ready, [], `no AI for space ${spaceId}`);
    assert.equal(plan.ready.some((x) => TEST_AIS.includes(x.provider)), false);
  }
  // A member's chat to the guide (no space): nobody answers, and Cohere/NVIDIA are never called.
  const r = await chat(ana);
  assert.notDeepEqual(r.body, { outcome: 'done' });
  assert.equal(calls.some((c) => TEST_HOSTS.includes(c.host)), false, 'no test AI is ever called');
  // A space marked public can't become a test space, so it never gets them either.
  const refused = await post(admin, '/ai-failover/test-space', { spaceId: PUBLIC_SPACE, on: true });
  assert.deepEqual(refused.body.errors, ['Only a private group can be an AI test space.']);
  assert.equal((await planChain(envOf(), { spaceId: PUBLIC_SPACE })).ready.length, 0);
});

test('TEST AIs: only in a marked AI test space with the switch on, or where AI_TEST_PROVIDERS_ALLOWED=on; always after the free AIs', async () => {
  // Switch off: not even in a test space, nor in a test environment.
  await w.db.prepare('update spaces set ai_test_space = 1 where id = ?1').bind(TEST_SPACE).run();
  assert.equal((await planChain(envOf(), { spaceId: TEST_SPACE })).ready.some((x) => TEST_AIS.includes(x.provider)), false);
  assert.equal((await planChain(envOf({ AI_TEST_PROVIDERS_ALLOWED: 'on' }))).ready.some((x) => TEST_AIS.includes(x.provider)), false);
  // Switch on: the marked test space gets them, after every free AI and Scaleway.
  await setTestOn(true);
  const inTest = (await planChain(envOf(), { spaceId: TEST_SPACE })).ready.map((x) => x.provider);
  assert.deepEqual(inTest, [...FREE_AIS, ...TEST_AIS]);
  // A normal private space next to it still doesn't.
  assert.deepEqual((await planChain(envOf(), { spaceId: NORMAL_SPACE })).ready.map((x) => x.provider), FREE_AIS);
  // Staging/dev (AI_TEST_PROVIDERS_ALLOWED=on): any request may reach them, still last.
  assert.deepEqual((await planChain(envOf({ AI_TEST_PROVIDERS_ALLOWED: 'on' }), { spaceId: NORMAL_SPACE })).ready.map((x) => x.provider), [...FREE_AIS, ...TEST_AIS]);
  assert.equal((await planChain(envOf({ AI_TEST_PROVIDERS_ALLOWED: 'yes' }), { spaceId: NORMAL_SPACE })).ready.some((x) => TEST_AIS.includes(x.provider)), false, 'only "on"');
  // In the test space with every free AI resting, Cohere answers through its OpenAI-compatible address.
  await restAll();
  const plan = await planChain(envOf(), { spaceId: TEST_SPACE });
  assert.deepEqual(plan.ready.map((x) => [x.provider, x.model]), [['cohere', 'command-r7b-12-2024'], ['nvidia', 'meta/llama-3.1-8b-instruct']]);
});

test('Marking an AI test space: Super Admin only, private groups only, audited, listed on the card', async () => {
  assert.equal((await post(ana, '/ai-failover/test-space', { spaceId: TEST_SPACE, on: true })).status, 403);
  assert.deepEqual((await post(admin, '/ai-failover/test-space', { spaceId: 'nope', on: true })).body.errors, ['That space can’t be found.']);
  assert.deepEqual((await post(admin, '/ai-failover/test-space', { spaceId: TEST_SPACE, on: 'yes' })).body.errors, ['An AI test space is on or off.']);
  const ok = await post(admin, '/ai-failover/test-space', { spaceId: TEST_SPACE, on: true });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.deepEqual(ok.body.test.spaces, [{ id: TEST_SPACE, name: 'AI Sandbox' }]);
  assert.deepEqual(ok.body.test.groups, [{ id: TEST_SPACE, name: 'AI Sandbox', on: true }, { id: NORMAL_SPACE, name: 'Editing Room', on: false }], 'only private groups are offered');
  assert.equal((await one("select summary from audit_log where summary like '%AI test space' order by id desc limit 1")).summary, 'Marked AI Sandbox as an AI test space');
  const on = await post(admin, '/ai-failover', { testOn: true });
  assert.equal(on.body.test.on, true);
  assert.equal(on.body.test.envAllowed, false, 'production config: no AI_TEST_PROVIDERS_ALLOWED');
  const off = await post(admin, '/ai-failover/test-space', { spaceId: TEST_SPACE, on: false });
  assert.deepEqual(off.body.test.spaces, []);
});

test('only dev sets AI_TEST_PROVIDERS_ALLOWED: never staging (live until cutover) or production', async () => {
  const { readFileSync } = await import('node:fs');
  const raw = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  const cfg = JSON.parse(raw.replace(/^\s*\/\/.*$/gm, '').replace(/,(\s*[}\]])/g, '$1'));
  assert.equal(cfg.env.production.vars.AI_TEST_PROVIDERS_ALLOWED, undefined);
  assert.equal(cfg.env.staging.vars.AI_TEST_PROVIDERS_ALLOWED, undefined);
  assert.equal(cfg.vars.AI_TEST_PROVIDERS_ALLOWED, 'on');
  for (const k of ['REGOLO_API_KEY', 'DASHSCOPE_API_KEY', 'SCW_SECRET_KEY', 'COHERE_API_KEY', 'NVIDIA_API_KEY']) assert.equal(raw.includes(`"${k}"`), false, `${k} is a secret, never in config`);
});
