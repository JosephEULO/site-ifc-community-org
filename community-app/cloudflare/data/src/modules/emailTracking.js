// Email tracking on the request cards (owner, Dec 18, 2026: "I want the email banners on the sign up cards too";
// migrations/0063_email_tracking.sql). Switch email_tracking, a feature of onboarding, off to start.
//   * POST /hooks/brevo/:token: Brevo's transactional webhook. The token in the path must equal the Worker secret
//     BREVO_WEBHOOK_TOKEN (set with `wrangler secret put`, never in the repo). Off, or with no secret set, it answers 404;
//     a wrong token 401. Each event of an email in the onboarding series (known by its Brevo tag, SERIES_TAGS) is kept
//     once (email_events.id is a hash of message, event, time and link); everything else is answered 200 and dropped, so
//     Brevo doesn't send it again.
//   * emailSeriesFor(env, emails): what the Super Admin's list (onboarding.js) shows per card, while the switch is on.
// Opens can be counted automatically by Apple Mail Privacy Protection; clicks are the reliable signal (the screen says so).
// Only counts are logged, never an address.
import { anyone } from '../policies.js';
import { json, nowIso } from '../http.js';
import { moduleOn } from '../modules.js';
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

/** One Brevo event as our row, or null when it isn't one we keep. */
export async function eventRow(e) {
  const event = BREVO_EVENTS[String(e?.event ?? '').toLowerCase()];
  const series = seriesOf(e);
  const email = String(e?.email ?? '').trim().toLowerCase();
  if (!event || !series || email.length > 254 || !EMAIL.test(email)) return null;
  const link = event === 'clicked' && typeof e.link === 'string' && /^https?:\/\//i.test(e.link) ? e.link.slice(0, 500) : null;
  const messageId = typeof e['message-id'] === 'string' ? e['message-id'].slice(0, 200) : (e.id != null ? String(e.id).slice(0, 200) : null);
  const happened = timeOf(e);
  const kind = String(e.event).toLowerCase().slice(0, 40);
  // opened and unique_opened for the same open share one id; so do retries of any event.
  const id = await sha256Hex(['brevo', messageId ?? email + series, event, happened, link ?? ''].join('|'));
  return { id, email, series, event, kind, link, message_id: messageId, happened_at: happened };
}

/** POST /hooks/brevo/:token */
async function brevoHook({ env, params, request }) {
  const secret = typeof env.BREVO_WEBHOOK_TOKEN === 'string' ? env.BREVO_WEBHOOK_TOKEN.trim() : '';
  if (!secret || !(await moduleOn(env, 'email_tracking'))) return json({ error: 'not_found' }, 404);
  if (!safeEqual(String(params.token ?? ''), secret)) return json({ error: 'unauthorized' }, 401);
  let body;
  try { const t = await request.text(); if (t.length > 256 * 1024) return json({ error: 'too_large' }, 413); body = JSON.parse(t); } catch { return json({ error: 'bad_json' }, 400); }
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

export const emailTrackingRoutes = [
  { method: 'POST', path: '/hooks/brevo/:token', module: 'email_tracking', allow: anyone, handler: brevoHook },
];
