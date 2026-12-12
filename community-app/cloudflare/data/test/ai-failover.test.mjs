// The free AI switcher (src/modules/aiFailover.js, migrations/0031_ai_failover.sql): off by default, the Super Admin's
// card, and a guide chat moving from one free AI to the next when one says its free use is used up. No test reaches the
// internet: every AI is answered by a stand-in (Miniflare's outboundService).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { nextMidnight, restUntil, failureKind, MODEL_RULES } from '../src/modules/aiFailover.js';

const GUIDE = 'af000000-0000-4000-8000-000000000001';
const GUIDE_ROW = 'af000000-0000-4000-8000-000000000002';

let w;
let n = 0;
const calls = [];
// Per host: a function answering { status, body, headers }.
const answers = {};
const okOpenai = (text = 'Glad you asked.') => ({ body: { choices: [{ message: { content: text }, finish_reason: 'stop' }], usage: { prompt_tokens: 300, completion_tokens: 40 } } });
const okGemini = (text = 'Hello from Gemini.') => ({ body: { candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 300, candidatesTokenCount: 40 } } });
const okClaude = (text = 'Hello from Claude.') => ({ body: { stop_reason: 'end_turn', content: [{ type: 'text', text }], usage: { input_tokens: 300, output_tokens: 40 } } });
/** The new AIs (migration 0035) have no key here, so they are never asked; the older tests keep Gemini first. */
const NEW = ['regolo', 'alibaba', 'scaleway'];
const ORDER = (...first) => [...first, ...NEW];
const reset = () => {
  answers['generativelanguage.googleapis.com'] = () => okGemini();
  answers['api.groq.com'] = () => okOpenai('Hello from Groq.');
  answers['api.cloudflare.com'] = () => okOpenai('Hello from Workers AI.');
  answers['openrouter.ai'] = () => okOpenai('Hello from OpenRouter.');
  answers['api.anthropic.com'] = () => okClaude();
};
const outbound = async (req) => {
  const url = new URL(req.url);
  const body = await req.json().catch(() => null);
  calls.push({ host: url.hostname, path: url.pathname, headers: Object.fromEntries(req.headers), body });
  const a = (answers[url.hostname] ?? (() => ({ status: 404, body: {} })))(body);
  return new Response(JSON.stringify(a.body), { status: a.status ?? 200, headers: { 'Content-Type': 'application/json', ...(a.headers ?? {}) } });
};

