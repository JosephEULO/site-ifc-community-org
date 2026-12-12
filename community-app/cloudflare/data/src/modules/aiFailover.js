// The free AI switcher (Joey, Dec 3, 2026: "Can we create a govenator that will automatically switch to another free ai
// when we max the useage for a current free ai ?"). Switch ai_failover, off to start (migrations/0031_ai_failover.sql).
//
// While it's on, the AI guides and the support helper ask the free AIs in the order set in Admin. When one answers that its
// free use is used up (429, or OpenRouter's 402), it rests until its own reset and the next one is asked:
// - Google Gemini: free daily requests reset at midnight Pacific time (ai.google.dev, Rate limits); a per-minute limit
//   rests for the delay Google gives.
// - Groq: the delay in its retry-after header (console.groq.com, Rate limits).
// - Cloudflare Workers AI: the free daily allocation resets at 00:00 UTC (developers.cloudflare.com, Workers AI pricing).
// - OpenRouter's free models: its reset header, else 00:00 UTC.
// - Regolo.ai (30-day trial): a 402/403 or quota answer rests it until the next UTC day; after 3 in a row Admin asks
//   "Trial ended?".
// - Alibaba Model Studio (Singapore): 403 AllocationQuota.FreeTierOnly (Free Quota Only on, the model's free quota used
//   up) rests it 24 hours; 429 Throttling.RateQuota a minute.
// - Scaleway: billed after its one-time free tokens instead of answering 429, so it stops itself at a local monthly
//   token budget (SCALEWAY_TOKEN_BUDGET_MONTH, default 1,000,000), counted from each answer's usage.
// A wrong or missing key rests the AI an hour; any other failure two minutes. A paid AI (Claude, OpenAI) is asked only
// when "Allow paid" is on, and only after every free one. Keys are Cloudflare secrets, never stored or shown here.
//
// TEST AIs (Cohere trial, NVIDIA NIM): their terms forbid production use, and NVIDIA keeps what it is sent to improve its
// AI. They are asked only when the Super Admin has switched them on AND the request comes either from a guide in a space
// marked "AI test space" (a private group) or from an environment that sets AI_TEST_PROVIDERS_ALLOWED=on (dev only;
// never staging, which is live until cutover, or production). Even then they come after the free AIs, never instead of them.
import { superAdmin } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';
import { auditStatement } from '../audit.js';

