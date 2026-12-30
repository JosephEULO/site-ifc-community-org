// Email tracking on the request cards (owner, Dec 18, 2026: "I want the email banners on the sign up cards too";
// migrations/0063_email_tracking.sql). Switch email_tracking, a feature of onboarding, off to start.
//   * POST /hooks/brevo: Brevo's transactional webhook, with Brevo's bearer authentication. The token travels in the
//     Authorization header (never in the address, so request logs and Brevo's screens don't show it) and must equal the
//     Worker secret BREVO_WEBHOOK_TOKEN (`wrangler secret put`, never in the repo), compared in constant time. The switch
//     off, no secret set, and a missing or wrong token all get the same 404 as a switched-off module, so a caller can't
//     tell which. Bodies over 256 KB are refused before and while reading. Each event of an email in the onboarding series
//     (known by its Brevo tag, SERIES_TAGS) is kept once (email_events.id hashes address, series, message, event, time and link);
//     everything else is answered 200 and dropped, so Brevo doesn't send it again.
//   * Clicked links are kept as origin and path only: query strings and fragments (invite or unsubscribe tokens) never are.
//   * Rows go with the card (removeCard) and the account (deleteAccount), whatever the switch, and after 12 months while
//     the switch is on (runEmailRetention, daily).
//   * emailSeriesFor(env, emails): what the Super Admin's list (onboarding.js) shows per card, while the switch is on.
// Opens can be counted automatically by Apple Mail Privacy Protection; clicks are the reliable signal (the screen says so).
// Only counts are logged, never an address.
import { anyone } from '../policies.js';
import { json, nowIso } from '../http.js';
import { gateOpen } from '../modules.js';
import { sha256Hex } from '../actor.js';

export const SERIES = ['0', '1', '2', '3', '4', '5', '6', '7', 'A', 'B', 'C'];
/**
 * Brevo tag to series email. 0 is the website's own confirmation (its Worker tags it front-site-confirmation); every other
 * email of the series is tagged series-<id> when it is sent (the invite, email 1, in senders.js; 2 to 7 and A to C once
 * their sends exist).
 */
export const SERIES_TAGS = { 'front-site-confirmation': '0', ...Object.fromEntries(SERIES.map((s) => [`series-${s.toLowerCase()}`, s])) };
/** Brevo's transactional event names, as ours. Anything else (deferred, proxy_open...) is dropped. */
export const BREVO_EVENTS = {
  request: 'sent', delivered: 'delivered', opened: 'opened', unique_opened: 'opened', click: 'clicked',
  hard_bounce: 'bounced', soft_bounce: 'bounced', blocked: 'bounced', invalid_email: 'bounced', error: 'bounced',
  spam: 'complained', unsubscribed: 'unsubscribed',
};
const MAX_EVENTS = 100;
const MAX_BODY = 256 * 1024;
/** How long an event is kept: 12 months. */
export const RETENTION_DAYS = 365;
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}$/;
const CHUNK = 90;

const enc = new TextEncoder();
function safeEqual(a, b) {
  const x = enc.encode(a), y = enc.encode(b);
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

/** The series email a Brevo event is for, from its tags (tags array, or the single tag), or null. */
export function seriesOf(e) {
  const tags = [...(Array.isArray(e?.tags) ? e.tags : []), ...(typeof e?.tag === 'string' ? [e.tag] : [])];
  for (const t of tags) { const s = SERIES_TAGS[String(t).trim().toLowerCase()]; if (s) return s; }
  return null;
}

/** The event's time as ISO: ts_epoch (ms), ts_event or ts (seconds), else date, else now. */
function timeOf(e) {
  const ms = Number(e?.ts_epoch) || (Number(e?.ts_event) || Number(e?.ts)) * 1000;
  if (Number.isFinite(ms) && ms > 0) return new Date(ms).toISOString();
  const d = Date.parse(e?.date ?? '');
  return Number.isFinite(d) ? new Date(d).toISOString() : nowIso();
}

/** A clicked link as origin and path only (no query or fragment, which can hold invite or unsubscribe tokens), or null. */
export function cleanLink(raw) {
  if (typeof raw !== 'string') return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    return (u.origin + u.pathname).slice(0, 500);
  } catch { return null; }
}

