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

const TIER_NAMES: Record<string, string> = { storyteller: 'Aspiring Storyteller', talent: 'Talent', filmmaker: 'Filmmaker', studio: 'Studio' };

/** A date in words, in US English ("Friday, November 20"). */
function longDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'America/New_York' });
}

const SIGN_OFF = 'Joseph Eulo\nIndie Film Lab';
const FOOTER = 'You’re getting this because you applied to Indie Film Lab. Emails about your application are always sent; they can’t be switched off.';
const MEMBERSHIP_SIGN_OFF = 'Joseph Eulo\nThe Indie Film Collective';
const MEMBERSHIP_FOOTER = 'You’re getting this because you have a paid membership with the Indie Film Collective. Billing emails are always sent.';

const INVITE_FOOTER = 'You’re getting this because the Indie Film Collective’s founder added you as a member. If you weren’t expecting it, you can ignore this email.';
const TEAM_SIGN_OFF = 'The Indie Film Collective';
const TEAM_FOOTER = 'You’re getting this because you’re on the Indie Film Collective’s support team.';
const DIGEST_FOOTER = 'You’re getting this because your Email summary is set to Weekly. Change it in Settings, Notifications.';
const GUIDE_FOOTER = 'This email was written by the Collective’s AI community guide, not a person. You’re getting it because “Let the guide email me” is on in Settings, Community guide.';
/** The same, for a guide whose "AI" tag is switched off. */
const GUIDE_FOOTER_NO_TAG = 'This email is from the Collective’s community guide. You’re getting it because “Let the guide email me” is on in Settings, Community guide.';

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
 * The words of one email. Paragraphs are separated by blank lines; a paragraph that is Joseph's own message
 * is marked so the HTML version can set it apart.
 */