async function person({ name, handle, role = 'member' }) {
  const id = crypto.randomUUID();
  const token = 'af' + String(++n).padStart(4, '0') + 'k'.repeat(40);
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
const all = async (sql, ...b) => (await w.db.prepare(sql).bind(...b).all()).results;
const switchOn = (on) => w.db.prepare("update community_modules set enabled = ?1 where id = 'ai_failover'").bind(on ? 1 : 0).run();
/** A member's chat message to the guide, answered now. */
async function chat(who, text = 'Any tips for sound?') {
  const sent = await post(who, '/guide/chat', { guide_profile: GUIDE, body: text });
  assert.equal(sent.body.status, 'sent', JSON.stringify(sent.body));
  return { job: sent.body.jobId, r: await post(who, '/guide/chat/answer', { jobId: sent.body.jobId }) };
}

let admin; let ana;

before(async () => {
  reset();
  w = await startWorker({
    bindings: {
      AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789', APP_ORIGIN: 'https://community.example', ANTHROPIC_API_KEY: 'sk-ant-test',
      GEMINI_API_KEY: 'gm-test', GROQ_API_KEY: 'gq-test', OPENROUTER_API_KEY: 'or-test', CLOUDFLARE_ACCOUNT_ID: 'acc123', CLOUDFLARE_AI_TOKEN: 'cf-ai-test',
    },
    outbound,
  });
  await w.db.batch([
    w.db.prepare("insert into profiles (id, email, display_name, handle, is_ai) values (?1, 'g@demo.invalid', 'Reel Guide', 'reelguide', 1)").bind(GUIDE),
    w.db.prepare("insert into guides (id, profile_id, is_default, guide_on, scope, chat_on) values (?1, ?2, 1, 1, 'community', 1)").bind(GUIDE_ROW, GUIDE),
    w.db.prepare('insert into guide_settings (id, guide_profile_id, guide_on, chat_daily_limit) values (1, ?1, 1, 200)').bind(GUIDE),
    w.db.prepare('insert into ai_settings (id) values (1)'),
  ]);
  admin = await person({ name: 'Joey Admin', handle: 'joeyadmin', role: 'super_admin' });
  ana = await person({ name: 'Ana Reyes', handle: 'anareyes' });
});
after(() => w?.mf.dispose());

test('the switch starts off, and while it is off the site asks only the provider picked in the AI provider card', async () => {
  assert.equal((await one("select enabled from community_modules where id = 'ai_failover'")).enabled, 0);
  const s = await get(admin, '/ai-failover');
  assert.equal(s.status, 200);
  assert.equal(s.body.on, false);
  assert.equal(s.body.allowPaid, false);
  // Migration 0035's default order: Workers AI first, Scaleway (the paid backup) last.
  assert.deepEqual(s.body.providers.map((p) => [p.id, p.model, p.on, p.connected]), [
    ['workers_ai', '@cf/meta/llama-3.3-70b-instruct-fp8-fast', true, true], ['groq', 'openai/gpt-oss-120b', true, true],
    ['regolo', 'gpt-oss-20b', true, false], ['alibaba', 'qwen-flash', true, false],
    ['gemini', 'gemini-3.5-flash', true, true], ['openrouter', 'openrouter/free', true, true],
    ['scaleway', 'mistral-small-3.2-24b-instruct-2506', true, false],
  ]);
  assert.deepEqual(s.body.providers[0].keyNames, ['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_AI_TOKEN']);
  assert.deepEqual(s.body.test.providers.map((p) => [p.id, p.connected]), [['cohere', false], ['nvidia', false]]);
  assert.equal(s.body.test.on, false);
  assert.equal(JSON.stringify(s.body).includes('gm-test'), false, 'no key value is ever answered');
  calls.length = 0;
  const { r } = await chat(ana);
  assert.deepEqual(r.body, { outcome: 'done' });
  assert.deepEqual(calls.map((c) => c.host), ['api.anthropic.com'], 'the AI provider card’s provider, as before');
  assert.equal((await one('select count(*) as n from ai_failover_log')).n, 0);
});

test('only the Super Admin sees and changes the switcher, and every value is checked', async () => {
  assert.equal((await get(ana, '/ai-failover')).status, 403);
  assert.equal((await get(null, '/ai-failover')).status, 401);
  assert.equal((await post(ana, '/ai-failover', { allowPaid: true })).status, 403);
  const errs = async (body) => (await post(admin, '/ai-failover', body)).body.errors;
  assert.deepEqual(await errs({ order: ['gemini', 'groq'] }), ['List each free AI once.']);
  assert.deepEqual(await errs({ order: ORDER('gemini', 'gemini', 'groq', 'openrouter') }), ['List each free AI once.']);
  assert.deepEqual(await errs({ order: ORDER('anthropic', 'groq', 'workers_ai', 'openrouter') }), ['List each free AI once.']);
  assert.deepEqual(await errs({ order: ['gemini', 'groq', 'workers_ai', 'openrouter'] }), ['List each free AI once.'], 'the new AIs must be listed too');
  assert.deepEqual(await errs({ skipped: ['anthropic'] }), ['Only a free or test AI can be skipped.']);
  assert.deepEqual(await errs({ allowPaid: 'yes' }), ['Allow paid is on or off.']);
  assert.deepEqual(await errs({ models: { openrouter: 'meta-llama/llama-3.3-70b-instruct' } }), ['Use openrouter/free or a model name ending in :free, so OpenRouter never charges.']);
  assert.deepEqual(await errs({ models: { workers_ai: 'llama' } }), [MODEL_RULES.workers_ai[1]]);
  assert.deepEqual(await errs({ models: { anthropic: 'claude-haiku-5-5' } }), ['Only a free or test AI’s model is set here.']);
  assert.deepEqual(await errs({ testOn: 'yes' }), ['The test AIs are on or off.']);
  const ok = await post(admin, '/ai-failover', { order: ORDER('groq', 'gemini', 'workers_ai', 'openrouter'), models: { openrouter: 'google/gemma-4-31b-it:free', regolo: 'qwen3.5-9b' } });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.deepEqual(ok.body.providers.map((p) => p.id), ORDER('groq', 'gemini', 'workers_ai', 'openrouter'));
  assert.equal(ok.body.providers[3].model, 'google/gemma-4-31b-it:free');
  assert.equal(ok.body.providers[4].model, 'qwen3.5-9b', 'a new AI’s model is kept in the JSON models');
  const audit = await one("select area, summary, before, after from audit_log where summary = 'Changed the free AI switcher' order by id desc limit 1");
  assert.equal(audit.area, 'ai');
  assert.deepEqual(JSON.parse(audit.before).order, ['workers_ai', 'groq', 'regolo', 'alibaba', 'gemini', 'openrouter', 'scaleway']);
  assert.deepEqual(JSON.parse(audit.after).order, ORDER('groq', 'gemini', 'workers_ai', 'openrouter'));
  await post(admin, '/ai-failover', { order: ORDER('gemini', 'groq', 'workers_ai', 'openrouter'), models: { openrouter: 'openrouter/free', regolo: 'gpt-oss-20b' } });
});

test('switched on: Gemini answers first, and a free AI’s answer costs nothing', async () => {
  await switchOn(true);
  await w.db.prepare('delete from ai_usage').run();
  calls.length = 0;
  const { r } = await chat(ana);
  assert.deepEqual(r.body, { outcome: 'done' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].host, 'generativelanguage.googleapis.com');
  assert.equal(calls[0].path, '/v1beta/models/gemini-3.5-flash:generateContent');
  assert.equal(calls[0].headers['x-goog-api-key'], 'gm-test');
  const usage = await one("select calls, input_tokens, output_tokens, cost_usd from ai_usage where feature = 'guide'");
  assert.deepEqual([usage.calls, usage.input_tokens, usage.output_tokens, usage.cost_usd], [1, 300, 40, 0]);
  const log = await all('select provider, event, feature from ai_failover_log order by id');
  assert.deepEqual(log.at(-1), { provider: 'gemini', event: 'answered', feature: 'guide' });
});

test('Gemini’s daily free use runs out: it rests until midnight Pacific and Groq answers; the next chat skips Gemini', async () => {
  answers['generativelanguage.googleapis.com'] = () => ({ status: 429, body: { error: { code: 429, status: 'RESOURCE_EXHAUSTED', details: [
    { '@type': 'type.googleapis.com/google.rpc.QuotaFailure', violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }] },
    { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '40s' },
  ] } } });
  calls.length = 0;
  const { r } = await chat(ana);
  assert.deepEqual(r.body, { outcome: 'done' });
  assert.deepEqual(calls.map((c) => c.host), ['generativelanguage.googleapis.com', 'api.groq.com']);
  const g = calls[1];
  assert.equal(g.path, '/openai/v1/chat/completions');
  assert.equal(g.headers.authorization, 'Bearer gq-test');
  assert.equal(g.body.model, 'openai/gpt-oss-120b');
  assert.equal(g.body.messages[0].role, 'system');
  assert.match(g.body.messages[0].content, /You are Reel Guide/);
  const st = await one("select resting_until, reason from ai_failover_state where provider = 'gemini'");
  assert.equal(st.reason, 'limit');
  assert.equal(new Date(st.resting_until).getUTCMinutes(), 0);
  assert.ok([7, 8].includes(new Date(st.resting_until).getUTCHours()), 'midnight Pacific is 07:00 or 08:00 UTC');
  const log = await all('select provider, event from ai_failover_log order by id desc limit 2');
  assert.deepEqual(log.reverse(), [{ provider: 'gemini', event: 'limit' }, { provider: 'groq', event: 'answered' }]);
  const card = await get(admin, '/ai-failover');
  assert.equal(card.body.providers[0].restingUntil, st.resting_until);
  assert.equal(card.body.providers[0].reason, 'limit');

  calls.length = 0;
  await chat(ana, 'And lights?');
  assert.deepEqual(calls.map((c) => c.host), ['api.groq.com'], 'Gemini rests');
});

