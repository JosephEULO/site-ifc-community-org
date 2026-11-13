/**
 * Indie Film Lab emails (plan item 5 and 2d): application received, more information needed, approved and
 * declined. Always on: Lab application updates can't be switched off in Settings.
 *
 * The database writes one row to public.email_outbox in the same transaction as each step. Something then
 * sends the rows through an EmailAdapter:
 *   - createPreviewEmailAdapter(): the local outbox mock, used by the claude.ai preview and the tests. It
 *     keeps what it was given and sends nothing.
 *   - createResendAdapter(): NOT CONNECTED YET: Resend. Resend isn't set up, so this adapter never calls the
 *     network: send() answers "Not connected yet: Resend" and the rows stay queued. Its key comes from the
 *     server's environment (RESEND_API_KEY, with EMAIL_FROM), never from the code or the browser.
 *
 * Plain TypeScript with no imports, shared by the app (src/core/email) and the send-emails Edge Function, and
 * checked by the app's test runner (email.test.ts). Wording: draft for Joey's approval.
 */

export type EmailTemplate = 'lab_received' | 'lab_approved' | 'lab_declined' | 'lab_info_requested';

/** What the database puts in an outbox row's data. */
export interface EmailData {
  firstName?: string;
  /** Joseph's message to the applicant (never an internal note). */
  message?: string | null;
  /** lab_received: the application was sent again after a request for more information. */
  again?: boolean;
  /** lab_declined: the person had Lab access, which has now ended. */
  wasApproved?: boolean;
}

export interface RenderedEmail {
  subject: string;
  text: string;
  html: string;
}

export interface OutgoingEmail extends RenderedEmail {
  to: string;
  template: EmailTemplate;
}

export type SendResult =
  | { ok: true; providerId: string }
  | { ok: false; notConnected?: boolean; error: string };

export interface EmailAdapter {
  readonly name: 'preview' | 'resend';
  /** False while nothing can actually be sent. */
  readonly connected: boolean;
  /** Shown wherever the emails are listed. */
  readonly label: string;
  send(email: OutgoingEmail): Promise<SendResult>;
}

export const EMAIL_TEMPLATES: readonly EmailTemplate[] = ['lab_received', 'lab_info_requested', 'lab_approved', 'lab_declined'];

export const TEMPLATE_NAMES: Record<EmailTemplate, string> = {
  lab_received: 'Application received',
  lab_info_requested: 'More information needed',
  lab_approved: 'Approved',
  lab_declined: 'Declined',
};

const SIGN_OFF = 'Joseph Eulo\nIndie Film Lab';
const FOOTER = 'You’re getting this because you applied to Indie Film Lab. Emails about your application are always sent; they can’t be switched off.';