function paragraphs(template: EmailTemplate, data: EmailData, siteUrl: string): { subject: string; body: { text: string; quote?: boolean }[] } {
  const name = (data.firstName ?? '').trim() || 'there';
  const message = plainMessage(data.message);
  const apply = `${trimSlash(siteUrl)}/lab/apply`;
  const lab = `${trimSlash(siteUrl)}/lab`;
  const quote = message ? [{ text: message, quote: true }] : [];
  const billing = `${trimSlash(siteUrl)}/settings#membership`;
  const tierName = TIER_NAMES[String(data.tier ?? '')] ?? 'membership';
  if (isGuide(template)) {
    const words = plainMessage(data.message);
    return {
      subject: template === 'guide_welcome' ? 'Welcome to the Indie Film Collective'
        : template === 'guide_checkin' ? 'We’ve missed you at the Indie Film Collective' : 'A note from the Indie Film Collective',
      body: [...(words ? [{ text: words }] : [{ text: `Hi ${name},` }]), { text: `The community: ${trimSlash(siteUrl)}` }],
    };
  }
  switch (template) {
    case 'member_invite':
      return {
        subject: data.again ? 'Your invite to the Indie Film Collective (sent again)' : 'You’re invited to the Indie Film Collective',
        body: [
          { text: `Hi ${name},` },
          { text: `${(data.inviterName ?? '').trim() || 'Joseph Eulo'} has added you to the Indie Film Collective, a community for independent filmmakers. Your profile is ready for you.` },
          { text: `Choose your password here: ${data.inviteUrl ?? `${trimSlash(siteUrl)}/accept-invite`}` },
          { text: 'This link works once and for 7 days. Nobody else sees or sets your password.' },
        ],
      };
    case 'bug_report':
      return {
        subject: `Bug report from ${(data.reporterName ?? '').trim() || 'a member'}`,
        body: [
          { text: `Hi ${name},` },
          { text: `${(data.reporterName ?? '').trim() || 'A member'} reported a problem${data.whereSeen ? ` (where: ${data.whereSeen})` : ''}:` },
          { text: String(data.what ?? '').slice(0, 300), quote: true },
          { text: `See it in Admin, Support: ${trimSlash(siteUrl)}/admin?tab=support` },
        ],
      };
    case 'weekly_digest': {
      const site = trimSlash(siteUrl);
      const posts = (data.posts ?? []).slice(0, 5);
      const events = (data.events ?? []).slice(0, 5);
      return {
        subject: 'This week in the Indie Film Collective',
        body: [
          { text: `Hi ${name},` },
          { text: 'Here’s what you might have missed this week.' },
          ...(posts.length ? [{ text: 'Top posts' }, ...posts.map((p) => ({ text: `- ${plainMessage(p.excerpt)} ${site}/posts/${p.id}` }))] : []),
          ...(events.length ? [{ text: 'Coming up' }, ...events.map((e) => ({ text: `- ${e.title}, ${longDate(e.startsAt) ?? ''}, ${e.location}` })), { text: `RSVP on the Events page: ${site}/events` }] : []),
          { text: `See everything new on Discover: ${site}/discover` },
        ],
      };
    }
    case 'support_person':
      return {
        subject: `${(data.memberName ?? '').trim() || 'A member'} would like a person in Support`,
        body: [
          { text: `Hi ${name},` },
          { text: `${(data.memberName ?? '').trim() || 'A member'} is waiting for a person to reply in their Support chat${data.subject ? ` about “${data.subject}”` : ''}.` },
          { text: `Reply in Admin, Support: ${trimSlash(siteUrl)}/admin?tab=support` },
        ],
      };
    case 'health_alert':
      return {
        subject: 'The community site needs a look',
        body: [
          { text: `Hi ${name},` },
          { text: 'The daily check found:' },
          ...((data.alerts ?? []).map((a) => ({ text: `- ${a}` }))),
          { text: `See Admin, Health: ${trimSlash(siteUrl)}/admin?tab=health` },
        ],
      };
    case 'trial_ending': {
      const when = longDate(data.trialEnd);
      return {
        subject: 'Your free trial ends in 3 days',
        body: [
          { text: `Hi ${name},` },
          { text: `Your free ${tierName} trial ends${when ? ` on ${when}` : ' in 3 days'}. After that, the card you added is charged the ${tierName} price each month, and nothing changes for you.` },
          { text: `To change tier or cancel before then, open Manage billing: ${billing}` },
          { text: 'Thanks for trying it. I hope it’s been useful.' },
        ],
      };
    }
    case 'payment_failed': {
      const until = longDate(data.graceUntil);
      return {
        subject: 'Your membership payment didn’t go through',
        body: [
          { text: `Hi ${name},` },
          { text: 'Your latest membership payment didn’t go through. Stripe will try the card again on its own.' },
          { text: `You keep everything${until ? ` until ${until}` : ' for now'}. To update your card, open Manage billing: ${billing}` },
          { text: 'If it isn’t sorted by then, your account moves to the free Community Member tier. Nothing is deleted, and you can upgrade again any time.' },
        ],
      };
    }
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
  const guideName = (data.guideName ?? '').trim() || 'Community guide';
  const tag = data.guideAiTag !== false;
  const signOff = isGuide(template) ? `${guideName}${tag ? ' (AI)' : ''}\nThe Indie Film Collective’s community guide` : template === 'weekly_digest' ? TEAM_SIGN_OFF : template === 'member_invite' ? MEMBERSHIP_SIGN_OFF : isOperations(template) ? TEAM_SIGN_OFF : isMembership(template) ? MEMBERSHIP_SIGN_OFF : SIGN_OFF;
  const unsubscribe = isGuide(template) ? (data.unsubscribeUrl ?? `${trimSlash(opts.siteUrl)}/settings#community-guide`) : null;
  const footer = isGuide(template) ? `${tag ? GUIDE_FOOTER : GUIDE_FOOTER_NO_TAG} Unsubscribe in one click: ${unsubscribe}` : template === 'weekly_digest' ? DIGEST_FOOTER : template === 'member_invite' ? INVITE_FOOTER : isOperations(template) ? TEAM_FOOTER : isMembership(template) ? MEMBERSHIP_FOOTER : FOOTER;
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