/** The request body as text, refused past MAX_BODY: by Content-Length before reading, and while streaming without one. */
async function readCapped(request) {
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > MAX_BODY) return null;
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY) { await reader.cancel().catch(() => {}); return null; }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { all.set(c, at); at += c.byteLength; }
  return new TextDecoder().decode(all);
}

/** One Brevo event as our row, or null when it isn't one we keep. */
export async function eventRow(e) {
  const event = BREVO_EVENTS[String(e?.event ?? '').toLowerCase()];
  const series = seriesOf(e);
  const email = String(e?.email ?? '').trim().toLowerCase();
  if (!event || !series || email.length > 254 || !EMAIL.test(email)) return null;
  const link = event === 'clicked' ? cleanLink(e.link) : null;
  const messageId = typeof e['message-id'] === 'string' ? e['message-id'].slice(0, 200) : (e.id != null ? String(e.id).slice(0, 200) : null);
  const happened = timeOf(e);
  const kind = String(e.event).toLowerCase().slice(0, 40);
  // opened and unique_opened for the same open share one id; so do retries of any event.
  const id = await sha256Hex(['brevo', email, series, messageId ?? '', event, happened, link ?? ''].join('|'));
  return { id, email, series, event, kind, link, message_id: messageId, happened_at: happened };
}

/** The same answer as a switched-off module (moduleGate.js), for every refusal: off, no secret, missing or wrong token. */
const hidden = () => json({ error: 'module_off', errors: ['This feature is switched off right now.'] }, 404);

/** POST /hooks/brevo, with Authorization: Bearer <BREVO_WEBHOOK_TOKEN>. */
async function brevoHook({ env, request }) {
  const secret = typeof env.BREVO_WEBHOOK_TOKEN === 'string' ? env.BREVO_WEBHOOK_TOKEN.trim() : '';
  const given = /^Bearer\s+(\S+)$/i.exec(request.headers.get('authorization') ?? '')?.[1] ?? '';
  // Constant time whatever the token's length: both sides hashed first.
  const match = secret !== '' && safeEqual(await sha256Hex(given), await sha256Hex(secret));
  if (!match || !(await emailTrackingOn(env))) return hidden();
  const text = await readCapped(request);
  if (text === null) return json({ error: 'too_large' }, 413);
  let body;
  try { body = JSON.parse(text); } catch { return json({ error: 'bad_json' }, 400); }
  const list = (Array.isArray(body) ? body : [body]).slice(0, MAX_EVENTS);
  const rows = (await Promise.all(list.map(eventRow))).filter(Boolean);
  const now = nowIso();
  let kept = 0;
  if (rows.length) {
    const out = await env.DB.batch(rows.map((r) => env.DB.prepare(
      `insert into email_events (id, email, series, event, kind, link, message_id, happened_at, created_at)
       values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9) on conflict (id) do nothing`
    ).bind(r.id, r.email, r.series, r.event, r.kind, r.link, r.message_id, r.happened_at, now)));
    kept = out.reduce((n, r) => n + (r.meta?.changes ?? 0), 0);
  }
  console.log(`brevo-hook ${JSON.stringify({ received: list.length, kept, dropped: list.length - rows.length })}`);
  return json({ ok: true, kept });
}

/** An address's events, for removing a card or deleting an account (a statement for the caller's batch). */
export const forgetEmailEventsStatement = (env, email) =>
  env.DB.prepare('delete from email_events where email = ?1').bind(String(email ?? '').trim().toLowerCase());

/** Whether migration 0063 has made the table (deletions must not fail on a database without it). */
export async function emailEventsExist(env) {
  return Boolean(await env.DB.prepare("select 1 from sqlite_master where type = 'table' and name = 'email_events'").first());
}

const CHUNK_OPTED = 90;
/**
 * Lower-cased addresses that unsubscribed or marked any email of ours as spam (email_events), from these. An empty set
 * before migration 0063. Used by the invite batch send (emailSendControls.js) and kit modules' own emails (moduleEmail.js).
 */