/** A message written in the app's editor, as plain text: emphasis marks removed, links written out. */
export function plainMessage(message: string | null | undefined): string {
  return String(message ?? '')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+|mailto:[^)\s]+)\)/g, (_m, text: string, url: string) => (text === url ? url : `${text} (${url})`))
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(^|[^\w*])[*_]([^*_\n]+)[*_](?=[^\w*]|$)/g, '$1$2')
    .replace(/^>\s?/gm, '')
    .replace(/[​-‏‪-‮⁦-⁩]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function trimSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

/**
 * The words of one email. Paragraphs are separated by blank lines; a paragraph that is Joseph's own message
 * is marked so the HTML version can set it apart.
 */
function paragraphs(template: EmailTemplate, data: EmailData, siteUrl: string): { subject: string; body: { text: string; quote?: boolean }[] } {
  const name = (data.firstName ?? '').trim() || 'there';
  const message = plainMessage(data.message);
  const apply = `${trimSlash(siteUrl)}/lab/apply`;
  const lab = `${trimSlash(siteUrl)}/lab`;
  const quote = message ? [{ text: message, quote: true }] : [];
  switch (template) {
    case 'lab_received':
      return data.again
        ? {
            subject: 'Your updated Indie Film Lab application is in',
            body: [
              { text: `Hi ${name},` },
              { text: 'Thanks for sending the extra details. Your application is back with me, and I’ll email you again once I’ve decided.' },
              { text: `You can see where it stands at any time: ${apply}` },
            ],
          }
        : {
            subject: 'We got your Indie Film Lab application',
            body: [
              { text: `Hi ${name},` },
              { text: 'Thanks for applying to Indie Film Lab. Your application is in, and I read every one myself.' },
              { text: 'Sending it doesn’t open the Lab yet. I’ll email you again once I’ve made a decision, or if I need to know a little more.' },
              { text: `You can see where it stands at any time: ${apply}` },
              { text: 'In the meantime, the rest of the Collective is open to you.' },
            ],
          };
    case 'lab_info_requested':
      return {
        subject: 'A question about your Indie Film Lab application',
        body: [
          { text: `Hi ${name},` },
          { text: 'Thanks for applying to Indie Film Lab. Before I decide, I’d like to know a little more:' },
          ...quote,
          { text: `You can add it to your application here: ${apply}` },
          { text: 'Once you send it again, it comes straight back to me.' },
        ],
      };
    case 'lab_approved':
      return {
        subject: 'You’re in: welcome to Indie Film Lab',
        body: [
          { text: `Hi ${name},` },
          { text: 'Good news: I’ve approved your application, and Indie Film Lab is open to you now.' },
          ...quote,
          { text: `Come on in: ${lab}` },
          { text: 'You’ll find the Lab’s discussions, workshops, monthly challenges and Rough Cuts screenings there. Say hello when you arrive.' },
        ],
      };
    case 'lab_declined':
      return data.wasApproved
        ? {
            subject: 'Your Indie Film Lab access has changed',
            body: [
              { text: `Hi ${name},` },
              { text: 'I’m writing to let you know that your access to Indie Film Lab has ended.' },
              ...quote,
              { text: 'You’re still a full member of the Indie Film Collective, with all of its Spaces and events.' },
            ],
          }
        : {
            subject: 'About your Indie Film Lab application',
            body: [
              { text: `Hi ${name},` },
              { text: 'Thank you for applying to Indie Film Lab and for telling me about your work. I’m not able to offer you a place this time.' },
              ...quote,
              { text: 'You’re still a full member of the Indie Film Collective, with all of its Spaces and events, and I hope to see you there.' },
            ],
          };
  }
}

/** One email, as plain text and simple HTML. */
export function renderEmail(template: EmailTemplate, data: EmailData, opts: { siteUrl: string }): RenderedEmail {
  const { subject, body } = paragraphs(template, data, opts.siteUrl);
  const text = [...body.map((p) => p.text), SIGN_OFF, `--\n${FOOTER}`].join('\n\n');
  const linkify = (s: string) => escapeHtml(s).replace(/https?:\/\/[^\s<]+/g, (url) => `<a href="${url}">${url}</a>`);
  const html = [
    '<div style="font-family:Georgia,serif;font-size:16px;line-height:1.5;color:#1a1a1a;max-width:560px">',
    ...body.map((p) => p.quote
      ? `<blockquote style="margin:0 0 16px;padding-left:12px;border-left:3px solid #c8963e">${linkify(p.text).replace(/\n/g, '<br>')}</blockquote>`
      : `<p style="margin:0 0 16px">${linkify(p.text)}</p>`),
    `<p style="margin:0 0 16px">${escapeHtml(SIGN_OFF).replace(/\n/g, '<br>')}</p>`,
    `<p style="margin:24px 0 0;font-size:12px;color:#666">${escapeHtml(FOOTER)}</p>`,
    '</div>',
  ].join('\n');
  return { subject, text, html };
}

// The local outbox mock -----------------------------------------------------------------------------------------

export const PREVIEW_EMAIL_LABEL = 'Preview only: these emails are shown here and never sent.';

/** Keeps every email it's given, in order, and sends nothing. */
export function createPreviewEmailAdapter(): EmailAdapter & { readonly delivered: OutgoingEmail[] } {
  const delivered: OutgoingEmail[] = [];
  let n = 0;
  return {
    name: 'preview',
    connected: false,
    label: PREVIEW_EMAIL_LABEL,
    delivered,
    async send(email) {
      delivered.push(email);
      n += 1;
      return { ok: true, providerId: `preview-${n}` };
    },
  };
}

// Resend (not connected yet) --------------------------------------------------------------------------------------

export const RESEND_NOT_CONNECTED = 'Not connected yet: Resend';

export interface ResendConfig {
  apiKey: string;
  /** For example "Indie Film Lab <lab@theindiefilmcollective.org>", on a domain verified in Resend. */
  from: string;
  replyTo?: string;
}

/** Resend's settings from the server's environment, or null while either is missing. */
export function readResendConfig(env: (name: string) => string | undefined): ResendConfig | null {
  const apiKey = env('RESEND_API_KEY')?.trim();
  const from = env('EMAIL_FROM')?.trim();
  if (!apiKey || !from) return null;
  const replyTo = env('EMAIL_REPLY_TO')?.trim();
  return { apiKey, from, ...(replyTo ? { replyTo } : {}) };
}

/** The request Resend's API takes for one email (https://resend.com/docs/api-reference/emails/send-email). */
export function resendRequest(config: ResendConfig, email: OutgoingEmail): { url: string; init: RequestInit } {
  return {
    url: 'https://api.resend.com/emails',
    init: {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: config.from, to: [email.to], subject: email.subject, text: email.text, html: email.html,
        ...(config.replyTo ? { reply_to: config.replyTo } : {}),
        tags: [{ name: 'template', value: email.template }],
      }),
    },
  };
}

