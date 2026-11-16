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

// @ts-ignore: the app type-checks this file without allowImportingTsExtensions; Deno needs the extension.
import { emailWords, type EmailWords } from './emailWords.ts';

export type LabEmailTemplate = 'lab_received' | 'lab_approved' | 'lab_declined' | 'lab_info_requested';
/** Membership emails (milestone 6), written by apply_stripe_event(): a trial ends in 3 days, or a payment failed. */
export type MembershipEmailTemplate = 'trial_ending' | 'payment_failed';
/** Admin and support emails (milestone 7): a member's invite, and notes to the support team and the Super Admin. */
export type OperationsEmailTemplate = 'member_invite' | 'bug_report' | 'support_person' | 'health_alert';
/** Community emails (milestone 8): the weekly summary, for members whose Email summary is set to Weekly. */
export type CommunityEmailTemplate = 'weekly_digest';
/** Guide emails (milestone 9b): written by the AI Community Guide, under each member's "Let the guide email me" switch. */
export type GuideEmailTemplate = 'guide_welcome' | 'guide_checkin' | 'guide_note';
export type EmailTemplate = LabEmailTemplate | MembershipEmailTemplate | OperationsEmailTemplate | CommunityEmailTemplate | GuideEmailTemplate;

/** What the database puts in an outbox row's data. */
export interface EmailData {
  /** The recipient's language ("en", "es", "fr", "pt"), put there by the database. Unknown or missing: English. */
  lang?: string | null;
  firstName?: string;
  /** Joseph's message to the applicant (never an internal note). */
  message?: string | null;
  /** lab_received: the application was sent again after a request for more information. */
  again?: boolean;
  /** lab_declined: the person had Lab access, which has now ended. */
  wasApproved?: boolean;
  /** trial_ending: when the trial ends (ISO time) and the tier it's for. */
  trialEnd?: string | null;
  tier?: string | null;
  /** payment_failed: access is kept until then (ISO time). */
  graceUntil?: string | null;
  /** member_invite: who invited them, and the one-time link (made at send time, never stored). */
  inviterName?: string | null;
  inviteUrl?: string | null;
  /** bug_report: who reported it, what happened and where. */
  reporterName?: string | null;
  what?: string | null;
  whereSeen?: string | null;
  /** support_person: the member who wants a person, and the chat's subject. */
  memberName?: string | null;
  subject?: string | null;
  /** health_alert: what needs a look, in plain words. */
  alerts?: string[] | null;
  /** weekly_digest: the week's top posts and the next two weeks' events this member can see. */
  posts?: { id: string; excerpt: string }[] | null;
  events?: { id: string; title: string; startsAt: string; location: string }[] | null;
  /** guide_*: the guide's name (the words themselves are in message), and the one-click unsubscribe link made at send time. */
  guideName?: string | null;
  /** guide_*: false when that guide's "AI" tag is switched off in Admin, Guides (Joey, 2026-11-14). */
  guideAiTag?: boolean | null;
  unsubscribeUrl?: string | null;
}

export interface RenderedEmail {
  subject: string;
  text: string;
  html: string;
  /** Guide emails: the address mail apps show as "Unsubscribe". */
  listUnsubscribe?: string;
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

export const EMAIL_TEMPLATES: readonly LabEmailTemplate[] = ['lab_received', 'lab_info_requested', 'lab_approved', 'lab_declined'];
export const MEMBERSHIP_EMAIL_TEMPLATES: readonly MembershipEmailTemplate[] = ['trial_ending', 'payment_failed'];
export const OPERATIONS_EMAIL_TEMPLATES: readonly OperationsEmailTemplate[] = ['member_invite', 'bug_report', 'support_person', 'health_alert'];
export const COMMUNITY_EMAIL_TEMPLATES: readonly CommunityEmailTemplate[] = ['weekly_digest'];
export const GUIDE_EMAIL_TEMPLATES: readonly GuideEmailTemplate[] = ['guide_welcome', 'guide_checkin', 'guide_note'];

export const TEMPLATE_NAMES: Record<EmailTemplate, string> = {
  lab_received: 'Application received',
  lab_info_requested: 'More information needed',
  lab_approved: 'Approved',
  lab_declined: 'Declined',
  trial_ending: 'Trial ending',
  payment_failed: 'Payment failed',
  member_invite: 'Member invite',
  bug_report: 'Bug report',
  support_person: 'Support: a member wants a person',
  health_alert: 'Site health alert',
  weekly_digest: 'Weekly summary',
  guide_welcome: 'Guide: welcome',
  guide_checkin: 'Guide: check-in',
  guide_note: 'Guide: a note',
};

/** A date in words, in the recipient's language ("Friday, November 20" in US English). */
function longDate(iso: string | null | undefined, locale = 'en-US'): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(locale, { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'America/New_York' });
}

function isGuide(template: EmailTemplate): template is GuideEmailTemplate {
  return (GUIDE_EMAIL_TEMPLATES as readonly string[]).includes(template);
}