test('Groq’s limit uses its retry-after; Workers AI answers through its OpenAI-compatible address', async () => {
  answers['api.groq.com'] = () => ({ status: 429, body: { error: { message: 'Rate limit reached' } }, headers: { 'retry-after': '30' } });
  calls.length = 0;
  const t0 = Date.now();
  const { r } = await chat(ana, 'What about a camera?');
  assert.deepEqual(r.body, { outcome: 'done' });
  assert.deepEqual(calls.map((c) => c.host), ['api.groq.com', 'api.cloudflare.com']);
  assert.equal(calls[1].path, '/client/v4/accounts/acc123/ai/v1/chat/completions');
  assert.equal(calls[1].headers.authorization, 'Bearer cf-ai-test');
  assert.equal(calls[1].body.model, '@cf/meta/llama-3.3-70b-instruct-fp8-fast');
  const until = Date.parse((await one("select resting_until from ai_failover_state where provider = 'groq'")).resting_until);
  assert.ok(until >= t0 + 29e3 && until <= Date.now() + 31e3, 'rests about 30 seconds');
});

test('a skipped AI is never asked; a wrong key rests an hour; OpenRouter answers with a free model only', async () => {
  await post(admin, '/ai-failover', { skipped: ['workers_ai'] });
  calls.length = 0;
  answers['openrouter.ai'] = () => ({ status: 401, body: { error: { message: 'No auth' } } });
  const { r } = await chat(ana, 'Editing software?');
  assert.equal(r.status, 503);
  assert.equal(r.body.outcome, 'all_resting');
  assert.match(r.body.error, /^Every AI in the free AI switcher is used up for now; the first is back at /);
  assert.deepEqual(calls.map((c) => c.host), ['openrouter.ai'], 'Gemini and Groq rest, Workers AI is skipped, the paid AI is off');
  assert.equal(calls[0].body.model, 'openrouter/free');
  const st = await one("select reason, resting_until from ai_failover_state where provider = 'openrouter'");
  assert.equal(st.reason, 'key');
  assert.ok(Date.parse(st.resting_until) > Date.now() + 59 * 60e3);
  const job = await one("select status, last_error from guide_jobs where kind = 'chat' order by id desc limit 1");
  assert.equal(job.status, 'queued', 'the chat waits for an AI to come back');
  assert.match(job.last_error, /used up for now/);
  assert.equal((await one("select event from ai_failover_log order by id desc limit 1")).event, 'none_left');
  const run = await post(admin, '/guide/run');
  assert.equal(run.status, 503);
  assert.equal(run.body.resting, true);
});