/**
 * NOT CONNECTED YET: Resend. Until Joey sets Resend up (an account, a verified sending domain, and
 * RESEND_API_KEY and EMAIL_FROM in the function's environment) and someone deliberately connects this
 * adapter, it never calls the network: every send answers "Not connected yet: Resend" and the email stays
 * queued in the outbox.
 */
export function createResendAdapter(config: ResendConfig | null): EmailAdapter & { readonly configured: boolean } {
  return {
    name: 'resend',
    connected: false,
    configured: Boolean(config),
    label: RESEND_NOT_CONNECTED,
    async send() {
      return { ok: false, notConnected: true, error: RESEND_NOT_CONNECTED };
    },
  };
}

// Sending the outbox ------------------------------------------------------------------------------------------------

export interface OutboxRow {
  id: string | number;
  template: EmailTemplate;
  profileId: string;
  data: EmailData;
  status: 'queued' | 'sent' | 'failed' | 'cancelled';
}

export type Delivery =
  | { id: OutboxRow['id']; outcome: 'sent'; providerId: string }
  | { id: OutboxRow['id']; outcome: 'waiting'; error: string }
  | { id: OutboxRow['id']; outcome: 'failed'; error: string }
  | { id: OutboxRow['id']; outcome: 'cancelled'; error: string };

/**
 * Sends each queued row through the adapter. A row whose recipient has no address (a deleted account) is
 * cancelled; a row the adapter can't send yet (not connected) stays waiting; a send that fails is reported.
 */
export async function deliverOutbox(
  rows: OutboxRow[],
  opts: { adapter: EmailAdapter; siteUrl: string; addressFor: (profileId: string) => Promise<string | null> | string | null },
): Promise<Delivery[]> {
  const results: Delivery[] = [];
  for (const row of rows) {
    if (row.status !== 'queued') continue;
    if (!EMAIL_TEMPLATES.includes(row.template)) { results.push({ id: row.id, outcome: 'failed', error: 'Unknown email template.' }); continue; }
    const to = await opts.addressFor(row.profileId);
    if (!to) { results.push({ id: row.id, outcome: 'cancelled', error: 'No address for this member.' }); continue; }
    const answer = await opts.adapter.send({ to, template: row.template, ...renderEmail(row.template, row.data, { siteUrl: opts.siteUrl }) });
    if (answer.ok) results.push({ id: row.id, outcome: 'sent', providerId: answer.providerId });
    else if (answer.notConnected) results.push({ id: row.id, outcome: 'waiting', error: answer.error });
    else results.push({ id: row.id, outcome: 'failed', error: answer.error.slice(0, 500) });
  }
  return results;
}