export async function optedOutAddresses(env, emails) {
  const want = [...new Set(emails.map((e) => String(e ?? '').trim().toLowerCase()).filter(Boolean))];
  const out = new Set();
  if (!want.length || !(await emailEventsExist(env))) return out;
  for (let i = 0; i < want.length; i += CHUNK_OPTED) {
    const part = want.slice(i, i + CHUNK_OPTED);
    const { results } = await env.DB.prepare(`select distinct email from email_events where event in ('unsubscribed', 'complained')
      and email in (${part.map((_, j) => '?' + (j + 1)).join(', ')})`).bind(...part).all();
    for (const r of results) out.add(r.email);
  }
  return out;
}

/**
 * Records that this address unsubscribed from a series email (our own unsubscribe link, not Brevo's webhook), so every
 * later send skips it (optedOutAddresses). Answers false before migration 0063 or for an address or series it can't take.
 */
export async function recordUnsubscribe(env, email, series, kind) {
  const e = String(email ?? '').trim().toLowerCase();
  if (!EMAIL.test(e) || !SERIES.includes(series) || !(await emailEventsExist(env))) return false;
  const now = nowIso();
  await env.DB.prepare(`insert into email_events (id, email, series, event, kind, link, message_id, happened_at, created_at)
    values (?1, ?2, ?3, 'unsubscribed', ?4, null, null, ?5, ?5)`).bind(crypto.randomUUID(), e, series, String(kind ?? 'unsubscribe').slice(0, 40), now).run();
  return true;
}

/**
 * The switch: on only when its row says so (it starts off, so a missing row reads as off), its gate is open, and
 * migration 0063 has made the table. A Worker deployed before the migration never reads or writes email_events: the
 * list shows no envelopes, the daily job skips, the webhook answers 404 and invites go out untagged.
 */
export async function emailTrackingOn(env) {
  const row = await env.DB.prepare("select enabled from community_modules where id = 'email_tracking'").first();
  return row?.enabled === 1 && (await gateOpen(env, 'email_tracking')) && (await emailEventsExist(env));
}

/** Daily, while the switch is on (R-001: off, nothing runs or is read): events older than 12 months go. Counts only. */
export async function runEmailRetention(env, at = new Date()) {
  if (!(await emailTrackingOn(env))) return { status: 200, body: { skipped: 'Email tracking is switched off.' } };
  const cutoff = new Date(at.getTime() - RETENTION_DAYS * 86400e3).toISOString();
  const r = await env.DB.prepare('delete from email_events where happened_at < ?1 or created_at < ?1').bind(cutoff).run();
  const deleted = r.meta?.changes ?? 0;
  if (deleted) console.log(`email-retention ${JSON.stringify({ deleted })}`);
  return { status: 200, body: { deleted } };
}

/**
 * Per email asked, per series email that has events: the times it was sent, delivered and opened (newest 20 each), the
 * links clicked with their times (newest 20), and the last bounce, complaint or unsubscribe. A Map of email to
 * { [series]: {...} }, empty objects for emails with nothing.
 */
export async function emailSeriesFor(env, emails) {
  const want = [...new Set(emails.map((e) => String(e ?? '').trim().toLowerCase()).filter(Boolean))];
  const out = new Map(want.map((e) => [e, {}]));
  for (let i = 0; i < want.length; i += CHUNK) {
    const part = want.slice(i, i + CHUNK);
    const { results } = await env.DB.prepare(
      `select email, series, event, kind, link, happened_at from email_events where email in (${part.map((_, j) => '?' + (j + 1)).join(', ')})
        order by happened_at desc`
    ).bind(...part).all();
    for (const r of results) {
      const per = out.get(r.email);
      if (!per) continue;
      const s = (per[r.series] ??= { sent: [], delivered: [], opened: [], clicks: [], bounce: null, complained: null, unsubscribed: null });
      if (r.event === 'clicked') { if (s.clicks.length < 20) s.clicks.push({ link: r.link, at: r.happened_at }); }
      else if (r.event === 'bounced') { s.bounce ??= { kind: r.kind, at: r.happened_at }; }
      else if (r.event === 'complained' || r.event === 'unsubscribed') { s[r.event] ??= r.happened_at; }
      else if (s[r.event].length < 20) s[r.event].push(r.happened_at);
    }
  }
  return out;
}