function isOperations(template: EmailTemplate): template is OperationsEmailTemplate {
  return (OPERATIONS_EMAIL_TEMPLATES as readonly string[]).includes(template);
}

function isMembership(template: EmailTemplate): template is MembershipEmailTemplate {
  return (MEMBERSHIP_EMAIL_TEMPLATES as readonly string[]).includes(template);
}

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
 * The words of one email, in the recipient's language (emailWords.ts). Paragraphs are separated by blank lines; a
 * paragraph that is Joseph's own message is marked so the HTML version can set it apart.
 */
function paragraphs(template: EmailTemplate, data: EmailData, siteUrl: string, w: EmailWords): { subject: string; body: { text: string; quote?: boolean }[] } {
  const hi = { text: w.hi((data.firstName ?? '').trim() || null) };
  const message = plainMessage(data.message);
  const apply = `${trimSlash(siteUrl)}/lab/apply`;
  const lab = `${trimSlash(siteUrl)}/lab`;
  const quote = message ? [{ text: message, quote: true }] : [];
  const billing = `${trimSlash(siteUrl)}/settings#membership`;
  const tierName = w.tierNames[String(data.tier ?? '')] ?? w.membershipWord;
  const who = (s: string | null | undefined) => (s ?? '').trim() || null;
  if (isGuide(template)) {
    const words = plainMessage(data.message);
    return {
      subject: template === 'guide_welcome' ? w.guide.subjectWelcome
        : template === 'guide_checkin' ? w.guide.subjectCheckin : w.guide.subjectNote,
      body: [...(words ? [{ text: words }] : [hi]), { text: w.guide.community(trimSlash(siteUrl)) }],
    };
  }
  switch (template) {
    case 'member_invite':
      return {
        subject: data.again ? w.invite.subjectAgain : w.invite.subject,
        body: [
          hi,
          { text: w.invite.added(who(data.inviterName) ?? w.invite.defaultInviter) },
          { text: w.invite.choose(data.inviteUrl ?? `${trimSlash(siteUrl)}/accept-invite`) },
          { text: w.invite.once },
        ],
      };
    case 'bug_report':
      return {
        subject: w.bug.subject(who(data.reporterName)),
        body: [
          hi,
          { text: w.bug.reported(who(data.reporterName), data.whereSeen || null) },
          { text: String(data.what ?? '').slice(0, 300), quote: true },
          { text: w.bug.see(`${trimSlash(siteUrl)}/admin?tab=support`) },
        ],
      };
    case 'weekly_digest': {
      const site = trimSlash(siteUrl);
      const posts = (data.posts ?? []).slice(0, 5);
      const events = (data.events ?? []).slice(0, 5);
      return {
        subject: w.digest.subject,
        body: [
          hi,
          { text: w.digest.intro },
          ...(posts.length ? [{ text: w.digest.topPosts }, ...posts.map((p) => ({ text: `- ${plainMessage(p.excerpt)} ${site}/posts/${p.id}` }))] : []),
          ...(events.length ? [{ text: w.digest.comingUp }, ...events.map((e) => ({ text: `- ${e.title}, ${longDate(e.startsAt, w.locale) ?? ''}, ${e.location}` })), { text: w.digest.rsvp(`${site}/events`) }] : []),
          { text: w.digest.discover(`${site}/discover`) },
        ],
      };
    }
    case 'support_person':
      return {
        subject: w.support.subject(who(data.memberName)),
        body: [
          hi,
          { text: w.support.waiting(who(data.memberName), data.subject || null) },
          { text: w.support.reply(`${trimSlash(siteUrl)}/admin?tab=support`) },
        ],
      };
    case 'health_alert':
      return {
        subject: w.health.subject,
        body: [
          hi,
          { text: w.health.found },
          ...((data.alerts ?? []).map((a) => ({ text: `- ${a}` }))),
          { text: w.health.see(`${trimSlash(siteUrl)}/admin?tab=health`) },
        ],
      };
    case 'trial_ending':
      return {
        subject: w.trial.subject,
        body: [hi, { text: w.trial.ends(tierName, longDate(data.trialEnd, w.locale)) }, { text: w.trial.change(billing) }, { text: w.trial.thanks }],
      };
    case 'payment_failed':
      return {
        subject: w.payment.subject,
        body: [hi, { text: w.payment.didnt }, { text: w.payment.keep(longDate(data.graceUntil, w.locale), billing) }, { text: w.payment.after }],
      };
    case 'lab_received':
      return data.again
        ? { subject: w.lab.receivedAgainSubject, body: [hi, { text: w.lab.receivedAgainThanks }, { text: w.lab.seeWhere(apply) }] }
        : {
            subject: w.lab.receivedSubject,
            body: [hi, { text: w.lab.receivedThanks }, { text: w.lab.receivedNotYet }, { text: w.lab.seeWhere(apply) }, { text: w.lab.receivedMeantime }],
          };
    case 'lab_info_requested':
      return {
        subject: w.lab.infoSubject,
        body: [hi, { text: w.lab.infoThanks }, ...quote, { text: w.lab.infoAdd(apply) }, { text: w.lab.infoOnce }],
      };
    case 'lab_approved':
      return {
        subject: w.lab.approvedSubject,
        body: [hi, { text: w.lab.approvedNews }, ...quote, { text: w.lab.approvedIn(lab) }, { text: w.lab.approvedFind }],
      };
    case 'lab_declined':
      return data.wasApproved
        ? { subject: w.lab.endedSubject, body: [hi, { text: w.lab.endedNote }, ...quote, { text: w.lab.stillMember }] }
        : { subject: w.lab.declinedSubject, body: [hi, { text: w.lab.declinedThanks }, ...quote, { text: w.lab.stillMemberHope }] };
  }
}

