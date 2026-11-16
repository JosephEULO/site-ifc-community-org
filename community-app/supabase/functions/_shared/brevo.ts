/**
 * The community newsletter through Brevo (Services builder, Joey 2026-11-16). Resend keeps the site's own emails;
 * Brevo only sends the newsletter the Super Admin writes in Admin, Newsletter, at most the daily cap each day
 * (public.newsletter_claim_batch decides how many). Plain TypeScript with no imports, checked by brevo.test.ts.
 *
 * The newsletter is written as plain text: blank lines make paragraphs, single line breaks stay, and https web
 * addresses become links. Everything else is escaped, so no HTML from the text reaches the email.
 * Keys (Admin, API keys, Brevo): BREVO_API_KEY, BREVO_SENDER_EMAIL, BREVO_SENDER_NAME. Never in the code.
 */

export const BREVO_KEY_NAMES = ['BREVO_API_KEY', 'BREVO_SENDER_EMAIL', 'BREVO_SENDER_NAME'] as const;
export const BREVO_ENDPOINT = 'https://api.brevo.com/v3/smtp/email';

export interface BrevoConfig { apiKey: string; senderEmail: string; senderName: string }

export function readBrevoConfig(env: (name: string) => string | undefined): BrevoConfig | null {
  const apiKey = env('BREVO_API_KEY')?.trim();
  const senderEmail = env('BREVO_SENDER_EMAIL')?.trim();
  const senderName = env('BREVO_SENDER_NAME')?.trim() || 'Indie Film Collective';
  return apiKey && senderEmail ? { apiKey, senderEmail, senderName } : null;
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** Escaped text with https addresses turned into links (the address is escaped too). */
function linkify(line: string): string {
  const parts = line.split(/(https:\/\/[^\s<>"']+)/g);
  return parts.map((p, i) => {
    if (i % 2 === 0) return escapeHtml(p);
    // A full stop or comma right after an address belongs to the sentence.
    const m = /^(.*?)([.,;:!?)]*)$/.exec(p)!;
    const url = escapeHtml(m[1]!);
    return `<a href="${url}" style="color:#c8a24a">${url}</a>${escapeHtml(m[2]!)}`;
  }).join('');
}

export function newsletterParagraphs(body: string): string[] {
  return body.replace(/\r\n?/g, '\n').split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
}

export interface NewsletterEmail { subject: string; html: string; text: string }

/**
 * Who it goes to: a member (the footer names Settings) or a visitor who signed up on the site (file 56; no Settings).
 * intro: a member's first newsletter opens with a line saying why they get it and how to stop (Code Checker M1).
 */
export type NewsletterAudience = 'member' | 'visitor';
export const MEMBER_FOOTER = 'You get this as a member of the Indie Film Collective.';
export const VISITOR_FOOTER = 'You get this because you signed up for the Indie Film Collective newsletter.';
export const MEMBER_INTRO = 'You’re getting this because you’re a member of the Indie Film Collective. It comes now and then, and you can turn it off any time.';

export function renderNewsletter(input: { subject: string; body: string; name?: string | null; unsubscribeUrl: string; isTest?: boolean; kind?: NewsletterAudience; intro?: boolean }): NewsletterEmail {
  const paras = newsletterParagraphs(input.body);
  const visitor = input.kind === 'visitor';
  const intro = !visitor && Boolean(input.intro);
  const unsubscribe = escapeHtml(input.unsubscribeUrl);
  const subject = (input.isTest ? '[Test] ' : '') + input.subject.replace(/[\r\n]+/g, ' ').trim();
  const html = [
    '<!doctype html><html><body style="margin:0;padding:24px;background:#f6f4ef;font-family:Georgia,serif;color:#1d1b18">',
    '<div style="max-width:600px;margin:0 auto;background:#ffffff;padding:32px;border-radius:8px">',
    input.isTest ? '<p style="font-family:Arial,sans-serif;font-size:13px;color:#8a6d1f">Test copy: only you got this one.</p>' : '',
    intro ? `<p style="font-family:Arial,sans-serif;font-size:13px;line-height:1.5;color:#6b665c;margin:0 0 20px;padding:10px 12px;background:#f6f4ef;border-radius:6px">${escapeHtml(MEMBER_INTRO)} <a href="${unsubscribe}" style="color:#6b665c">Unsubscribe</a> in one click, or in your settings.</p>` : '',
    `<h1 style="font-size:24px;line-height:1.3;margin:0 0 20px">${escapeHtml(subject.replace(/^\[Test\] /, ''))}</h1>`,
    ...paras.map((p) => `<p style="font-size:16px;line-height:1.6;margin:0 0 16px">${p.split('\n').map(linkify).join('<br>')}</p>`),
    '<hr style="border:none;border-top:1px solid #e6e1d6;margin:28px 0 16px">',
    '<p style="font-family:Arial,sans-serif;font-size:12px;line-height:1.5;color:#6b665c">',
    visitor
      ? `${VISITOR_FOOTER} <a href="${unsubscribe}" style="color:#6b665c">Unsubscribe</a> in one click.</p>`
      : `${MEMBER_FOOTER} <a href="${unsubscribe}" style="color:#6b665c">Unsubscribe</a> in one click, or turn it off any time in your settings.</p>`,
    '</div></body></html>',
  ].join('');
  const text = [input.isTest ? 'Test copy: only you got this one.\n' : '',
    intro ? `${MEMBER_INTRO} Unsubscribe in one click: ${input.unsubscribeUrl}\n\n` : '',
    paras.join('\n\n'), '\n\n--\n',
    visitor ? `${VISITOR_FOOTER} Unsubscribe in one click:\n` : `${MEMBER_FOOTER} Turn it off any time in your settings, or unsubscribe in one click:\n`,
    `Unsubscribe: ${input.unsubscribeUrl}`].join('');
  return { subject, html, text };
}

/** The double opt-in email for a visitor's sign-up (file 56). The link opens the site's confirm page, which has a button,
 * so a mail scanner opening links can't confirm for them. */
export function renderConfirmEmail(confirmUrl: string): NewsletterEmail {
  const url = escapeHtml(confirmUrl);
  const subject = 'Confirm your sign-up for the Indie Film Collective newsletter';
  const html = [
    '<!doctype html><html><body style="margin:0;padding:24px;background:#f6f4ef;font-family:Georgia,serif;color:#1d1b18">',
    '<div style="max-width:600px;margin:0 auto;background:#ffffff;padding:32px;border-radius:8px">',
    '<h1 style="font-size:22px;line-height:1.3;margin:0 0 16px">One step left</h1>',
    '<p style="font-size:16px;line-height:1.6;margin:0 0 20px">Someone, hopefully you, asked for the Indie Film Collective newsletter at this address. Confirm to start getting it.</p>',
    `<p style="margin:0 0 24px"><a href="${url}" style="display:inline-block;background:#1d1b18;color:#ffffff;font-family:Arial,sans-serif;font-size:15px;text-decoration:none;padding:12px 20px;border-radius:6px">Confirm my sign-up</a></p>`,
    '<p style="font-family:Arial,sans-serif;font-size:12px;line-height:1.5;color:#6b665c">The link works for 3 days. If it wasn’t you, ignore this email: nothing is sent without a confirmation.</p>',
    '</div></body></html>',
  ].join('');
  const text = 'Someone, hopefully you, asked for the Indie Film Collective newsletter at this address. Confirm to start getting it:\n'
    + `${confirmUrl}\n\nThe link works for 3 days. If it wasn’t you, ignore this email: nothing is sent without a confirmation.`;
  return { subject, html, text };
}

export type SendOutcome = { outcome: 'sent'; messageId: string | null } | { outcome: 'retry' | 'failed'; error: string; stop?: boolean };

/**
 * Sends one newsletter email. Brevo answers 201 with a messageId. A wrong key (401) or a full day (429) stops the
 * run and keeps the email queued; a refused address (400) fails just that email.
 */
/**
 * The List-Unsubscribe headers: the one-click https address (an answer to a POST, as Gmail and Yahoo send it) when
 * there is one, then the page address. Without a one-click address, only the page.
 */
export function unsubscribeHeaders(pageUrl: string, oneClickUrl?: string | null): Record<string, string> {
  return oneClickUrl
    ? { 'List-Unsubscribe': `<${oneClickUrl}>, <${pageUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' }
    : { 'List-Unsubscribe': `<${pageUrl}>` };
}

/** unsubscribeUrl null: a confirm email, with no unsubscribe headers. */
export async function sendBrevoEmail(fetchFn: typeof fetch, cfg: BrevoConfig, to: { email: string; name?: string | null }, email: NewsletterEmail, unsubscribeUrl: string | null, oneClickUrl?: string | null): Promise<SendOutcome> {
  let res: Response;
  try {
    res = await fetchFn(BREVO_ENDPOINT, {
      method: 'POST',
      headers: { 'api-key': cfg.apiKey, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        sender: { email: cfg.senderEmail, name: cfg.senderName },
        to: [{ email: to.email, ...(to.name ? { name: to.name.slice(0, 70) } : {}) }],
        subject: email.subject,
        htmlContent: email.html,
        textContent: email.text,
        ...(unsubscribeUrl ? { headers: unsubscribeHeaders(unsubscribeUrl, oneClickUrl) } : {}),
        tags: [unsubscribeUrl ? 'newsletter' : 'newsletter-confirm'],
      }),
    });
  } catch (e) {
    return { outcome: 'retry', error: `Couldn't reach Brevo: ${(e as Error).message}`.slice(0, 300), stop: true };
  }
  let data: { messageId?: string; message?: string; code?: string } = {};
  try { data = await res.json(); } catch { /* an empty answer */ }
  if (res.ok) return { outcome: 'sent', messageId: typeof data.messageId === 'string' ? data.messageId : null };
  const why = `Brevo answered ${res.status}${data.message ? `: ${data.message}` : ''}`.slice(0, 300);
  if (res.status === 401 || res.status === 403) return { outcome: 'retry', error: `${why}. Check the Brevo key in Admin, API keys.`.slice(0, 300), stop: true };
  if (res.status === 429 || res.status >= 500) return { outcome: 'retry', error: why, stop: true };
  // A refusal about the sender or the account (not this one address) would fail every email: keep them all queued.
  if (/sender|not activated|suspended|unauthori[sz]ed|permission denied/i.test(`${data.code ?? ''} ${data.message ?? ''}`)) {
    return { outcome: 'retry', error: `${why}. Check the sender in Admin, API keys and in Brevo, Senders.`.slice(0, 300), stop: true };
  }
  return { outcome: 'failed', error: why };
}

/** After this many refused addresses in a row, a run stops and keeps the rest queued: something bigger is wrong. */
export const MAX_FAILURES_IN_A_ROW = 5;

/** "Check connection" in Admin, API keys: Brevo's account page, a harmless read. */
export async function checkBrevo(fetchFn: typeof fetch, env: (name: string) => string | undefined): Promise<{ ok: boolean; message: string }> {
  const cfg = readBrevoConfig(env);
  if (!cfg) return { ok: false, message: 'The Brevo API key and the sender email are both needed.' };
  try {
    const res = await fetchFn('https://api.brevo.com/v3/account', { headers: { 'api-key': cfg.apiKey, accept: 'application/json' } });
    if (res.status === 401 || res.status === 403) return { ok: false, message: 'Brevo turned the key down. Make a new one in Brevo, SMTP & API, and save it here.' };
    if (!res.ok) return { ok: false, message: `Brevo didn’t answer as expected (${res.status}). Try again.` };
    return { ok: true, message: `Brevo accepted the key. Newsletters come from ${cfg.senderEmail}, which must be a confirmed sender in Brevo.` };
  } catch {
    return { ok: false, message: 'Brevo couldn’t be reached. Try again.' };
  }
}
