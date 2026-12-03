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
// A wrong or missing key rests the AI an hour; any other failure two minutes. A paid AI (Claude, OpenAI) is asked only
// when "Allow paid" is on, and only after every free one. Keys are Cloudflare secrets, never stored or shown here.
import { superAdmin } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';
import { auditStatement } from '../audit.js';

export const FREE_AIS = ['gemini', 'groq', 'workers_ai', 'openrouter'];
export const PAID_AIS = ['anthropic', 'openai'];
export const AI_LABELS = {
  gemini: 'Google Gemini', groq: 'Groq', workers_ai: 'Cloudflare Workers AI', openrouter: 'OpenRouter free models', anthropic: 'the Claude API', openai: 'OpenAI',
};
/** Model names each AI takes (OpenRouter only its free ones, so nothing is ever charged there). */
export const MODEL_RULES = {
  gemini: [/^gemini-[a-z0-9.-]{3,60}$/, 'A Gemini model name starts with gemini-, like gemini-3.5-flash.'],
  groq: [/^[a-z0-9][a-z0-9._/-]{1,80}$/, 'A Groq model name is written like openai/gpt-oss-120b.'],
  workers_ai: [/^@cf\/[a-z0-9._-]+\/[a-z0-9._-]{2,80}$/, 'A Workers AI model name starts with @cf/, like @cf/meta/llama-3.3-70b-instruct-fp8-fast.'],
  openrouter: [/^(openrouter\/free|[a-z0-9][a-z0-9._-]*\/[a-z0-9._-]{1,80}:free)$/, 'Use openrouter/free or a model name ending in :free, so OpenRouter never charges.'],
};
const DEFAULT_SETTINGS = {
  id: 1, provider_order: JSON.stringify(FREE_AIS), skipped: '[]', allow_paid: 0, gemini_model: 'gemini-3.5-flash', groq_model: 'openai/gpt-oss-120b',
  workers_ai_model: '@cf/meta/llama-3.3-70b-instruct-fp8-fast', openrouter_model: 'openrouter/free', updated_at: null, updated_by: null,
};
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
    case 'anthropic': { const k = text(env, 'ANTHROPIC_API_KEY'); return k ? { apiKey: k } : null; }
    case 'openai': { const k = text(env, 'OPENAI_API_KEY'); return k ? { apiKey: k } : null; }
    default: return null;
  }
}
/** The names of what each AI needs, for Admin's "add this key" line. */
export const KEY_NAMES = {
  gemini: ['GEMINI_API_KEY'], groq: ['GROQ_API_KEY'], openrouter: ['OPENROUTER_API_KEY'], workers_ai: ['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_AI_TOKEN'],
  anthropic: ['ANTHROPIC_API_KEY'], openai: ['OPENAI_API_KEY'],
};

async function stateMap(env) {
  const rows = (await env.DB.prepare('select * from ai_failover_state').all()).results ?? [];
  return new Map(rows.map((r) => [r.provider, r]));
}
const restingNow = (st, now) => Boolean(st?.resting_until && st.resting_until > now);

/**
 * The AIs to ask, in order. `pinned` is a guide's own provider and model: a free one goes first with its model, a paid
 * one only joins the paid ones at the end. Paid ones come from the AI provider card's models (`ai`).
 */
