// The Support Guide's data-service routes (GUIDE-001), mounted by `pnpm gen:modules`. While it is being tested every route
// is the Super Admin's alone: with the switch off a member gets 404, and with it on still 403. Before members can ask, see
// "Before members can use it" in MODULE.md.
import { askCloudflareAi, auditStatement, cloudflareAiReady, json, nowIso, readJson, superAdmin, superAdminAlert } from '../../../cloudflare/data/src/public.js';
import { cleanAnswer } from './answerForm.js';
import { ALERTED_BEFORE, ALERTED_LINE } from './crisis.js';
import { EMERGENCY_FIRST, NOT_PASSED_ON, handoffReason, isEmergency, withLines } from './handoff.js';
import { MAX_QUESTION, NOT_YET, fixedReply, replyTo } from './reply.js';

const ID = 'support_guide';
/** The free daily allowance is shared with the rest of the site, so the guide keeps to a part of it. */
export const AI_ANSWERS_A_DAY = 100;
const refuse = (errors, status = 400) => json({ error: errors[0], errors }, status);
const list = (s) => { try { const v = JSON.parse(s); return Array.isArray(v) ? v : []; } catch { return []; } };
const chars = (s) => [...s].length;

const answerOf = (r) => ({ id: r.id, slug: r.slug, topic: r.topic, question: r.question, otherWords: list(r.other_words), answer: r.answer, sourceLabel: r.source_label, sourceUrl: r.source_url, isFix: r.is_fix === 1, status: r.status, updatedAt: r.updated_at });
const logOf = (r) => ({ id: r.id, at: r.at, guide: r.guide, question: r.question, answer: r.answer, action: r.action, reason: r.reason, wordsBy: r.wording, usedAnswerIds: list(r.used_answer_ids), sourceUrl: r.source_url, helped: r.helped === null ? null : r.helped === 1, handledAt: r.handled_at, alert: r.alert });

const logStatement = (env, question, r, aiAsked = 0, alert = null) => env.DB.prepare(`insert into support_guide_log (at, guide, question, answer, action, reason, wording, used_answer_ids, source_url, ai_asked, alert)
    values (?1, 'support', ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10) returning id`)
  .bind(nowIso(), question, r.text, r.action, r.reason, r.wordsBy, JSON.stringify(r.used), r.source?.url ?? null, aiAsked, alert);

/** At most this many alert emails a day, so nobody can use up the site's free email. The notification always comes. */
export const ALERT_EMAILS_A_DAY = 30;
const ALERT = { subject: 'Urgent: the Support Guide showed its crisis reply', text: 'Someone may be in crisis. The Support Guide showed them its fixed crisis reply (988 and the other lines). Open its log to read the message.' };
const LAST_ALERT = { subject: 'Urgent: many crisis replies from the Support Guide today', text: `The Support Guide has shown its crisis reply ${ALERT_EMAILS_A_DAY} times today. More alerts today come only as notifications on the site, so please keep its log open.` };
/** The same words again within this time (a double press, a reload) are logged, but don't alert twice. */
const REPEAT_MS = 2 * 60_000;

/** Emails the alert and writes on the entry whether it went, so the log shows an email that didn't. */
async function emailAlert(env, id, alert) {
  const { n } = await env.DB.prepare("select count(*) as n from support_guide_log where reason = 'distress' and alert is not 'repeat' and at >= ?1").bind(nowIso().slice(0, 10)).first();
  if (n > ALERT_EMAILS_A_DAY) return;
  const went = await alert.email(n === ALERT_EMAILS_A_DAY ? LAST_ALERT : ALERT);
  await env.DB.prepare('update support_guide_log set alert = ?2 where id = ?1').bind(id, went ? 'emailed' : 'email_failed').run();
}

/**
 * The crisis reply (the owner, Dec 23, 2026: "Alert me"). The entry and the alert are saved together, and only then does
 * the reply say that an alert was sent. Whatever fails here, the person still gets the crisis words.
 */
