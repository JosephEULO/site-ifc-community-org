// One way to send a transactional email (sign-in codes, invites, notices): Brevo first, then, when Brevo can't take it
// right now, the fallbacks named in EMAIL_FALLBACK, in order: "resend" (POST https://api.resend.com/emails with
// RESEND_API_KEY) and "cloudflare" (Cloudflare Email Service through the send_email binding EMAIL). All send from
// BREVO_SENDER_EMAIL.
//
// When the fallback is used: Brevo can't be reached, answers 5xx or 429, says the daily allowance or credits are used
// up, or has no key; or the caller already knows Brevo's day is full (skipBrevo). Never for a refused address or another
// 4xx about the email itself (it would be refused again), nor for a wrong Brevo key or sender (fix the setting).
// Switch: EMAIL_FALLBACK is an ordered comma list, e.g. "resend" or "resend,cloudflare". Unknown names are ignored; empty
// or missing turns the fallback off. A fallback is tried only when ready (Resend: RESEND_API_KEY set; Cloudflare: the
// EMAIL binding exists); one that isn't is skipped with a "not_ready" log line. The chain stops at the first that sends,
// and at a "failed" (the email itself was refused); a "retry" moves on to the next. RESEND_API_KEY is a secret set in
// the Cloudflare dashboard, never in wrangler.jsonc.
//
// Swapping the primary: EMAIL_PRIMARY = "brevo" (default) or "cloudflare" (or "resend") makes that sender go first for
// transactional email, with Brevo as its backup, then the rest of EMAIL_FALLBACK. No code change needed.
//
// Not for the newsletter or any other bulk or marketing email: those keep calling Brevo alone.
//
// Log lines carry the kind of email, the provider and the outcome, never an address, a subject or the content.
//
// Two senders. Account email (sign-in codes, invites, Lab and billing notices, support and team mail) comes from
// BREVO_SENDER_EMAIL. Member updates (msg.stream "updates": the weekly summary, the Community Guide's emails, the
// newsletter) come from UPDATES_SENDER_EMAIL (name UPDATES_SENDER_NAME), with Reply-To set to that address. When it
// isn't set, updates come from BREVO_SENDER_EMAIL as before. When a sender refuses the updates address because it isn't
// a verified sender there, that sender sends the same email again from BREVO_SENDER_EMAIL (Reply-To unchanged), so the
// email isn't dropped.

import { trackingFlag } from './regionalTracking.js';

export const BREVO_ENDPOINT = 'https://api.brevo.com/v3/smtp/email';
export const RESEND_ENDPOINT = 'https://api.resend.com/emails';
/** Prefixes on email_outbox.provider_message_id for an email a fallback sent (Brevo's ids are stored as they come). */
export const ID_PREFIX = { resend: 'resend:', cloudflare: 'cloudflare:' };
export const RESEND_ID_PREFIX = ID_PREFIX.resend;
export const CLOUDFLARE_ID_PREFIX = ID_PREFIX.cloudflare;
export const FALLBACKS = ['resend', 'cloudflare'];

/**
 * The From names, as set for each address in Brevo, Senders: support@ is "ifc | Member Support" (account email) and
 * hello@ is "ifc | Community" (member updates). BREVO_SENDER_NAME and UPDATES_SENDER_NAME override them. An update sent
 * from support@ because hello@ was refused carries support@'s name, so each address always shows its own name.
 */
export const ACCOUNT_SENDER_NAME = 'ifc | Member Support';
export const UPDATES_SENDER_NAME = 'ifc | Community';

const str = (v) => (typeof v === 'string' ? v.trim() : '');
const cut = (s, n = 300) => String(s).slice(0, n);

