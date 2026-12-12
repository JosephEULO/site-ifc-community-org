// One way to send a transactional email (sign-in codes, invites, notices): Brevo first, then, when Brevo can't take it
// right now, Resend (POST https://api.resend.com/emails with RESEND_API_KEY). Both send from BREVO_SENDER_EMAIL.
//
// When the fallback is used: Brevo can't be reached, answers 5xx or 429, says the daily allowance or credits are used
// up, or has no key; or the caller already knows Brevo's day is full (skipBrevo). Never for a refused address or another
// 4xx about the email itself (it would be refused again), nor for a wrong Brevo key or sender (fix the setting).
// Switch: EMAIL_FALLBACK = "resend" turns it on; anything else, or no value, leaves it off. RESEND_API_KEY is a secret
// set in the Cloudflare dashboard, never in wrangler.jsonc.
//
// Not for the newsletter or any other bulk or marketing email: those keep calling Brevo alone.
//
// Log lines carry the kind of email, the provider and the outcome, never an address, a subject or the content.

export const BREVO_ENDPOINT = 'https://api.brevo.com/v3/smtp/email';
export const RESEND_ENDPOINT = 'https://api.resend.com/emails';
/** Prefix on email_outbox.provider_message_id for an email Resend sent (Brevo's ids are stored as they come). */
export const RESEND_ID_PREFIX = 'resend:';

const str = (v) => (typeof v === 'string' ? v.trim() : '');
const cut = (s, n = 300) => String(s).slice(0, n);

export function senderOf(env) {
  const email = str(env.BREVO_SENDER_EMAIL);
  return email ? { email, name: str(env.BREVO_SENDER_NAME) || 'Indie Film Collective' } : null;
}
export function brevoKey(env) { return str(env.BREVO_API_KEY) || null; }
export function resendKey(env) { return str(env?.RESEND_API_KEY) || null; }
export function fallbackOn(env) { return str(env?.EMAIL_FALLBACK).toLowerCase() === 'resend'; }
/** The fallback is switched on, has its key and a sender: an email can go out even without Brevo. */
export function fallbackReady(env) { return fallbackOn(env) && Boolean(resendKey(env)) && Boolean(senderOf(env)); }

function log(kind, provider, outcome, detail) {
  console.log(`email-send ${JSON.stringify({ kind, provider, outcome, ...(detail ? { detail: cut(detail, 80) } : {}) })}`);
}

/**
 * Brevo, as senders.js sent it: { outcome: 'sent' | 'retry' | 'failed', error, stop, messageId, fallback }, where
 * fallback says whether Resend may take the email instead.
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

/** "Name <email>" as Resend's from field wants it; quotes and angle brackets can't be in the name. */
const fromHeader = (sender) => `${sender.name.replace(/["<>\r\n]/g, '').trim() || 'Indie Film Collective'} <${sender.email}>`;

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
  return { outcome: 'failed', error: why, detail: name || String(res.status) };
}

/**
 * Send one transactional email. msg: { to: { email, name? }, subject, html, text, replyTo?, headers?, tags?, kind }.
 * opts.skipBrevo: Brevo's day is already full, go straight to the fallback (when it's on).
 * Answers { outcome: 'sent' | 'retry' | 'failed' | 'not_configured', provider: 'brevo' | 'resend' | null, messageId,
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

  const fb = await viaResend(env, sender, msg);
  log(kind, 'resend', fb.outcome, fb.outcome === 'sent' ? (brevo ? `after_brevo_${brevo.detail}` : (key ? 'brevo_day_full' : 'no_brevo_key')) : fb.detail);
  if (fb.outcome === 'sent') return { outcome: 'sent', provider: 'resend', messageId: fb.messageId };
  const error = cut(brevo ? `${brevo.error} Then: ${fb.error}` : fb.error);
  return { outcome: fb.outcome, provider: 'resend', error, stop: Boolean(fb.stop) };
}

/** What to store in email_outbox.provider_message_id: Brevo's id as it comes, Resend's with a prefix. */
export function storedMessageId(r) {
  if (!r.messageId) return r.provider === 'resend' ? RESEND_ID_PREFIX : null;
  return (r.provider === 'resend' ? RESEND_ID_PREFIX + r.messageId : r.messageId).slice(0, 200);
}