async function inCrisis(env, question, r, aiAsked, later) {
  try {
    const alert = await superAdminAlert(env, 'guide_crisis', '/support-guide/log');
    const repeat = alert.to > 0 && Boolean(await env.DB.prepare("select id from support_guide_log where reason = 'distress' and alert in ('notified', 'emailed') and question = ?1 and at >= ?2 limit 1").bind(question, new Date(Date.now() - REPEAT_MS).toISOString()).first());
    const told = alert.to ? { ...r, text: `${r.text}\n\n${repeat ? ALERTED_BEFORE : ALERTED_LINE}` } : r;
    const [entry] = await env.DB.batch([logStatement(env, question, told, aiAsked, alert.to ? (repeat ? 'repeat' : 'notified') : null), ...(repeat ? [] : alert.statements)]);
    const { id } = entry.results[0];
    if (alert.to && !repeat) later(emailAlert(env, id, alert).catch((e) => console.error(`support-guide: alert email. ${e?.message ?? e}`)));
    return { ...told, id };
  } catch (e) {
    console.error(`support-guide: a crisis reply was shown and nobody was alerted. ${e?.message ?? e}`);
    return saved(env, question, r, aiAsked); // the entry alone, if that much still works
  }
}

/** Logs a reply and gives it its id. When it can't be saved, a reply that promised a person says that it wasn't passed on. */
async function saved(env, question, r, aiAsked = 0) {
  try { return { ...r, id: (await logStatement(env, question, r, aiAsked).first()).id }; } catch (e) {
    console.error(`support-guide: a reply was shown but not saved. ${e?.message ?? e}`);
    return { ...r, id: null, text: r.reason === 'distress' || !['handoff', 'unanswered'].includes(r.action) ? r.text : isEmergency(question) ? `${EMERGENCY_FIRST}\n\n${NOT_PASSED_ON}` : NOT_PASSED_ON };
  }
}

/** Looks for an answer, with the AI's wording when it is connected and today's share isn't used up. */
async function lookUp(env, question) {
  // The drafts are used too, so the owner can try them. A member's route must read the approved ones only.
  const { results } = await env.DB.prepare("select * from support_guide_answers where status in ('draft', 'approved') order by id").all();
  let useAi = cloudflareAiReady(env);
  if (useAi) {
    const { n } = await env.DB.prepare("select count(*) as n from support_guide_log where ai_asked = 1 and at >= ?1").bind(nowIso().slice(0, 10)).first();
    useAi = n < AI_ANSWERS_A_DAY;
  }
  let aiAsked = 0;
  const r = await replyTo(question, results.map(answerOf), useAi ? (system, q) => { aiAsked = 1; return askCloudflareAi(env, { system, question: q }); } : null);
  return { r, aiAsked, draft: r.action === 'answered' && results.find((x) => x.id === r.used[0])?.status === 'draft' };
}

/** POST /m/support-guide/ask { question }: the reply, logged in full before it is sent. */
async function ask({ env, request, later }) {
  const d = await readJson(request);
  const question = typeof d?.question === 'string' ? d.question.trim() : '';
  if (!question) return refuse(['Write your question first.']);
  const send = (r, draft = false) => json({ id: r.id, text: r.text, action: r.action, reason: r.reason, wordsBy: r.wordsBy, source: r.source, draft });
  // Before the length is checked and before anything is read from the database, so neither can stop it.
  const long = chars(question) > MAX_QUESTION;
  const reason = handoffReason(question); const kept = long ? [...question].slice(0, 2400).join('') : question;
  if (reason === 'distress') return send(await inCrisis(env, kept, fixedReply(question), 0, later));
  if (reason === 'safety') return send(await saved(env, kept, fixedReply(question)));
  if (long) return refuse([withLines(question, `Keep it to ${MAX_QUESTION} characters.`)]);
  const fixed = fixedReply(question);
  if (fixed) return send(await saved(env, question, fixed));
  let found;
  try { found = await lookUp(env, question); } catch (e) {
    console.error(`support-guide: the answers couldn't be read. ${e?.message ?? e}`);
    found = { r: { text: NOT_YET, action: 'unanswered', reason: null, wordsBy: 'rule', used: [], source: null }, aiAsked: 0, draft: false };
  }
  if (found.r.reason === 'distress') return send(await inCrisis(env, question, found.r, found.aiAsked, later));
  return send(await saved(env, question, found.r, found.aiAsked), found.draft);
}

async function answers({ env }) {
  const { results } = await env.DB.prepare('select * from support_guide_answers order by topic, id').all();
  return json({ answers: results.map(answerOf), aiReady: cloudflareAiReady(env) });
}

const audit = (env, actor, summary, id) => auditStatement(env, actor.id, 'site', summary, { kind: ID, target: String(id) });