/** The free AIs (and Scaleway, the paid backup on a token budget), in their default order. */
export const FREE_AIS = ['workers_ai', 'groq', 'regolo', 'alibaba', 'gemini', 'openrouter', 'scaleway'];
export const TEST_AIS = ['cohere', 'nvidia'];
export const PAID_AIS = ['anthropic', 'openai'];
/** The first four keep their own model column; the rest keep their model in ai_failover_settings.models (JSON). */
const MODEL_COLUMNS = ['gemini', 'groq', 'workers_ai', 'openrouter'];
export const AI_LABELS = {
  gemini: 'Google Gemini', groq: 'Groq', workers_ai: 'Cloudflare Workers AI', openrouter: 'OpenRouter free models', regolo: 'Regolo.ai',
  alibaba: 'Alibaba Model Studio', scaleway: 'Scaleway', cohere: 'Cohere (trial)', nvidia: 'NVIDIA NIM', anthropic: 'the Claude API', openai: 'OpenAI',
};
/** What Admin must know about an AI before using it (the owner's words where given). */
export const AI_NOTES = {
  gemini: 'Gemini’s free tier may use members’ questions to improve Google’s products and train its AI.',
  openrouter: 'Some OpenRouter free models may use prompts for training; keep training off in OpenRouter’s privacy settings.',
  regolo: 'Free 30-day trial (no card), EU, no data kept. When the trial ends it rests each day; after repeated failures this card asks “Trial ended?”.',
  alibaba: 'Turn on Free Quota Only in Alibaba’s console first, or it bills automatically.',
  scaleway: 'Paid backup (EU, private) — set a spending cap in Scaleway too.',
  cohere: 'Testing only — not for member content in public spaces.',
  nvidia: 'Testing only — test accounts only. NVIDIA keeps what you send to improve its AI; never real member content.',
};
/** Model names each AI takes (OpenRouter only its free ones, so nothing is ever charged there). */
export const MODEL_RULES = {
  gemini: [/^gemini-[a-z0-9.-]{3,60}$/, 'A Gemini model name starts with gemini-, like gemini-3.5-flash.'],
  groq: [/^[a-z0-9][a-z0-9._/-]{1,80}$/, 'A Groq model name is written like openai/gpt-oss-120b.'],
  workers_ai: [/^@cf\/[a-z0-9._-]+\/[a-z0-9._-]{2,80}$/, 'A Workers AI model name starts with @cf/, like @cf/meta/llama-3.3-70b-instruct-fp8-fast.'],
  openrouter: [/^(openrouter\/free|[a-z0-9][a-z0-9._-]*\/[a-z0-9._-]{1,80}:free)$/, 'Use openrouter/free or a model name ending in :free, so OpenRouter never charges.'],
  regolo: [/^[A-Za-z0-9][A-Za-z0-9._:/-]{1,100}$/, 'A Regolo model name is written like gpt-oss-20b.'],
  alibaba: [/^[A-Za-z0-9][A-Za-z0-9._:/-]{1,100}$/, 'An Alibaba model name is written like qwen-flash.'],
  scaleway: [/^[A-Za-z0-9][A-Za-z0-9._:/-]{1,100}$/, 'A Scaleway model name is written like mistral-small-3.2-24b-instruct-2506.'],
  cohere: [/^[A-Za-z0-9][A-Za-z0-9._:/-]{1,100}$/, 'A Cohere model name is written like command-r7b-12-2024.'],
  nvidia: [/^[A-Za-z0-9][A-Za-z0-9._:/-]{1,100}$/, 'An NVIDIA model name is written like meta/llama-3.1-8b-instruct.'],
};
/** Default models (from each provider's docs, Dec 12, 2026); Admin can change them. */
export const DEFAULT_MODELS = {
  gemini: 'gemini-3.5-flash', groq: 'openai/gpt-oss-120b', workers_ai: '@cf/meta/llama-3.3-70b-instruct-fp8-fast', openrouter: 'openrouter/free',
  regolo: 'gpt-oss-20b', alibaba: 'qwen-flash', scaleway: 'mistral-small-3.2-24b-instruct-2506', cohere: 'command-r7b-12-2024', nvidia: 'meta/llama-3.1-8b-instruct',
};
const DEFAULT_SETTINGS = {
  id: 1, provider_order: JSON.stringify(FREE_AIS), skipped: '[]', allow_paid: 0, gemini_model: DEFAULT_MODELS.gemini, groq_model: DEFAULT_MODELS.groq,
  workers_ai_model: DEFAULT_MODELS.workers_ai, openrouter_model: DEFAULT_MODELS.openrouter, models: '{}', test_ais_on: 0, updated_at: null, updated_by: null,
};
const SCALEWAY_BUDGET_DEFAULT = 1_000_000;
/** After this many failures in a row, Admin asks whether Regolo's trial ended. */
const TRIAL_ENDED_AFTER = 3;
const REST_FOR_KEY_MS = 60 * 60e3;
const REST_FOR_TROUBLE_MS = 2 * 60e3;
const REST_LIMIT_MAX_MS = 26 * 60 * 60e3;
const LOG_KEEP = 200;

/** Switch ai_failover: a missing row reads as off. */
export async function failoverOn(env) {
  const row = await env.DB.prepare("select enabled from community_modules where id = 'ai_failover'").first();
  return row?.enabled === 1;
}