export function senderOf(env) {
  const email = str(env.BREVO_SENDER_EMAIL);
  return email ? { email, name: str(env.BREVO_SENDER_NAME) || ACCOUNT_SENDER_NAME } : null;
}
/** The member-updates sender (UPDATES_SENDER_EMAIL), or null when unset or the same as the account sender. */
export function updatesSenderOf(env) {
  const email = str(env?.UPDATES_SENDER_EMAIL);
  if (!email || email.toLowerCase() === str(env?.BREVO_SENDER_EMAIL).toLowerCase()) return null;
  return { email, name: str(env.UPDATES_SENDER_NAME) || UPDATES_SENDER_NAME };
}
export function brevoKey(env) { return str(env.BREVO_API_KEY) || null; }
export function resendKey(env) { return str(env?.RESEND_API_KEY) || null; }
/** EMAIL_FALLBACK as an ordered list of known fallbacks, without repeats. */
export function fallbackList(env) {
  return [...new Set(str(env?.EMAIL_FALLBACK).toLowerCase().split(',').map((n) => n.trim()).filter((n) => FALLBACKS.includes(n)))];
}
/** Whether one fallback could send right now (its key or binding is there). */
export function providerReady(env, name) {
  if (name === 'brevo') return Boolean(brevoKey(env));
  if (name === 'resend') return Boolean(resendKey(env));
  if (name === 'cloudflare') return Boolean(env?.EMAIL && typeof env.EMAIL.send === 'function');
  return false;
}
export const PRIMARIES = ['brevo', 'cloudflare', 'resend'];
/** EMAIL_PRIMARY: who sends transactional email first. "brevo" (the default, also for anything unknown) or a fallback's name. */
export function primaryOf(env) {
  const p = str(env?.EMAIL_PRIMARY).toLowerCase();
  return PRIMARIES.includes(p) ? p : 'brevo';
}
/**
 * The order senders are tried in: the primary, then Brevo when it isn't the primary (it becomes the backup), then the
 * fallbacks in EMAIL_FALLBACK not already named. The newsletter never uses this: it always goes through Brevo.
 */
export function senderOrder(env) {
  const order = [primaryOf(env)];
  if (!order.includes('brevo')) order.push('brevo');
  for (const n of fallbackList(env)) if (!order.includes(n)) order.push(n);
  return order;
}
export function fallbackOn(env) { return senderOrder(env).length > 1; }
/** A sender is set and a sender other than Brevo is ready: an email can go out even when Brevo can't take it. */
export function fallbackReady(env) { return Boolean(senderOf(env)) && senderOrder(env).some((n) => n !== 'brevo' && providerReady(env, n)); }

/** Today in New York (YYYY-MM-DD), the day the senders count by (senders.js nyToday). */
export const nyDay = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);

/** One more in today's email_send_counts row (migrations/0034). Counting never stops an email. */
async function count(env, provider, outcome) {
  if (!env?.DB) return;
  try {
    await env.DB.prepare(`insert into email_send_counts (day, provider, outcome, n) values (?1, ?2, ?3, 1)
      on conflict (day, provider, outcome) do update set n = n + 1`).bind(nyDay(), provider, outcome).run();
  } catch (e) {
    console.log(`email-send ${JSON.stringify({ count: 'failed', detail: cut(e?.message ?? e, 80) })}`);
  }
}

function log(kind, provider, outcome, detail) {
  console.log(`email-send ${JSON.stringify({ kind, provider, outcome, ...(detail ? { detail: cut(detail, 80) } : {}) })}`);
}

/**
 * Brevo, as senders.js sent it: { outcome: 'sent' | 'retry' | 'failed', error, stop, messageId, fallback }, where
 * fallback says whether a fallback may take the email instead.
 */
async function viaBrevo(env, key, sender, msg) {
  let res;
  try {
    res = await fetch(BREVO_ENDPOINT, {
      method: 'POST',
      headers: { 'api-key': key, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        sender,
        to: [{ email: msg.to.email, ...(msg.to.name ? { name: cut(msg.to.name, 70) } : {}), ...(await trackingFlag(env, msg.to.email, msg.regional)) }],
        subject: msg.subject,
        htmlContent: msg.html,
        textContent: msg.text,
        ...(msg.replyTo ? { replyTo: { email: msg.replyTo } } : {}),
        ...(msg.headers ? { headers: msg.headers } : {}),
        tags: msg.tags ?? [],
      }),
    });
  } catch (e) {
    return { outcome: 'retry', error: cut(`Couldn't reach Brevo: ${e?.message ?? e}`), stop: true, fallback: true, detail: 'network' };
  }
  let data = {};
  try { data = await res.json(); } catch { /* an empty answer */ }
  if (res.ok) return { outcome: 'sent', messageId: typeof data?.messageId === 'string' ? data.messageId : null };
  const said = `${data?.code ?? ''} ${data?.message ?? ''}`;
  const why = cut(`Brevo answered ${res.status}${data?.message ? `: ${data.message}` : ''}`);
  if (res.status === 429 || res.status >= 500) return { outcome: 'retry', error: why, stop: true, fallback: true, detail: String(res.status) };
  if (res.status === 402 || /not_enough_credits|daily limit|limit exceeded|quota/i.test(said)) {
    return { outcome: 'retry', error: why, stop: true, fallback: true, detail: 'daily_limit' };
  }
  if (res.status === 401 || res.status === 403) return { outcome: 'retry', error: cut(`${why}. Check the Brevo key in the data service’s settings.`), stop: true, fallback: false, detail: String(res.status) };
  if (/sender|not activated|suspended|unauthori[sz]ed|permission denied/i.test(said)) {
    return { outcome: 'retry', error: cut(`${why}. Check the sender in the data service’s settings and in Brevo, Senders.`), stop: true, fallback: false, detail: 'sender', senderRejected: true };
  }
  return { outcome: 'failed', error: why, fallback: false, detail: String(res.status) };
}