const norm = (e) => String(e ?? '').trim().toLowerCase();

/**
 * EMAILTRACK-002: the same answer as emailSeriesFor, per card, from every address the card has had. A card the Super
 * Admin edited (signup_card_edit) keeps the address it arrived with in website_email: the website's confirmation went
 * there, and Brevo events that arrive after the edit for mail sent before it are stored under it. The edit moves the
 * events it finds to the new address; this picks up the rest. An old address is read only when no other card has it, as
 * its email or its website_email, so one card's events never show on another. cards: [{ email, website_email }].
 * Answers a Map of the card's email (lowercased) to { [series]: {...} }, in time order across addresses, newest 20 per
 * list, each event row once. A card with one address reads exactly as emailSeriesFor.
 */
export async function emailSeriesForCards(env, cards) {
  const owner = new Map(); // address -> the card email its events show on
  const olds = new Map(); // old address -> the card email that kept it
  for (const c of cards) {
    const email = norm(c?.email);
    if (!email) continue;
    owner.set(email, email);
    const old = norm(c?.website_email);
    if (old && old !== email) olds.set(old, olds.has(old) ? null : email);
  }
  // Old addresses some other card holds (or two cards both kept) are dropped. The whole table is asked, not only the cards
  // listed, since the list is filtered and capped.
  const candidates = [...olds].filter(([a, e]) => e && !owner.has(a)).map(([a]) => a);
  for (let i = 0; i < candidates.length; i += CHUNK) {
    const part = candidates.slice(i, i + CHUNK);
    const marks = part.map((_, j) => '?' + (j + 1)).join(', ');
    const { results } = await env.DB.prepare(
      `select lower(email) as a from onboarding_signups where lower(email) in (${marks})
       union all select lower(website_email) as a from onboarding_signups where lower(website_email) in (${marks})`
    ).bind(...part).all();
    const seen = new Map();
    for (const r of results) seen.set(r.a, (seen.get(r.a) ?? 0) + 1);
    for (const a of part) if ((seen.get(a) ?? 0) === 1) owner.set(a, olds.get(a));
  }
  const out = new Map([...new Set(owner.values())].map((e) => [e, {}]));
  const want = [...owner.keys()];
  const rows = [];
  for (let i = 0; i < want.length; i += CHUNK) {
    const part = want.slice(i, i + CHUNK);
    const { results } = await env.DB.prepare(
      `select id, email, series, event, kind, link, happened_at from email_events where email in (${part.map((_, j) => '?' + (j + 1)).join(', ')})
        order by happened_at desc`
    ).bind(...part).all();
    rows.push(...results);
  }
  // Newest first across every address and chunk; stable, so one address keeps the database's order.
  rows.sort((a, b) => (a.happened_at < b.happened_at ? 1 : a.happened_at > b.happened_at ? -1 : 0));
  const done = new Set();
  for (const r of rows) {
    if (done.has(r.id)) continue;
    done.add(r.id);
    const per = out.get(owner.get(r.email));
    if (!per) continue;
    const s = (per[r.series] ??= { sent: [], delivered: [], opened: [], clicks: [], bounce: null, complained: null, unsubscribed: null });
    if (r.event === 'clicked') { if (s.clicks.length < 20) s.clicks.push({ link: r.link, at: r.happened_at }); }
    else if (r.event === 'bounced') { s.bounce ??= { kind: r.kind, at: r.happened_at }; }
    else if (r.event === 'complained' || r.event === 'unsubscribed') { s[r.event] ??= r.happened_at; }
    else if (s[r.event].length < 20) s[r.event].push(r.happened_at);
  }
  return out;
}

export const emailTrackingRoutes = [
  { method: 'POST', path: '/hooks/brevo', module: 'email_tracking', allow: anyone, handler: brevoHook },
];
