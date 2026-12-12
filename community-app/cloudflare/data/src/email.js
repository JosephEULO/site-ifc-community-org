// One way to send a transactional email (sign-in codes, invites, notices): Brevo first, then, when Brevo can't take it
// right now, Cloudflare Email Service through the `send_email` binding EMAIL. Both send from BREVO_SENDER_EMAIL.
//
// When the fallback is used: Brevo can't be reached, answers 5xx or 429, says the daily allowance or credits are used
// up, or has no key; or the caller already knows Brevo's day is full (skipBrevo). Never for a refused address or another
// 4xx about the email itself (it would be refused again), nor for a wrong Brevo key or sender (fix the setting).
// Switch: EMAIL_FALLBACK = "cloudflare" turns it on; anything else, or no value, leaves it off.
//
// Not for the newsletter or any other bulk or marketing email: Cloudflare Email Service is for transactional email only.
// Those keep calling Brevo alone.
//
// Log lines carry the kind of email, the provider and the outcome, never an address, a subject or the content.

export const BREVO_ENDPOINT = 'https://api.brevo.com/v3/smtp/email';
/** Prefix on email_outbox.provider_message_id for an email Cloudflare sent (Brevo's ids are stored as they come). */
export const CLOUDFLARE_ID_PREFIX = 'cloudflare:';

const str = (v) => (typeof v === 'string' ? v.trim() : '');
const cut = (s, n = 300) => String(s).slice(0, n);

export function senderOf(env) {
  const email = str(env.BREVO_SENDER_EMAIL);
  return email ? { email, name: str(env.BREVO_SENDER_NAME) || 'Indie Film Collective' } : null;
}
export function brevoKey(env) { return str(env.BREVO_API_KEY) || null; }
export function fallbackOn(env) { return str(env?.EMAIL_FALLBACK).toLowerCase() === 'cloudflare'; }
/** The fallback is switched on, bound and has a sender: an email can go out even without Brevo. */
export function fallbackReady(env) { return fallbackOn(env) && Boolean(env.EMAIL && typeof env.EMAIL.send === 'function') && Boolean(senderOf(env)); }

function log(kind, provider, outcome, detail) {
  console.log(`email-send ${JSON.stringify({ kind, provider, outcome, ...(detail ? { detail: cut(detail, 80) } : {}) })}`);
}

/**
 * Brevo, as senders.js sent it: { outcome: 'sent' | 'retry' | 'failed', error, stop, messageId, fallback }, where
 * fallback says whether Cloudflare may take the email instead.
 */
async function viaBrevo(env, key, sender, msg) {
  let res;
  try {
    res = await fetch(BREVO_ENDPOINT, {
      method: 'POST',
      headers: { 'api-key': key, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        sender,
        to: [{ email: msg.to.email, ...(msg.to.name ? { name: cut(msg.to.name, 70) } : {}) }],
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
    return { outcome: 'retry', error: cut(`${why}. Check the sender in the data service’s settings and in Brevo, Senders.`), stop: true, fallback: false, detail: 'sender' };
  }
  return { outcome: 'failed', error: why, fallback: false, detail: String(res.status) };
}

// Email Service error codes (Workers API): the ones worth trying again later; the rest are about this email.
const CF_RETRY = new Set(['E_RATE_LIMIT_EXCEEDED', 'E_DAILY_LIMIT_EXCEEDED', 'E_INTERNAL_SERVER_ERROR', 'E_EMAIL_SENDING_NOT_READY',
  'E_SENDER_DOMAIN_NOT_AVAILABLE', 'E_SENDER_DOMAIN_NOT_CONFIGURED', 'E_SENDER_NOT_VERIFIED']);

async function viaCloudflare(env, sender, msg) {
  if (!env.EMAIL || typeof env.EMAIL.send !== 'function') {
    return { outcome: 'retry', error: 'Cloudflare Email fallback is on, but the EMAIL binding is missing.', stop: true, detail: 'not_bound' };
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
    return CF_RETRY.has(code) || code === 'unknown'
      ? { outcome: 'retry', error, stop: true, detail: code }
      : { outcome: 'failed', error, detail: code };
  }
}

/**
 * Send one transactional email. msg: { to: { email, name? }, subject, html, text, replyTo?, headers?, tags?, kind }.
 * opts.skipBrevo: Brevo's day is already full, go straight to the fallback (when it's on).
 * Answers { outcome: 'sent' | 'retry' | 'failed' | 'not_configured', provider: 'brevo' | 'cloudflare' | null, messageId,
 * error, stop }. 'not_configured' means neither Brevo nor the fallback could be tried.
 */
export async function sendTransactionalEmail(env, msg, { skipBrevo = false } = {}) {
  const kind = msg.kind || msg.tags?.[0] || 'email';
  const sender = senderOf(env);
  const key = brevoKey(env);
  if (!sender) { log(kind, null, 'not_configured', 'no_sender'); return { outcome: 'not_configured', provider: null, error: 'No sender address is set.', stop: true }; }

  let brevo = null;
  if (key && !skipBrevo) {
    brevo = await viaBrevo(env, key, sender, msg);
    if (brevo.outcome === 'sent') { log(kind, 'brevo', 'sent'); return { outcome: 'sent', provider: 'brevo', messageId: brevo.messageId }; }
    log(kind, 'brevo', brevo.outcome, brevo.detail);
    if (!brevo.fallback || !fallbackOn(env)) return { outcome: brevo.outcome, provider: 'brevo', error: brevo.error, stop: Boolean(brevo.stop) };
  } else if (!fallbackOn(env)) {
    if (!key) { log(kind, null, 'not_configured', 'no_brevo_key'); return { outcome: 'not_configured', provider: null, error: 'Brevo isn’t connected and the fallback is off.', stop: true }; }
    log(kind, null, 'retry', 'brevo_day_full');
    return { outcome: 'retry', provider: null, error: 'Brevo’s emails for today are used up and the fallback is off.', stop: true };
  }

  const cf = await viaCloudflare(env, sender, msg);
  log(kind, 'cloudflare', cf.outcome, cf.outcome === 'sent' ? (brevo ? `after_brevo_${brevo.detail}` : (key ? 'brevo_day_full' : 'no_brevo_key')) : cf.detail);
  if (cf.outcome === 'sent') return { outcome: 'sent', provider: 'cloudflare', messageId: cf.messageId };
  const error = cut(brevo ? `${brevo.error} Then: ${cf.error}` : cf.error);
  return { outcome: cf.outcome, provider: 'cloudflare', error, stop: Boolean(cf.stop) };
}

/** What to store in email_outbox.provider_message_id: Brevo's id as it comes, Cloudflare's with a prefix. */
export function storedMessageId(r) {
  if (!r.messageId) return r.provider === 'cloudflare' ? CLOUDFLARE_ID_PREFIX : null;
  return (r.provider === 'cloudflare' ? CLOUDFLARE_ID_PREFIX + r.messageId : r.messageId).slice(0, 200);
}