/** "Name <email>" as Resend's from field wants it; quotes and angle brackets can't be in the name. */
const fromHeader = (sender) => `${sender.name.replace(/["<>\r\n]/g, '').trim() || ACCOUNT_SENDER_NAME} <${sender.email}>`;

async function viaResend(env, sender, msg) {
  const key = resendKey(env);
  if (!key) return { outcome: 'retry', error: 'The Resend fallback is on, but RESEND_API_KEY isn’t set.', stop: true, detail: 'no_key' };
  let res;
  try {
    res = await fetch(RESEND_ENDPOINT, {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        from: fromHeader(sender),
        to: [msg.to.email],
        subject: msg.subject,
        ...(msg.html ? { html: msg.html } : {}),
        ...(msg.text ? { text: msg.text } : {}),
        ...(msg.replyTo ? { reply_to: msg.replyTo } : {}),
        ...(msg.headers ? { headers: msg.headers } : {}),
      }),
    });
  } catch (e) {
    return { outcome: 'retry', error: cut(`Couldn't reach Resend: ${e?.message ?? e}`), stop: true, detail: 'network' };
  }
  let data = {};
  try { data = await res.json(); } catch { /* an empty answer */ }
  if (res.ok) return { outcome: 'sent', messageId: typeof data?.id === 'string' ? data.id : null };
  const name = typeof data?.name === 'string' ? data.name : '';
  const why = cut(`Resend answered ${res.status}${name ? ` ${name}` : ''}${data?.message ? `: ${data.message}` : ''}`);
  // 429: rate_limit_exceeded, daily_quota_exceeded, monthly_quota_exceeded. 5xx: application_error and the like.
  if (res.status === 429 || res.status >= 500) return { outcome: 'retry', error: why, stop: true, detail: name || String(res.status) };
  // 401/403: the key is missing, wrong, not active or suspended, or the sender's domain isn't verified in Resend.
  if (res.status === 401 || res.status === 403) {
    return { outcome: 'retry', error: cut(`${why}. Check RESEND_API_KEY in the data service’s settings and that the sender’s domain is verified in Resend.`), stop: true, detail: name || String(res.status) };
  }
  if (name === 'invalid_from_address') return { outcome: 'retry', error: why, stop: true, detail: name, senderRejected: true };
  return { outcome: 'failed', error: why, detail: name || String(res.status) };
}

// Email Service error codes (Workers API): the ones worth trying again later; the rest are about this email.
const CF_RETRY = new Set(['E_RATE_LIMIT_EXCEEDED', 'E_DAILY_LIMIT_EXCEEDED', 'E_INTERNAL_SERVER_ERROR', 'E_EMAIL_SENDING_NOT_READY',
  'E_SENDER_DOMAIN_NOT_AVAILABLE', 'E_SENDER_DOMAIN_NOT_CONFIGURED', 'E_SENDER_NOT_VERIFIED']);

async function viaCloudflare(env, sender, msg) {
  if (!env.EMAIL || typeof env.EMAIL.send !== 'function') {
    return { outcome: 'retry', error: 'The Cloudflare Email fallback is listed, but the EMAIL binding is missing.', stop: true, detail: 'not_bound' };
  }
  try {
    const r = await env.EMAIL.send({
      from: { email: sender.email, name: sender.name },
      to: msg.to.name ? { email: msg.to.email, name: cut(msg.to.name, 70) } : msg.to.email,
      subject: msg.subject,
      ...(msg.html ? { html: msg.html } : {}),
      ...(msg.text ? { text: msg.text } : {}),
      ...(msg.replyTo ? { replyTo: msg.replyTo } : {}),
      ...(msg.headers ? { headers: msg.headers } : {}),
    });
    return { outcome: 'sent', messageId: typeof r?.messageId === 'string' ? r.messageId : null };
  } catch (e) {
    const code = typeof e?.code === 'string' ? e.code : (e instanceof TypeError ? 'TypeError' : 'unknown');
    const error = cut(`Cloudflare Email answered ${code}${e?.message ? `: ${e.message}` : ''}`);
    // The from address isn't verified, or isn't in the binding's allowed_sender_addresses.
    if (code === 'E_SENDER_NOT_VERIFIED' || /allowed_sender|sender .*not allowed|not an allowed sender/i.test(String(e?.message ?? ''))) {
      return { outcome: 'retry', error, stop: true, detail: code, senderRejected: true };
    }
    return CF_RETRY.has(code) || code === 'unknown'
      ? { outcome: 'retry', error, stop: true, detail: code }
      : { outcome: 'failed', error, detail: code };
  }
}