export async function planChain(env, { pinned = null, ai = null } = {}) {
  const [s, states] = await Promise.all([settingsRow(env), stateMap(env)]);
  const now = nowIso();
  const skipped = new Set(parseList(s.skipped));
  const free = orderOf(s).filter((p) => !skipped.has(p)).map((p) => ({ provider: p, model: s[`${p}_model`] }));
  if (pinned?.provider && FREE_AIS.includes(pinned.provider) && pinned.model) {
    const i = free.findIndex((x) => x.provider === pinned.provider);
    if (i >= 0) { free.splice(i, 1); free.unshift({ provider: pinned.provider, model: pinned.model }); }
  }
  const paid = s.allow_paid === 1 && ai ? PAID_AIS.map((p) => ({ provider: p, model: ai[`${p}_model`] })).filter((x) => x.model) : [];
  const all = [...free, ...paid].filter((x) => credentialsFor(env, x.provider));
  const ready = all.filter((x) => !restingNow(states.get(x.provider), now));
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
  if (Number.isFinite(e?.retryAfterSeconds) && e.retryAfterSeconds > 0) return capped(new Date(now.getTime() + e.retryAfterSeconds * 1000));
  if (provider === 'gemini') return nextMidnight('America/Los_Angeles', now);
  if (provider === 'workers_ai' || provider === 'openrouter') return nextMidnight('UTC', now);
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
export async function askWithFailover(env, { feature, pinned = null, ai = null }, call) {
  const plan = await planChain(env, { pinned, ai });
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
        env.DB.prepare(`insert into ai_failover_state (provider, resting_until, reason, last_failed_at) values (?1, ?2, ?3, ?4)
          on conflict (provider) do update set resting_until = excluded.resting_until, reason = excluded.reason, last_failed_at = excluded.last_failed_at`)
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
          on conflict (provider) do update set last_used_at = excluded.last_used_at, resting_until = null, reason = null`).bind(step.provider, nowIso()),
      ];
      if (failures > 0 || last?.provider !== step.provider) out.push(logStatement(env, step.provider, 'answered', feature, step.model), pruneStatement(env));
      await env.DB.batch(out);
    } catch { /* the answer still goes back */ }
    return { result, provider: step.provider, model: step.model, free: FREE_AIS.includes(step.provider) };
  }
  const after = await planChain(env, { pinned, ai });
  await env.DB.batch([logStatement(env, 'none', 'none_left', feature, after.nextBack ? `first back ${after.nextBack}` : ''), pruneStatement(env)]);
  throw new NoFreeAiLeft(after.nextBack, after.anyConnected);
}

// Admin ----------------------------------------------------------------------------------------------------------------

async function statusJson(env) {
  const [s, states, on] = await Promise.all([settingsRow(env), stateMap(env), failoverOn(env)]);
  const now = nowIso();
  const skipped = new Set(parseList(s.skipped));
  const providers = orderOf(s).map((p) => {
    const st = states.get(p);
    return {
      id: p, label: AI_LABELS[p], model: s[`${p}_model`], on: !skipped.has(p), connected: Boolean(credentialsFor(env, p)), keyNames: KEY_NAMES[p],
      restingUntil: restingNow(st, now) ? st.resting_until : null, reason: restingNow(st, now) ? st.reason : null, lastUsedAt: st?.last_used_at ?? null,
    };
  });
  const paid = PAID_AIS.map((p) => ({ id: p, label: AI_LABELS[p], connected: Boolean(credentialsFor(env, p)) }));
  const log = ((await env.DB.prepare('select at, provider, event, feature, detail from ai_failover_log order by id desc limit 30').all()).results ?? [])
    .map((r) => ({ at: r.at, provider: r.provider, event: r.event, feature: r.feature, detail: r.detail }));
  return { on, allowPaid: s.allow_paid === 1, providers, paid, log, updatedAt: s.updated_at };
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
    if (!Array.isArray(body.skipped) || !body.skipped.every((p) => FREE_AIS.includes(p))) return refused('Only a free AI can be skipped.');
    next.skipped = JSON.stringify([...new Set(body.skipped)]);
  }
  if (body?.allowPaid !== undefined) {
    if (typeof body.allowPaid !== 'boolean') return refused('Allow paid is on or off.');
    next.allow_paid = body.allowPaid ? 1 : 0;
  }
  if (body?.models !== undefined) {
    if (!body.models || typeof body.models !== 'object' || Array.isArray(body.models)) return refused('That request can’t be read.');
    for (const [p, m] of Object.entries(body.models)) {
      if (!FREE_AIS.includes(p)) return refused('Only a free AI’s model is set here.');
      const model = typeof m === 'string' ? m.trim() : '';
      const [re, problem] = MODEL_RULES[p];
      if (!re.test(model)) return refused(problem);
      next[`${p}_model`] = model;
    }
  }
  const values = (r) => ({ order: parseList(r.provider_order), skipped: parseList(r.skipped), allowPaid: r.allow_paid === 1, models: Object.fromEntries(FREE_AIS.map((p) => [p, r[`${p}_model`]])) });
  const at = nowIso();
  await env.DB.batch([
    env.DB.prepare(`insert into ai_failover_settings (id, provider_order, skipped, allow_paid, gemini_model, groq_model, workers_ai_model, openrouter_model, updated_at, updated_by)
      values (1, ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
      on conflict (id) do update set provider_order = excluded.provider_order, skipped = excluded.skipped, allow_paid = excluded.allow_paid,
        gemini_model = excluded.gemini_model, groq_model = excluded.groq_model, workers_ai_model = excluded.workers_ai_model,
        openrouter_model = excluded.openrouter_model, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
      .bind(next.provider_order, next.skipped, next.allow_paid, next.gemini_model, next.groq_model, next.workers_ai_model, next.openrouter_model, at, actor.id),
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

export const aiFailoverRoutes = [
  { method: 'GET', path: '/ai-failover', module: 'ai_failover', allow: superAdmin, handler: failoverStatus },
  { method: 'POST', path: '/ai-failover', module: 'ai_failover', allow: superAdmin, handler: saveFailover },
  { method: 'POST', path: '/ai-failover/wake', module: 'ai_failover', allow: superAdmin, handler: wakeAll },
];
