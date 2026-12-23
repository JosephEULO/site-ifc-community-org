// messenger_call_push (MSG-008): "X is calling you" on a phone or browser whose app is closed, through OneSignal.
// Sent at once, not through push_outbox (a ring lasts 45 seconds; the outbox runs once a minute). The routes in
// modules/messengerCalls.js hand these to waitUntil, after their answer is ready, and nothing here ever throws: a push that
// fails, or OneSignal being down, never touches the call.
//   ringPush          a call or a group invite started ringing
//   seenPush          the member's own app is ringing: no push is needed
//   settleCallPushes  unanswered rings become "Missed call from X" in the same place; answered ones are only closed
// Off (its switch, chat heads and calls, or push notifications), or without both OneSignal keys: nothing is sent.
// Who: members with phone and browser notifications on who haven't turned the Calls choice off. What: the caller's name and
// fixed words in the member's language, and a link to their conversation. Never message text.
import { gateOpen } from './modules.js';
import { nowIso } from './http.js';
import { serviceModuleOn } from './modules/services.js';
import { ONESIGNAL_ENDPOINT, oneSignalConfig, pushUrl, DEFAULT_SITE } from './oneSignal.js';
import { PUSH_HEADING } from './push.js';
import { withNewLanguages } from './words/index.js';

export const CALL_PUSH_MODULE = 'messenger_call_push';
export const RING_SECONDS = 45;
/** The app asks for calls every 4 seconds, 8 in a hidden tab: somebody whose app was open just now gets this long to ring. */
const OPEN_LATELY_MS = 90_000;
const APP_RINGS_WITHIN_MS = 9_000;
/** One caller can put this many call notifications on one member's phone in ten minutes, however often they ring. */
const PER_CALLER = 3;
const MISSED_TTL = 6 * 3600;
const SEND_TIMEOUT_MS = 8_000;

export const CALL_WORDS = withNewLanguages({
  en: { ring: (who) => who + ' is calling you', missed: (who) => 'Missed call from ' + who },
  es: { ring: (who) => who + ' te está llamando', missed: (who) => 'Llamada perdida de ' + who },
  fr: { ring: (who) => who + ' vous appelle', missed: (who) => 'Appel manqué de ' + who },
  pt: { ring: (who) => who + ' está ligando para você', missed: (who) => 'Chamada perdida de ' + who },
}, 'call');
const ago = (ms) => new Date(Date.now() - ms).toISOString();
const rowOn = async (env, id) => (await env.DB.prepare('select enabled from community_modules where id = ?1').bind(id).first())?.enabled === 1;
/** Strict: its own row, chat heads and calls, and push notifications with their keys. A missing row is off. */
export async function callPushOn(env) {
  return Boolean(oneSignalConfig(env)) && (await rowOn(env, CALL_PUSH_MODULE)) && (await gateOpen(env, CALL_PUSH_MODULE))
    && (await rowOn(env, 'messenger_chat_heads')) && (await serviceModuleOn(env, 'push_notifications'));
}
const quietly = async (what, fn) => { try { return await fn(); } catch (e) { console.error(`${what}: ${String(e?.message ?? e).slice(0, 200)}`); return null; } };

/** One notification per call on a device: "Missed call" replaces "is calling you". Web push topics hold 32 characters. */
const topicOf = (callId) => 'call-' + callId.replace(/[^A-Za-z0-9]/g, '').slice(0, 27);