const VIA = { resend: viaResend, cloudflare: viaCloudflare };

/**
 * Send one transactional email. msg: { to: { email, name? }, subject, html, text, replyTo?, headers?, tags?, kind, stream?, regional? }.
 * regional: the regional_email_tracking switch, when the caller already read it for a run of many emails.
 * stream "updates": from UPDATES_SENDER_EMAIL with Reply-To to it, falling back to BREVO_SENDER_EMAIL per sender when
 * the updates address is refused (see the top of this file). Anything else is account email from BREVO_SENDER_EMAIL.
 * opts.skipBrevo: Brevo's day is already full, go straight to the fallback (when it's on).
 * Answers { outcome: 'sent' | 'retry' | 'failed' | 'not_configured', provider: 'brevo' | 'resend' | 'cloudflare' | null, messageId,
 * error, stop }. 'not_configured' means neither Brevo nor the fallback could be tried.
 */
async function send(env, msg, { skipBrevo = false } = {}) {
  const kind = msg.kind || msg.tags?.[0] || 'email';
  const account = senderOf(env);
  if (!account) { log(kind, null, 'not_configured', 'no_sender'); return { outcome: 'not_configured', provider: null, error: 'No sender address is set.', stop: true }; }
  const updates = msg.stream === 'updates' ? updatesSenderOf(env) : null;
  const sender = updates ?? account;
  if (updates && !msg.replyTo) msg = { ...msg, replyTo: updates.email };
  const via = (name, from) => (name === 'brevo' ? viaBrevo(env, brevoKey(env), from, msg) : VIA[name](env, from, msg));
  const order = senderOrder(env);
  const errors = [];
  let last = null;
  let skippedBrevo = false;
  for (const name of order) {
    if (name === 'brevo' && skipBrevo && providerReady(env, 'brevo')) { skippedBrevo = true; log(kind, 'brevo', 'skipped', 'brevo_day_full'); continue; }
    if (!providerReady(env, name)) { log(kind, name, 'not_ready'); continue; }
    let r = await via(name, sender);
    let fromAccount = false;
    if (updates && r.senderRejected) {
      // The updates address isn't a verified sender here yet: the same sender sends it from the account address.
      log(kind, name, 'sender_refused', 'updates_sender');
      r = await via(name, account);
      fromAccount = true;
    }
    const first = name === order[0];
    log(kind, name, r.outcome, r.outcome === 'sent' ? (first ? (fromAccount ? 'account_sender' : null) : 'fallback') : r.detail);
    if (r.outcome === 'sent') {
      return { outcome: 'sent', provider: name, messageId: r.messageId, ...(first ? {} : { fallback: true }), ...(fromAccount ? { senderFallback: true } : {}) };
    }
    errors.push(r.error);
    last = { outcome: r.outcome, provider: name, stop: name === 'brevo' ? Boolean(r.stop) : r.outcome !== 'failed' };
    // Brevo says whether another sender may try (not for a refused address or a wrong key/sender); for the others a
    // "retry" moves on and a "failed" (the email itself was refused) stops the chain.
    const moveOn = name === 'brevo' ? r.fallback : r.outcome === 'retry';
    if (!moveOn) break;
  }
  if (last) return { outcome: last.outcome, provider: last.provider, error: cut(errors.join(' Then: ')), stop: last.stop };
  // No sender could be tried.
  if (skippedBrevo) { log(kind, null, 'retry', 'brevo_day_full'); return { outcome: 'retry', provider: null, error: 'Brevo’s emails for today are used up and no other sender is ready.', stop: true }; }
  log(kind, null, 'not_configured', 'no_sender_ready');
  return { outcome: 'not_configured', provider: null, error: 'No sender is ready (no Brevo key, no fallback ready).', stop: true };
}

export async function sendTransactionalEmail(env, msg, opts = {}) {
  const r = await send(env, msg, opts);
  await count(env, r.outcome === 'sent' ? r.provider : 'none', r.outcome);
  return r;
}

/** What to store in email_outbox.provider_message_id: Brevo's id as it comes, a fallback's with its prefix. */
export function storedMessageId(r) {
  const prefix = ID_PREFIX[r.provider] ?? '';
  if (!r.messageId) return prefix || null;
  return (prefix + r.messageId).slice(0, 200);
}