async function add({ env, actor, request }) {
  const { x, problems } = cleanAnswer(await readJson(request));
  if (problems.length) return refuse(problems);
  const slug = `own-${crypto.randomUUID()}`; const now = nowIso();
  await env.DB.batch([
    env.DB.prepare(`insert into support_guide_answers (slug, topic, question, other_words, answer, source_label, source_url, is_fix, status, updated_at) values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`)
      .bind(slug, x.topic, x.question, JSON.stringify(x.otherWords), x.answer, x.sourceLabel, x.sourceUrl, x.isFix ? 1 : 0, x.status, now),
    audit(env, actor, `Added a Support Guide answer: ${x.question}`, slug),
  ]);
  return json(answerOf(await env.DB.prepare('select * from support_guide_answers where slug = ?1').bind(slug).first()));
}

async function edit({ env, actor, params, request }) {
  const was = await env.DB.prepare('select * from support_guide_answers where id = ?1').bind(params.id).first();
  if (!was) return refuse(['That answer isn’t here any more.'], 404);
  const { x, problems } = cleanAnswer({ ...answerOf(was), ...(await readJson(request)) });
  if (problems.length) return refuse(problems);
  const word = x.status !== was.status ? { approved: 'Approved', retired: 'Retired', draft: 'Set back to draft' }[x.status] : 'Changed';
  await env.DB.batch([
    env.DB.prepare(`update support_guide_answers set topic = ?2, question = ?3, other_words = ?4, answer = ?5, source_label = ?6, source_url = ?7, is_fix = ?8, status = ?9, updated_at = ?10 where id = ?1`)
      .bind(was.id, x.topic, x.question, JSON.stringify(x.otherWords), x.answer, x.sourceLabel, x.sourceUrl, x.isFix ? 1 : 0, x.status, nowIso()),
    audit(env, actor, `${word} a Support Guide answer: ${x.question}`, was.id),
  ]);
  return json(answerOf(await env.DB.prepare('select * from support_guide_answers where id = ?1').bind(was.id).first()));
}

/** What waits for a person, until it is marked done: no answer, a hand-off, a fix that didn't work, or a message that may hint at a crisis. */
const WAITING = "(handled_at is null and (action in ('unanswered', 'handoff') or reason = 'unsure' or coalesce(helped, 1) = 0))";
const URGENT = "(case reason when 'distress' then 2 when 'safety' then 2 when 'unsure' then 1 else 0 end)";
async function log({ env, url }) {
  const only = url.searchParams.get('waiting') === '1' ? `where ${WAITING}` : '';
  const { results } = await env.DB.prepare(`select * from support_guide_log ${only} order by ${WAITING} desc, ${WAITING} * ${URGENT} desc, at desc, id desc limit 200`).all();
  const n = await env.DB.prepare(`select count(*) as total, coalesce(sum(${WAITING}), 0) as waiting from support_guide_log`).first();
  return json({ entries: results.map(logOf), total: n.total, waiting: n.waiting });
}

/** POST /m/support-guide/log/:id { helped } or { handled }: "Did that do it?", and marking an entry dealt with. */
async function mark({ env, params, request }) {
  const d = await readJson(request);
  if (typeof d?.helped !== 'boolean' && typeof d?.handled !== 'boolean') return refuse(['Say what changed.']);
  const r = typeof d.helped === 'boolean'
    ? await env.DB.prepare('update support_guide_log set helped = ?2 where id = ?1 returning *').bind(params.id, d.helped ? 1 : 0).first()
    : await env.DB.prepare('update support_guide_log set handled_at = ?2 where id = ?1 returning *').bind(params.id, d.handled ? nowIso() : null).first();
  return r ? json(logOf(r)) : refuse(['That entry isn’t here any more.'], 404);
}

const B = '/m/support-guide';
export const routes = [
  { method: 'POST', path: `${B}/ask`, module: ID, allow: superAdmin, handler: ask },
  { method: 'GET', path: `${B}/answers`, module: ID, allow: superAdmin, handler: answers },
  { method: 'POST', path: `${B}/answers`, module: ID, allow: superAdmin, handler: add },
  { method: 'POST', path: `${B}/answers/:id`, module: ID, allow: superAdmin, handler: edit },
  { method: 'GET', path: `${B}/log`, module: ID, allow: superAdmin, handler: log },
  { method: 'POST', path: `${B}/log/:id`, module: ID, allow: superAdmin, handler: mark },
];