async function send(env, push, kind) {
  const cfg = oneSignalConfig(env);
  const who = await env.DB.prepare(`select a.display_name as caller, s.language,
      coalesce((select m.enabled from community_modules m where m.id = 'languages'), 1) as languages,
      (select c.id from conversations c where c.pair_key = min(?1, ?2) || ':' || max(?1, ?2)) as conversation
    from profiles a left join account_settings s on s.profile_id = ?1 where a.id = ?2 and a.deleted_at is null`).bind(push.profile_id, push.caller_id).first();
  if (!cfg || !who) return false;
  const words = (who.languages === 1 && CALL_WORDS[who.language]) || CALL_WORDS.en;
  const ringing = kind === 'ring';
  const res = await fetch(ONESIGNAL_ENDPOINT, {
    method: 'POST',
    headers: { Authorization: `Key ${cfg.apiKey}`, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    body: JSON.stringify({
      app_id: cfg.appId, target_channel: 'push', include_aliases: { external_id: [push.profile_id] },
      headings: { en: PUSH_HEADING }, contents: { en: words[kind]([...who.caller].slice(0, 55).join('')) },
      // Their conversation: a call still ringing rings there too, as on every page.
      url: pushUrl(env.APP_ORIGIN || DEFAULT_SITE, who.conversation ? `/messages/${who.conversation}` : '/messages'),
      web_push_topic: topicOf(push.call_id), collapse_id: topicOf(push.call_id),
      priority: ringing ? 10 : 5, ttl: ringing ? RING_SECONDS : MISSED_TTL,
    }),
  });
  if (!res.ok) console.error(`call push: OneSignal answered ${res.status}`);
  return res.ok;
}

/** Is this ring still going? The person's own place in a group call decides, otherwise the call itself. */
const STATE = (groups) => `select c.status as call_status, ${groups ? '(select p.status from messenger_call_people p where p.call_id = c.id and p.profile_id = ?2)' : 'null'} as person_status from messenger_calls c where c.id = ?1`;
async function stateOf(env, push) {
  const groups = Boolean(await env.DB.prepare("select 1 from sqlite_master where type = 'table' and name = 'messenger_call_people'").first());
  const r = await env.DB.prepare(STATE(groups)).bind(push.call_id, push.profile_id).first();
  if (!r) return 'gone';
  const s = r.person_status ?? r.call_status;
  const late = push.rung_at < ago(RING_SECONDS * 1000);
  // Somebody rung for a call that ended before they answered missed it too.
  if (s === 'ringing') return ['ringing', 'accepted'].includes(r.call_status) ? (late ? 'missed' : 'ringing') : 'missed';
  return s === 'missed' || s === 'cancelled' ? 'missed' : 'answered';
}

/** People have just been rung: a push to each who may get one. wait: for tests only. */
export const ringPush = (env, { callId, callerId, ids }, { wait = APP_RINGS_WITHIN_MS } = {}) => quietly('call push', async () => {
  if (!ids.length || !(await callPushOn(env))) return;
  await env.DB.prepare('delete from messenger_call_pushes where rung_at < ?1').bind(ago(86_400_000)).run();
  await Promise.all(ids.map((id) => quietly('call push', async () => {
    const push = { id: crypto.randomUUID(), call_id: callId, profile_id: id, caller_id: callerId, rung_at: nowIso() };
    const made = await env.DB.prepare(`insert into messenger_call_pushes (id, call_id, profile_id, caller_id, rung_at)
      select ?1, ?2, ?3, ?4, ?5 from profiles p join account_settings s on s.profile_id = p.id
      where p.id = ?3 and p.deleted_at is null and p.trashed_at is null and s.push_opt_in = 1
        and not exists (select 1 from messenger_call_push_off o where o.profile_id = ?3)
        and (select count(*) from messenger_call_pushes x where x.profile_id = ?3 and x.caller_id = ?4 and x.sent_at > ?6) < ?7`)
      .bind(push.id, callId, id, callerId, push.rung_at, ago(600_000), PER_CALLER).run();
    if (!made.meta.changes) return;
    const active = await env.DB.prepare('select last_active_at from messenger_last_active where profile_id = ?1').bind(id).first();
    if (active && active.last_active_at > ago(OPEN_LATELY_MS)) await new Promise((r) => setTimeout(r, wait));
    if ((await stateOf(env, push)) !== 'ringing') return;
    const mine = await env.DB.prepare('update messenger_call_pushes set sent_at = ?2 where id = ?1 and seen_at is null and sent_at is null and closed_at is null').bind(push.id, nowIso()).run();
    if (mine.meta.changes) await send(env, push, 'ring');
  })));
});

/** Their own app has picked this ring up. */
export const seenPush = (env, callId, me) => quietly('call push', async () => {
  if (!(await callPushOn(env))) return;
  await env.DB.prepare('update messenger_call_pushes set seen_at = ?3 where call_id = ?1 and profile_id = ?2 and seen_at is null and sent_at is null and closed_at is null').bind(callId, me, nowIso()).run();
});

/** Rings that are over: one call's, right after it was answered or hung up, or all of them, once a minute. */
export const settleCallPushes = (env, callId = null) => quietly('call push', async () => {
  if (!(await callPushOn(env))) return 0;
  const { results } = await env.DB.prepare('select * from messenger_call_pushes where closed_at is null and (?1 is null or call_id = ?1) order by rung_at limit 100').bind(callId).all();
  let missed = 0;
  for (const push of results) {
    const state = await stateOf(env, push);
    if (state === 'ringing') continue;
    // Closed first, so two of these running together can't both send it.
    const mine = await env.DB.prepare('update messenger_call_pushes set closed_at = ?2 where id = ?1 and closed_at is null').bind(push.id, nowIso()).run();
    // Only in place of a push that went out: where the app itself was ringing, it says so already.
    if (mine.meta.changes && state === 'missed' && push.sent_at && (await quietly('call push', () => send(env, push, 'missed')))) missed += 1;
  }
  return missed;
});

/** Settings: undefined while the switch is off, so the choice isn't shown. */
export async function callPushChoice(env, me) {
  if (!me || !(await callPushOn(env))) return undefined;
  return !(await env.DB.prepare('select 1 from messenger_call_push_off where profile_id = ?1').bind(me).first());
}
export const setCallPushStatement = (env, me, on) => (on
  ? env.DB.prepare('delete from messenger_call_push_off where profile_id = ?1').bind(me)
  : env.DB.prepare('insert or ignore into messenger_call_push_off (profile_id, created_at) values (?1, ?2)').bind(me, nowIso()));