const settingsRow = async (env) => (await env.DB.prepare('select * from ai_failover_settings where id = 1').first()) ?? DEFAULT_SETTINGS;
const parseList = (text) => { try { const v = JSON.parse(text); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []; } catch { return []; } };
const parseObject = (text) => { try { const v = JSON.parse(text ?? '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; } };
/** An AI's model: its own column for the first four, else the JSON models, else the default. */
export function modelOf(s, p) {
  if (MODEL_COLUMNS.includes(p)) return s[`${p}_model`] ?? DEFAULT_MODELS[p];
  const m = parseObject(s.models)[p];
  return typeof m === 'string' && m ? m : DEFAULT_MODELS[p];
}
/** The saved order, with any free AI it lacks added at the end (so a new one is never lost). */
const orderOf = (s) => { const o = parseList(s.provider_order).filter((p) => FREE_AIS.includes(p)); return [...new Set([...o, ...FREE_AIS])]; };

const text = (env, name) => (typeof env[name] === 'string' && env[name].trim() !== '' ? env[name].trim() : null);
/** What an AI needs from the environment, or null when something is missing. The values never leave the call that uses them. */
export function credentialsFor(env, provider) {
  switch (provider) {
    case 'gemini': { const k = text(env, 'GEMINI_API_KEY'); return k ? { apiKey: k } : null; }
    case 'groq': { const k = text(env, 'GROQ_API_KEY'); return k ? { apiKey: k } : null; }
    case 'openrouter': { const k = text(env, 'OPENROUTER_API_KEY'); return k ? { apiKey: k } : null; }
    case 'workers_ai': {
      const a = text(env, 'CLOUDFLARE_ACCOUNT_ID'); const k = text(env, 'CLOUDFLARE_AI_TOKEN');
      return a && k ? { apiKey: k, accountId: a } : null;
    }
    case 'regolo': { const k = text(env, 'REGOLO_API_KEY'); return k ? { apiKey: k } : null; }
    case 'alibaba': { const k = text(env, 'DASHSCOPE_API_KEY'); return k ? { apiKey: k } : null; }
    case 'scaleway': { const k = text(env, 'SCW_SECRET_KEY'); return k ? { apiKey: k } : null; }
    case 'cohere': { const k = text(env, 'COHERE_API_KEY'); return k ? { apiKey: k } : null; }
    case 'nvidia': { const k = text(env, 'NVIDIA_API_KEY'); return k ? { apiKey: k } : null; }
    case 'anthropic': { const k = text(env, 'ANTHROPIC_API_KEY'); return k ? { apiKey: k } : null; }
    case 'openai': { const k = text(env, 'OPENAI_API_KEY'); return k ? { apiKey: k } : null; }
    default: return null;
  }
}
/** The names of what each AI needs, for Admin's "add this key" line. */
export const KEY_NAMES = {
  gemini: ['GEMINI_API_KEY'], groq: ['GROQ_API_KEY'], openrouter: ['OPENROUTER_API_KEY'], workers_ai: ['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_AI_TOKEN'],
  regolo: ['REGOLO_API_KEY'], alibaba: ['DASHSCOPE_API_KEY'], scaleway: ['SCW_SECRET_KEY'], cohere: ['COHERE_API_KEY'], nvidia: ['NVIDIA_API_KEY'],
  anthropic: ['ANTHROPIC_API_KEY'], openai: ['OPENAI_API_KEY'],
};

// Scaleway's monthly token budget -----------------------------------------------------------------------------------------

const utcMonth = (d = new Date()) => d.toISOString().slice(0, 7);
export function scalewayBudget(env) {
  const n = Number(String(env?.SCALEWAY_TOKEN_BUDGET_MONTH ?? '').trim());
  return Number.isInteger(n) && n > 0 ? n : SCALEWAY_BUDGET_DEFAULT;
}
async function tokensThisMonth(env, provider) {
  return Number((await env.DB.prepare('select tokens from ai_provider_tokens where provider = ?1 and month = ?2').bind(provider, utcMonth()).first())?.tokens ?? 0);
}
const addTokensStatement = (env, provider, n) => env.DB.prepare(`insert into ai_provider_tokens (provider, month, tokens) values (?1, ?2, ?3)
  on conflict (provider, month) do update set tokens = tokens + excluded.tokens`).bind(provider, utcMonth(), n);
/** AIs with a local budget: provider → { used, budget }. */
const BUDGETED = ['scaleway'];

// Test AIs: where they may answer ---------------------------------------------------------------------------------------

/** The environment allows test AIs (dev only). Staging and production never set AI_TEST_PROVIDERS_ALLOWED. */
export const testEnvAllowed = (env) => String(env?.AI_TEST_PROVIDERS_ALLOWED ?? '').trim().toLowerCase() === 'on';
/** A private group the Super Admin marked "AI test space". */
export async function isTestSpace(env, spaceId) {
  if (!spaceId) return false;
  return Boolean(await env.DB.prepare("select 1 from spaces where id = ?1 and ai_test_space = 1 and visibility = 'private' and kind = 'group' and trashed_at is null").bind(spaceId).first());
}
/** Whether a test AI may answer this request: switched on by the Super Admin, and a test space or a test environment. */
export async function testAisAllowed(env, s, spaceId) {
  if (s.test_ais_on !== 1) return false;
  return testEnvAllowed(env) || (await isTestSpace(env, spaceId));
}

async function stateMap(env) {
  const rows = (await env.DB.prepare('select * from ai_failover_state').all()).results ?? [];
  return new Map(rows.map((r) => [r.provider, r]));
}
const restingNow = (st, now) => Boolean(st?.resting_until && st.resting_until > now);

/**
 * The AIs to ask, in order. `pinned` is a guide's own provider and model: a free one goes first with its model, a paid
 * one only joins the paid ones at the end. Paid ones come from the AI provider card's models (`ai`).
 */
export async function planChain(env, { pinned = null, ai = null, spaceId = null } = {}) {
  const [s, states] = await Promise.all([settingsRow(env), stateMap(env)]);
  const now = nowIso();
  const skipped = new Set(parseList(s.skipped));
  const free = orderOf(s).filter((p) => !skipped.has(p)).map((p) => ({ provider: p, model: modelOf(s, p) }));
  // Test AIs join only where allowed, after every free AI (and Scaleway), before any paid one.
  const test = (await testAisAllowed(env, s, spaceId)) ? TEST_AIS.filter((p) => !skipped.has(p)).map((p) => ({ provider: p, model: modelOf(s, p) })) : [];
  if (pinned?.provider && FREE_AIS.includes(pinned.provider) && pinned.model) {
    const i = free.findIndex((x) => x.provider === pinned.provider);
    if (i >= 0) { free.splice(i, 1); free.unshift({ provider: pinned.provider, model: pinned.model }); }
  }
  const paid = s.allow_paid === 1 && ai ? PAID_AIS.map((p) => ({ provider: p, model: ai[`${p}_model`] })).filter((x) => x.model) : [];
  const all = [...free, ...test, ...paid].filter((x) => credentialsFor(env, x.provider));
  // An AI at its local budget (Scaleway) waits for next month, without being called.
  const overBudget = new Set();
  if (all.some((x) => x.provider === 'scaleway') && (await tokensThisMonth(env, 'scaleway')) >= scalewayBudget(env)) overBudget.add('scaleway');
  const ready = all.filter((x) => !restingNow(states.get(x.provider), now) && !overBudget.has(x.provider));
  const nextBack = all.map((x) => states.get(x.provider)?.resting_until).filter(Boolean).sort()[0] ?? null;
  return { ready, anyConnected: all.length > 0, nextBack };
}

// When a used-up AI comes back ------------------------------------------------------------------------------------------

/** Minutes the time zone is ahead of UTC at that moment. */
function tzOffsetMinutes(tz, date) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(date);
  const m = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return (Date.UTC(+m.year, +m.month - 1, +m.day, +m.hour, +m.minute, +m.second) - Math.floor(date.getTime() / 1000) * 1000) / 60000;
}
/** The next midnight in a time zone, as a Date. */
export function nextMidnight(tz, now = new Date()) {
  const local = new Date(now.getTime() + tzOffsetMinutes(tz, now) * 60000);
  const midnightUtcFields = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + 1);
  const guess = new Date(midnightUtcFields - tzOffsetMinutes(tz, now) * 60000);
  return new Date(midnightUtcFields - tzOffsetMinutes(tz, guess) * 60000);
}

/** Why a call failed: limit (free use used up), key (refused the key) or trouble (anything else). */
export function failureKind(e, provider = null) {
  const s = e?.status;
  const code = String(e?.code ?? '');
  // Alibaba with Free Quota Only on: this model's free quota is used up (403). Its rate limit is 429 Throttling.RateQuota.
  if (provider === 'alibaba' && code === 'AllocationQuota.FreeTierOnly') return 'limit';
  // Regolo's trial ended or its daily allowance is used up: payment required or forbidden.
  if (provider === 'regolo' && (s === 402 || s === 403)) return 'limit';
  // Scaleway answering 402/403 is billing or the key, never a free limit.
  if (provider === 'scaleway' && (s === 402 || s === 403)) return 'key';
  // A request the AI can't take (too long, malformed): the next AI would refuse it too, so nobody rests (Code check L2).
  if (s === 400 || s === 413 || s === 422) return 'request';
  // 402 from OpenRouter is its free allowance used up; from Gemini or Workers AI it means billing trouble (Governor 140 L2).
  if (s === 402) return provider === 'gemini' || provider === 'workers_ai' ? 'key' : 'limit';
  if (s === 429) return 'limit';
  if (s === 401 || s === 403) return 'key';
  return 'trouble';
}

/** Until when an AI rests after a failure. */
export function restUntil(provider, kind, e, now = new Date()) {
  if (kind === 'key') return new Date(now.getTime() + REST_FOR_KEY_MS);
  if (kind === 'trouble') return new Date(now.getTime() + REST_FOR_TROUBLE_MS);
  const capped = (d) => new Date(Math.min(Math.max(d.getTime(), now.getTime() + 30e3), now.getTime() + REST_LIMIT_MAX_MS));
  if (e?.resetAt instanceof Date && !Number.isNaN(e.resetAt.getTime())) return capped(e.resetAt);
  if (provider === 'gemini' && e?.daily) return nextMidnight('America/Los_Angeles', now);
  if (provider === 'alibaba' && String(e?.code ?? '') === 'AllocationQuota.FreeTierOnly') return new Date(now.getTime() + 24 * 60 * 60e3);
  if (provider === 'alibaba' && String(e?.code ?? '') === 'Throttling.RateQuota') return new Date(now.getTime() + 60e3);
  if (provider === 'regolo' && (e?.status === 402 || e?.status === 403)) return nextMidnight('UTC', now);
  if (Number.isFinite(e?.retryAfterSeconds) && e.retryAfterSeconds > 0) return capped(new Date(now.getTime() + e.retryAfterSeconds * 1000));
  if (provider === 'gemini') return nextMidnight('America/Los_Angeles', now);
  if (provider === 'workers_ai' || provider === 'openrouter') return nextMidnight('UTC', now);
  if (provider === 'scaleway' || provider === 'cohere' || provider === 'alibaba') return new Date(now.getTime() + 60e3);
  return new Date(now.getTime() + 10 * 60e3);
}

// Asking the AIs ---------------------------------------------------------------------------------------------------------

export class NoFreeAiLeft extends Error {
  constructor(nextBack, anyConnected) { super('Every AI is resting.'); this.nextBack = nextBack; this.anyConnected = anyConnected; }
}

function logStatement(env, provider, event, feature, detail = '') {
  return env.DB.prepare('insert into ai_failover_log (at, provider, event, feature, detail) values (?1, ?2, ?3, ?4, ?5)')
    .bind(nowIso(), provider, event, String(feature).slice(0, 20), String(detail).slice(0, 200));
}
const pruneStatement = (env) => env.DB.prepare(`delete from ai_failover_log where id <= (select max(id) from ai_failover_log) - ${LOG_KEEP}`);

/**
 * Asks the planned AIs in turn with `call(provider, model, credentials)`. Answers { result, provider, model, free } from
 * the first that answers; throws NoFreeAiLeft when none can. `feature` is guide or support, for the log.
 */
export async function askWithFailover(env, { feature, pinned = null, ai = null, spaceId = null }, call) {
  const plan = await planChain(env, { pinned, ai, spaceId });
  if (!plan.ready.length) throw new NoFreeAiLeft(plan.nextBack, plan.anyConnected);
  let failures = 0;
  for (const step of plan.ready) {
    const creds = credentialsFor(env, step.provider);
    let result;
    try {
      result = await call(step.provider, step.model, creds);
    } catch (e) {
      const kind = failureKind(e, step.provider);
      if (kind === 'request') throw e;
      failures += 1;
      const until = restUntil(step.provider, kind, e).toISOString();
      await env.DB.batch([
        env.DB.prepare(`insert into ai_failover_state (provider, resting_until, reason, last_failed_at, fail_count) values (?1, ?2, ?3, ?4, 1)
          on conflict (provider) do update set resting_until = excluded.resting_until, reason = excluded.reason, last_failed_at = excluded.last_failed_at,
            fail_count = ai_failover_state.fail_count + 1`)
          .bind(step.provider, until, kind, nowIso()),
        logStatement(env, step.provider, kind, feature, `${e?.status ? `${e.status}; ` : ''}back ${until}`),
        pruneStatement(env),
      ]);
      continue;
    }
    // The bookkeeping comes after the answer, outside the try: a D1 hiccup here never throws a good answer away or asks
    // the next AI as well (Code check L1).
    try {
      const last = await env.DB.prepare("select provider from ai_failover_log where event = 'answered' order by id desc limit 1").first();
      const out = [
        env.DB.prepare(`insert into ai_failover_state (provider, last_used_at) values (?1, ?2)
          on conflict (provider) do update set last_used_at = excluded.last_used_at, resting_until = null, reason = null, fail_count = 0`).bind(step.provider, nowIso()),
      ];
      const used = Number(result?.usage?.inputTokens ?? 0) + Number(result?.usage?.outputTokens ?? 0);
      if (BUDGETED.includes(step.provider) && used > 0) out.push(addTokensStatement(env, step.provider, used));
      if (failures > 0 || last?.provider !== step.provider) out.push(logStatement(env, step.provider, 'answered', feature, step.model), pruneStatement(env));
      await env.DB.batch(out);
    } catch { /* the answer still goes back */ }
    // Scaleway is priced as free here: its cost is held by its own token budget (and the cap set in Scaleway).
    return { result, provider: step.provider, model: step.model, free: !PAID_AIS.includes(step.provider) };
  }
  const after = await planChain(env, { pinned, ai, spaceId });
  await env.DB.batch([logStatement(env, 'none', 'none_left', feature, after.nextBack ? `first back ${after.nextBack}` : ''), pruneStatement(env)]);
  throw new NoFreeAiLeft(after.nextBack, after.anyConnected);
}

// Admin ----------------------------------------------------------------------------------------------------------------

async function statusJson(env) {
  const [s, states, on] = await Promise.all([settingsRow(env), stateMap(env), failoverOn(env)]);
  const now = nowIso();
  const skipped = new Set(parseList(s.skipped));
  const row = async (p) => {
    const st = states.get(p);
    return {
      id: p, label: AI_LABELS[p], model: modelOf(s, p), on: !skipped.has(p), connected: Boolean(credentialsFor(env, p)), keyNames: KEY_NAMES[p],
      restingUntil: restingNow(st, now) ? st.resting_until : null, reason: restingNow(st, now) ? st.reason : null, lastUsedAt: st?.last_used_at ?? null,
      note: AI_NOTES[p] ?? null,
      ...(p === 'scaleway' ? { budget: { used: await tokensThisMonth(env, p), limit: scalewayBudget(env), month: utcMonth() } } : {}),
      ...(p === 'regolo' ? { trialEnded: Number(st?.fail_count ?? 0) >= TRIAL_ENDED_AFTER } : {}),
    };
  };
  const providers = await Promise.all(orderOf(s).map(row));
  const testProviders = await Promise.all(TEST_AIS.map(row));
  const paid = PAID_AIS.map((p) => ({ id: p, label: AI_LABELS[p], connected: Boolean(credentialsFor(env, p)) }));
  const testSpaces = ((await env.DB.prepare("select id, name from spaces where ai_test_space = 1 and trashed_at is null order by name").all()).results ?? [])
    .map((r) => ({ id: r.id, name: r.name }));
  // The private groups the Super Admin can mark as AI test spaces (the card's checklist).
  const groups = ((await env.DB.prepare(`select id, name, ai_test_space from spaces where visibility = 'private' and kind = 'group' and trashed_at is null
    order by ai_test_space desc, name limit 200`).all()).results ?? []).map((r) => ({ id: r.id, name: r.name, on: r.ai_test_space === 1 }));
  const log = ((await env.DB.prepare('select at, provider, event, feature, detail from ai_failover_log order by id desc limit 30').all()).results ?? [])
    .map((r) => ({ at: r.at, provider: r.provider, event: r.event, feature: r.feature, detail: r.detail }));
  return {
    on, allowPaid: s.allow_paid === 1, providers, paid, log, updatedAt: s.updated_at,
    test: { on: s.test_ais_on === 1, envAllowed: testEnvAllowed(env), providers: testProviders, spaces: testSpaces, groups },
  };
}

/** GET /ai-failover: the switcher card (Super Admin). Shown while the switch is off too, so it can be set up first. */
async function failoverStatus({ env }) {
  return json(await statusJson(env));
}

const refused = (message) => json({ error: 'refused', errors: [message] }, 400);

/** POST /ai-failover: the order, which AIs are skipped, each one's model and "Allow paid". */
async function saveFailover({ env, actor, request }) {
  let body;
  try { body = await readJson(request); } catch { return refused('That request can’t be read.'); }
  const s = await settingsRow(env);
  const next = { ...s };
  if (body?.order !== undefined) {
    if (!Array.isArray(body.order) || body.order.length !== FREE_AIS.length || new Set(body.order).size !== FREE_AIS.length || !body.order.every((p) => FREE_AIS.includes(p))) {
      return refused('List each free AI once.');
    }
    next.provider_order = JSON.stringify(body.order);
  }
  if (body?.skipped !== undefined) {
    if (!Array.isArray(body.skipped) || !body.skipped.every((p) => FREE_AIS.includes(p) || TEST_AIS.includes(p))) return refused('Only a free or test AI can be skipped.');
    next.skipped = JSON.stringify([...new Set(body.skipped)]);
  }
  if (body?.testOn !== undefined) {
    if (typeof body.testOn !== 'boolean') return refused('The test AIs are on or off.');
    next.test_ais_on = body.testOn ? 1 : 0;
  }
  if (body?.allowPaid !== undefined) {
    if (typeof body.allowPaid !== 'boolean') return refused('Allow paid is on or off.');
    next.allow_paid = body.allowPaid ? 1 : 0;
  }
  if (body?.models !== undefined) {
    if (!body.models || typeof body.models !== 'object' || Array.isArray(body.models)) return refused('That request can’t be read.');
    const json = parseObject(next.models);
    for (const [p, m] of Object.entries(body.models)) {
      if (!FREE_AIS.includes(p) && !TEST_AIS.includes(p)) return refused('Only a free or test AI’s model is set here.');
      const model = typeof m === 'string' ? m.trim() : '';
      const [re, problem] = MODEL_RULES[p];
      if (!re.test(model)) return refused(problem);
      if (MODEL_COLUMNS.includes(p)) next[`${p}_model`] = model; else json[p] = model;
    }
    next.models = JSON.stringify(json);
  }
  const values = (r) => ({ order: parseList(r.provider_order), skipped: parseList(r.skipped), allowPaid: r.allow_paid === 1, testOn: r.test_ais_on === 1,
    models: Object.fromEntries([...FREE_AIS, ...TEST_AIS].map((p) => [p, modelOf(r, p)])) });
  const at = nowIso();
  await env.DB.batch([
    env.DB.prepare(`insert into ai_failover_settings (id, provider_order, skipped, allow_paid, gemini_model, groq_model, workers_ai_model, openrouter_model, models, test_ais_on, updated_at, updated_by)
      values (1, ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
      on conflict (id) do update set provider_order = excluded.provider_order, skipped = excluded.skipped, allow_paid = excluded.allow_paid,
        gemini_model = excluded.gemini_model, groq_model = excluded.groq_model, workers_ai_model = excluded.workers_ai_model,
        openrouter_model = excluded.openrouter_model, models = excluded.models, test_ais_on = excluded.test_ais_on,
        updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
      .bind(next.provider_order, next.skipped, next.allow_paid, next.gemini_model, next.groq_model, next.workers_ai_model, next.openrouter_model,
        next.models ?? '{}', next.test_ais_on ?? 0, at, actor.id),
    auditStatement(env, actor.id, 'ai', 'Changed the free AI switcher', { before: values(s), after: values(next), action: 'ai_failover' }),
  ]);
  return json(await statusJson(env));
}

/** POST /ai-failover/wake: ends every rest now (for after a key is fixed). */
async function wakeAll({ env, actor }) {
  await env.DB.batch([
    env.DB.prepare('update ai_failover_state set resting_until = null, reason = null'),
    auditStatement(env, actor.id, 'ai', 'Woke every AI in the free AI switcher', { action: 'ai_failover_wake' }),
  ]);
  return json(await statusJson(env));
}

/** POST /ai-failover/test-space { spaceId, on }: mark or unmark a private group as an AI test space. */
async function setTestSpace({ env, actor, request }) {
  let body;
  try { body = await readJson(request); } catch { return refused('That request can’t be read.'); }
  const spaceId = typeof body?.spaceId === 'string' ? body.spaceId : '';
  if (typeof body?.on !== 'boolean') return refused('An AI test space is on or off.');
  const sp = await env.DB.prepare('select id, name, visibility, kind from spaces where id = ?1 and trashed_at is null').bind(spaceId).first();
  if (!sp) return refused('That space can’t be found.');
  if (body.on && (sp.visibility !== 'private' || sp.kind !== 'group')) return refused('Only a private group can be an AI test space.');
  await env.DB.batch([
    env.DB.prepare('update spaces set ai_test_space = ?2 where id = ?1').bind(sp.id, body.on ? 1 : 0),
    auditStatement(env, actor.id, 'ai', `${body.on ? 'Marked' : 'Unmarked'} ${sp.name} as an AI test space`, { action: 'ai_test_space', target: sp.id }),
  ]);
  return json(await statusJson(env));
}

export const aiFailoverRoutes = [
  { method: 'POST', path: '/ai-failover/test-space', module: 'ai_failover', allow: superAdmin, handler: setTestSpace },
  { method: 'GET', path: '/ai-failover', module: 'ai_failover', allow: superAdmin, handler: failoverStatus },
  { method: 'POST', path: '/ai-failover', module: 'ai_failover', allow: superAdmin, handler: saveFailover },
  { method: 'POST', path: '/ai-failover/wake', module: 'ai_failover', allow: superAdmin, handler: wakeAll },
];