test('"Allow paid" lets the paid AI answer last, at its own prices; waking clears every rest', async () => {
  await post(admin, '/ai-failover', { allowPaid: true });
  await w.db.prepare('delete from ai_usage').run();
  calls.length = 0;
  const { r } = await chat(ana, 'Any festival tips?');
  assert.deepEqual(r.body, { outcome: 'done' });
  assert.deepEqual(calls.map((c) => c.host), ['api.anthropic.com']);
  const usage = await one("select cost_usd from ai_usage where feature = 'guide'");
  assert.ok(Math.abs(usage.cost_usd - (300 * 0.1 + 40 * 0.5) / 1e6) < 1e-12, 'priced at Claude’s prices');
  await post(admin, '/ai-failover', { allowPaid: false, skipped: [] });

  reset();
  assert.equal((await post(ana, '/ai-failover/wake')).status, 403);
  const woke = await post(admin, '/ai-failover/wake');
  assert.equal(woke.status, 200);
  assert.ok(woke.body.providers.every((p) => p.restingUntil === null));
  calls.length = 0;
  await chat(ana, 'Back to Gemini?');
  assert.deepEqual(calls.map((c) => c.host), ['generativelanguage.googleapis.com']);
});

test('the support helper goes through the switcher too, tools and all', async () => {
  await w.db.prepare("insert or replace into support_settings (id, helper_on, help_text, helper_name) values (1, 1, 'Help is in Settings.', 'Help Bot')").run();
  answers['generativelanguage.googleapis.com'] = () => ({ status: 429, body: { error: { code: 429, details: [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '20s' }] } } });
  const chatId = (await post(ana, '/support/chats', { first_message: 'How do I change my photo?', subject: '' })).body;
  calls.length = 0;
  const r = await post(ana, `/support/chats/${chatId}/helper`);
  assert.equal(r.body.answered, true, JSON.stringify(r.body));
  assert.deepEqual(calls.map((c) => c.host), ['generativelanguage.googleapis.com', 'api.groq.com']);
  assert.deepEqual(calls[1].body.tools.map((t) => t.function.name), ['file_bug_report', 'ask_for_person']);
  const until = Date.parse((await one("select resting_until from ai_failover_state where provider = 'gemini'")).resting_until);
  assert.ok(until < Date.now() + 60e3, 'a per-minute limit rests for Google’s delay, not until midnight');
  assert.equal((await one("select feature from ai_failover_log where event = 'answered' order by id desc limit 1")).feature, 'support');
});