/** One email, as plain text and simple HTML, in the recipient's language (data.lang; English when unknown). */
export function renderEmail(template: EmailTemplate, data: EmailData, opts: { siteUrl: string }): RenderedEmail {
  const w = emailWords(data.lang);
  const { subject, body } = paragraphs(template, data, opts.siteUrl, w);
  const guideName = (data.guideName ?? '').trim() || w.guide.defaultName;
  const tag = data.guideAiTag !== false;
  const signOff = isGuide(template) ? `${guideName}${tag ? w.guide.aiTag : ''}\n${w.guide.signOffLine}` : template === 'weekly_digest' ? w.teamSignOff : template === 'member_invite' ? w.membershipSignOff : isOperations(template) ? w.teamSignOff : isMembership(template) ? w.membershipSignOff : w.signOff;
  const unsubscribe = isGuide(template) ? (data.unsubscribeUrl ?? `${trimSlash(opts.siteUrl)}/settings#community-guide`) : null;
  const footer = isGuide(template) ? `${tag ? w.guideFooter : w.guideFooterNoTag} ${w.unsubscribeInOneClick(unsubscribe!)}` : template === 'weekly_digest' ? w.digestFooter : template === 'member_invite' ? w.inviteFooter : isOperations(template) ? w.teamFooter : isMembership(template) ? w.membershipFooter : w.footer;
  const text = [...body.map((p) => p.text), signOff, `--\n${footer}`].join('\n\n');
  const linkify = (s: string) => escapeHtml(s).replace(/https?:\/\/[^\s<]+/g, (url) => `<a href="${url}">${url}</a>`);
  const html = [
    '<div style="font-family:Georgia,serif;font-size:16px;line-height:1.5;color:#1a1a1a;max-width:560px">',
    ...body.map((p) => p.quote
      ? `<blockquote style="margin:0 0 16px;padding-left:12px;border-left:3px solid #c8963e">${linkify(p.text).replace(/\n/g, '<br>')}</blockquote>`
      : `<p style="margin:0 0 16px">${linkify(p.text)}</p>`),
    `<p style="margin:0 0 16px">${escapeHtml(signOff).replace(/\n/g, '<br>')}</p>`,
    `<p style="margin:24px 0 0;font-size:12px;color:#666">${linkify(footer)}</p>`,
    '</div>',
  ].join('\n');
  return { subject, text, html, ...(unsubscribe ? { listUnsubscribe: unsubscribe } : {}) };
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
        ...(email.listUnsubscribe ? { headers: { 'List-Unsubscribe': `<${email.listUnsubscribe}>` } } : {}),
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
  opts: {
    adapter: EmailAdapter;
    siteUrl: string;
    addressFor: (profileId: string) => Promise<string | null> | string | null;
    /** Fills in what's made at send time (a member invite's one-time link). Null cancels the row. */
    prepare?: (row: OutboxRow) => Promise<EmailData | null> | EmailData | null;
  },
): Promise<Delivery[]> {
  const results: Delivery[] = [];
  for (const row of rows) {
    if (row.status !== 'queued') continue;
    if (!([...EMAIL_TEMPLATES, ...MEMBERSHIP_EMAIL_TEMPLATES, ...OPERATIONS_EMAIL_TEMPLATES, ...COMMUNITY_EMAIL_TEMPLATES, ...GUIDE_EMAIL_TEMPLATES] as readonly EmailTemplate[]).includes(row.template)) { results.push({ id: row.id, outcome: 'failed', error: 'Unknown email template.' }); continue; }
    const to = await opts.addressFor(row.profileId);
    if (!to) { results.push({ id: row.id, outcome: 'cancelled', error: 'No address for this member.' }); continue; }
    // Nothing is made (no invite link) while the adapter can't really send.
    const data = opts.prepare && opts.adapter.connected ? await opts.prepare(row) : row.data;
    if (!data) { results.push({ id: row.id, outcome: 'cancelled', error: 'Nothing to send any more (the invite was used or cancelled).' }); continue; }
    const answer = await opts.adapter.send({ to, template: row.template, ...renderEmail(row.template, data, { siteUrl: opts.siteUrl }) });
    if (answer.ok) results.push({ id: row.id, outcome: 'sent', providerId: answer.providerId });
    else if (answer.notConnected) results.push({ id: row.id, outcome: 'waiting', error: answer.error });
    else results.push({ id: row.id, outcome: 'failed', error: answer.error.slice(0, 500) });
  }
  return results;
}