test('when used-up AIs come back, and how failures are read', () => {
  // December: Pacific is UTC-8. March 8, 2026: clocks go forward at 2 AM, but midnight that day is still PST.
  assert.equal(nextMidnight('America/Los_Angeles', new Date('2026-12-03T16:00:00Z')).toISOString(), '2026-12-04T08:00:00.000Z');
  assert.equal(nextMidnight('America/Los_Angeles', new Date('2026-03-07T20:00:00Z')).toISOString(), '2026-03-08T08:00:00.000Z');
  assert.equal(nextMidnight('America/Los_Angeles', new Date('2026-07-01T06:30:00Z')).toISOString(), '2026-07-01T07:00:00.000Z');
  assert.equal(nextMidnight('UTC', new Date('2026-12-03T23:59:00Z')).toISOString(), '2026-12-04T00:00:00.000Z');
  const now = new Date('2026-12-03T16:00:00Z');
  assert.equal(restUntil('workers_ai', 'limit', {}, now).toISOString(), '2026-12-04T00:00:00.000Z');
  assert.equal(restUntil('openrouter', 'limit', { resetAt: new Date('2026-12-03T17:00:00Z') }, now).toISOString(), '2026-12-03T17:00:00.000Z');
  assert.equal(restUntil('gemini', 'limit', { retryAfterSeconds: 40, daily: true }, now).toISOString(), '2026-12-04T08:00:00.000Z');
  assert.equal(restUntil('groq', 'limit', { retryAfterSeconds: 999999 }, now).getTime(), now.getTime() + 26 * 3600e3, 'never longer than 26 hours');
  assert.equal(restUntil('groq', 'trouble', {}, now).getTime(), now.getTime() + 120e3);
  assert.deepEqual([429, 402, 401, 403, 500, undefined].map((status) => failureKind({ status })), ['limit', 'limit', 'key', 'key', 'trouble', 'trouble']);
  assert.deepEqual([400, 413, 422].map((status) => failureKind({ status })), ['request', 'request', 'request'], 'a bad request rests nobody');
  assert.deepEqual(['openrouter', 'groq', 'gemini', 'workers_ai'].map((p) => failureKind({ status: 402 }, p)), ['limit', 'limit', 'key', 'key'], '402 is billing trouble for Gemini and Workers AI');
});

test('a request no AI could take (400) rests nobody and asks nobody else', async () => {
  reset();
  await switchOn(true);
  await w.db.prepare('delete from ai_failover_state').run();
  answers['generativelanguage.googleapis.com'] = () => ({ status: 400, body: { error: { code: 400, message: 'Request too long' } } });
  calls.length = 0;
  const { r } = await chat(ana);
  assert.equal(r.status, 502);
  assert.equal(r.body.outcome, 'api_error');
  assert.deepEqual(calls.map((c) => c.host), ['generativelanguage.googleapis.com'], 'Groq was not asked');
  assert.equal((await all('select * from ai_failover_state where resting_until is not null')).length, 0);
  reset();
});
