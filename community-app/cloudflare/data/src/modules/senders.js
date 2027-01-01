// The senders and the scheduled jobs: piece 11 of moving the app to Cloudflare. On Supabase these were Edge Functions
// that a scheduler (cloudflare/scheduler) or the app called; here they are plain functions the data service's own Cron
// Triggers run (runScheduled), each with a Super Admin route to run it by hand:
//   * send-emails: the email outbox (email_outbox rows that lab.js, admin.js, operations.js, support.js and guides.js
//     queue), rendered with the templates and words of _shared/email.ts and _shared/emailWords.ts, copied below as they
//     are, and sent through Brevo. Supabase meant to send these through Resend (never connected); on Cloudflare they go
//     through Brevo, the sender the newsletter and the sign-in codes already use.
//   * send-newsletter: newsletter_deliveries, with public.newsletter_claim_batch, newsletter_mark and
//     newsletter_issue_cards (20261117500000_newsletter_module.sql, 20261117530000_newsletter_public_signup.sql and
//     20261117540000_newsletter_cards.sql) and the email of _shared/brevo.ts and newsletterWords.ts.
//   * send-push: push_outbox to OneSignal, with public.push_claim_batch, push_mark and prune_push_outbox
//     (20261117510000_push_notifications.sql) and _shared/onesignal.ts. Queueing a push for each new notification (the
//     queue_push trigger) is src/push.js.
//   * daily-upkeep: run_retention (operations.js runUpkeep), refresh_tiers, queue_health_alert and, on Mondays in New
//     York, queue_weekly_digest.
//   * community-guide: guides.js runGuideJobs, every 10 minutes (Supabase planned every 15).
//   * front-site-signups: frontSiteSync.js, every 10 minutes: copies new front-site sign-up cards (FRONT_DB) into onboarding_signups.
//   * green-rooms: greenRooms.js, every 10 minutes: the Green Rooms backfill, only while the green_rooms switch is on.
//   * listing-archive: listings.js runListingArchive, daily with daily-upkeep: archives casting calls and jobs closed 90
//     days ago or more, only while the listing_archive switch is on (not gated by DAILY_UPKEEP; it removes nothing).
//   * onboarding-invite and onboarding-signup: the Super Admin's INVITE button (with public.onboarding_invite_link and
//     mark_onboarding_invited) and the front site's sign-up card behind Turnstile (onboarding_signup_checked, which
//     hands the card to onboarding.js).
//   * The newsletter's one-click unsubscribe (RFC 8058), which the scheduler Worker answered at /newsletter/unsubscribe.
//
// Keys, as everywhere on Cloudflare (services.js): a key is set when the data service's environment has it. Brevo:
// BREVO_API_KEY, BREVO_SENDER_EMAIL, BREVO_SENDER_NAME. OneSignal: ONESIGNAL_APP_ID, ONESIGNAL_API_KEY. Turnstile:
// TURNSTILE_SECRET_KEY. Plain settings: APP_ORIGIN (the community's address, first of a comma-separated list, for links
// in emails and pushes), FRONT_SITE_ORIGIN (the front site, for the sign-up card's Turnstile host names), PUBLIC_URL (this
// data service's own address, for the newsletter's one-click unsubscribe; otherwise the origin of AUTH_CALLBACK_URL) and
// DAILY_UPKEEP ('on' or 'cloudflare' runs the daily job from the cron; anything else leaves it off, as the scheduler's
// switch did, because its first run permanently removes old trash and records).
//
// What changed on Cloudflare:
// - No passwords. A member_invite row whose data says signInWith 'email_code' (admin.js adds members that way) links to
//   the site's sign-in page instead of a one-time link; a member_invite row without it (operations.js "send again") still
//   gets a one-time link (/accept-invite?code=..., made now with operations.js issueMemberInviteToken), which signs them
//   in. The invite email's two lines about choosing a password say instead how they sign in (CLOUDFLARE_INVITE below);
//   the onboarding invite's small print says the same.
// - Brevo's free 300 emails a day are shared by the newsletter, the confirm emails, the onboarding invites and now the
//   site's own emails, so every "room left today" here also counts the outbox emails sent today (New York day).
// - D1 has no locks: a claim marks a row only while it is still waiting (status checked in the same statement), so two
//   runs at once can't take the same row. The outbox has no "sending" status (the Lab admin lists its rows), so an email
//   is marked only after Brevo answers; runs are a minute apart and a run takes seconds.
// - The member's language for an outbox email (private.email_in_member_language, a trigger on Supabase) is added when the
//   email is sent, for rows queued without one.
import { anyone, superAdmin } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';
import { auditStatement } from '../audit.js';
import { moduleOn } from '../modules.js';
import { runEmailRetention, emailTrackingOn } from './emailTracking.js';
import { fillWording, liveWording, LINK_DAYS, linksInHtml, linksInText, linkWordsOnly, missingLinks, wordingLinks, LINK_NOT_SET } from './emailWording.js';
import { emailInsightsOn, recordSentCopy, runSentCopyRetention } from './emailInsights.js';
import { runEmailDigest } from './emailDigest.js';
import { demoOn } from '../profiles.js';
import { ONESIGNAL_ENDPOINT, oneSignalConfig, pushUrl, DEFAULT_SITE } from '../oneSignal.js';
import { settleCallPushes } from '../callPush.js';
import { btrim, chars } from '../rules/profile.js';
import { serviceModuleReady } from './services.js';
import { runUpkeep, issueMemberInviteToken } from './operations.js';
import { runGuideJobs, issueGuideUnsubscribe } from './guides.js';
import { intakeCard } from './onboarding.js';
import { onboardingAudit, publicCard, missingColumn } from './onboardingShared.js';
import { outreachRoutes } from './outreach.js';
import { syncFrontSiteSignups } from './frontSiteSync.js';
import { approvedStatement, inviteIsApproval, putFinishedForward } from './signupApproval.js';
import { recordPendingInviteRequests } from './inviteRequestCredit.js';
import { runGreenRoomsBackfill } from './greenRooms.js';
import { runParticipationSync } from './builder.js';
import { runHibernation } from './hibernation.js';
import { runMemberActions, issueAppealLink } from './memberActions.js';
import { runMediaBackup, checkMediaBackup } from './mediaBackup.js';
import { runSignupPhotoCleanup } from './frontDoorV2.js';
import { runListingArchive } from './listings.js';
import { runChapterRoles } from './chapterRoles.js';
import { runChapterMeetups } from './chapterMeetups.js';
import { NOTICE_TEMPLATE, ROOM_KEPT, dropNoticeEmail, noticeEmailRoutes, prepareNoticeEmail, renderNoticeEmail, runNoticeEmails } from './noticeEmails.js';
import { moduleAccessFor } from './projects.js';
import { editedLevelName } from '../levelEdits.js';
import { brandedEmail, emailTemplateV2On, emailSignature, layoutWords, emailButton, DEFAULT_SIGNATURE } from '../emailLayout.js';
import { signatureAreaBlock, signatureAreaOptions } from '../emailSignatureArea.js';
import { MODULE_EMAIL_TEMPLATE, prepareModuleEmail, renderModuleEmail } from '../moduleEmail.js';
import { sendTransactionalEmail, fallbackReady, senderOrder, primaryOf, providerReady, brevoKey, senderOf, updatesSenderOf, ACCOUNT_SENDER_NAME, storedMessageId, RESEND_ID_PREFIX, CLOUDFLARE_ID_PREFIX } from '../email.js';

const fail = (message, status = 400) => json({ error: 'refused', errors: String(message).split('\n').filter(Boolean) }, status);
const parse = (s) => { if (s == null) return null; if (typeof s !== 'string') return s; try { return JSON.parse(s); } catch { return null; } };
/** Postgres left(): characters, not UTF-16 units. */
const left = (s, n) => [...String(s ?? '')].slice(0, n).join('');
const ago = (ms) => new Date(Date.now() - ms).toISOString();
const later = (ms) => new Date(Date.now() + ms).toISOString();
const DAY = 86400e3;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isSuperAdmin = (actor) => actor.signedIn && actor.role === 'super_admin';

/** The community's address for links: APP_ORIGIN's first entry, as the Edge Functions read it. */
export const siteUrl = (env) => String(env.APP_ORIGIN || DEFAULT_SITE).split(',')[0].trim().replace(/\/+$/, '');
/** This data service's own public address (for the newsletter's one-click unsubscribe), or null when it isn't known. */
function publicUrl(env) {
  for (const v of [env.PUBLIC_URL, env.AUTH_CALLBACK_URL]) {
    try { if (typeof v === 'string' && v) return new URL(v).origin; } catch { /* not an address */ }
  }
  return null;
}

/** private.service_module_on: its switch is on (a missing row is off) and its keys are set. */
async function serviceModuleOn(env, module) {
  const row = await env.DB.prepare('select enabled from community_modules where id = ?1').bind(module).first();
  return (row?.enabled ?? 0) === 1 && serviceModuleReady(env, module);
}

/** private.newsletter_today: the date in New York. */
const nyToday = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
/** When today began in New York, as an ISO time (for "sent today"). */
function nyDayStart(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(d).map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  const offset = Math.round((asUtc - d.getTime()) / 60e3) * 60e3;
  return new Date(Date.UTC(+p.year, +p.month - 1, +p.day) - offset).toISOString();
}
const nyMonday = (d = new Date()) => d.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'America/New_York' }) === 'Monday';

/**
 * private.newsletter_brevo_room: Brevo's free 300 emails a day, less today's newsletters, confirm emails and onboarding
 * invites, and (new on Cloudflare) the outbox emails sent today.
 */
export async function brevoRoom(env) {
  const d = await env.DB.prepare('select sent, confirms, invites from newsletter_daily where day = ?1').bind(nyToday()).first();
  // Outbox emails a fallback sent (Resend or Cloudflare, src/email.js) don't use Brevo's allowance.
  const outbox = await env.DB.prepare(`select count(*) as n from email_outbox where status = 'sent' and sent_at >= ?1
    and (provider_message_id is null or (provider_message_id not like ?2 and provider_message_id not like ?3))`)
    .bind(nyDayStart(), `${RESEND_ID_PREFIX}%`, `${CLOUDFLARE_ID_PREFIX}%`).first();
  return 300 - ((d?.sent ?? 0) + (d?.confirms ?? 0) + (d?.invites ?? 0)) - (outbox?.n ?? 0);
}

/**
 * What the emails about who reached out may use (noticeEmails.js): the lower of the count above and Brevo's allowance less
 * every email it took today (email_send_counts, sign-in codes too, and the newsletter's, which that table leaves out), less
 * the emails already waiting.
 */
/**
 * Brevo's emails left today counting every email it took (sign-in codes too), without the waiting ones: what a kit
 * module's own emails may use above ROOM_KEPT (src/moduleEmail.js), so a large one never takes the sign-in codes' room.
 */
export async function roomBeforeReserve(env) {
  const all = await env.DB.prepare("select n from email_send_counts where day = ?1 and provider = 'brevo' and outcome = 'sent'").bind(nyToday()).first();
  const letters = await env.DB.prepare('select sent + confirms as n from newsletter_daily where day = ?1').bind(nyToday()).first();
  return Math.min(await brevoRoom(env), 300 - (all?.n ?? 0) - (letters?.n ?? 0));
}

export async function noticeRoom(env) {
  const all = await env.DB.prepare("select n from email_send_counts where day = ?1 and provider = 'brevo' and outcome = 'sent'").bind(nyToday()).first();
  const letters = await env.DB.prepare('select sent + confirms as n from newsletter_daily where day = ?1').bind(nyToday()).first();
  const waiting = await env.DB.prepare("select count(*) as n from email_outbox where status = 'queued'").first();
  return Math.min(await brevoRoom(env), 300 - (all?.n ?? 0) - (letters?.n ?? 0)) - (waiting?.n ?? 0);
}

// Brevo and OneSignal ----------------------------------------------------------------------------------------------

export const BREVO_ENDPOINT = 'https://api.brevo.com/v3/smtp/email';
export const BREVO_NOT_CONNECTED = 'Not connected yet: Brevo. Its keys are set in the data service’s settings in the Cloudflare dashboard.';
export const ONESIGNAL_NOT_CONNECTED = 'Not connected yet: OneSignal. Its keys are set in the data service’s settings in the Cloudflare dashboard.';

/** _shared/brevo.ts readBrevoConfig, from the environment. */
function brevoConfig(env) {
  const apiKey = typeof env.BREVO_API_KEY === 'string' ? env.BREVO_API_KEY.trim() : '';
  const senderEmail = typeof env.BREVO_SENDER_EMAIL === 'string' ? env.BREVO_SENDER_EMAIL.trim() : '';
  const senderName = (typeof env.BREVO_SENDER_NAME === 'string' ? env.BREVO_SENDER_NAME.trim() : '') || ACCOUNT_SENDER_NAME;
  return apiKey && senderEmail ? { apiKey, senderEmail, senderName } : null;
}

/**
 * _shared/brevo.ts sendBrevoEmail, for any email: Brevo answers 201 with a messageId. A wrong key (401/403), a full day
 * (429), Brevo being down (5xx) or a refusal about the sender or the account stops the run and keeps the email waiting
 * ('retry'); a refused address (400) fails just that email.
 */
async function brevoSend(cfg, to, email, { headers = null, tags = [] } = {}) {
  let res;
  try {
    res = await fetch(BREVO_ENDPOINT, {
      method: 'POST',
      headers: { 'api-key': cfg.apiKey, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        sender: { email: cfg.senderEmail, name: cfg.senderName },
        to: [{ email: to.email, ...(to.name ? { name: left(to.name, 70) } : {}) }],
        subject: email.subject,
        htmlContent: email.html,
        textContent: email.text,
        ...(cfg.replyTo ? { replyTo: { email: cfg.replyTo } } : {}),
        ...(headers ? { headers } : {}),
        tags,
      }),
    });
  } catch (e) {
    return { outcome: 'retry', error: `Couldn't reach Brevo: ${e.message}`.slice(0, 300), stop: true };
  }
  let data = {};
  try { data = await res.json(); } catch { /* an empty answer */ }
  if (res.ok) return { outcome: 'sent', messageId: typeof data?.messageId === 'string' ? data.messageId : null };
  const why = `Brevo answered ${res.status}${data?.message ? `: ${data.message}` : ''}`.slice(0, 300);
  if (res.status === 401 || res.status === 403) return { outcome: 'retry', error: `${why}. Check the Brevo key in the data service’s settings.`.slice(0, 300), stop: true };
  if (res.status === 429 || res.status >= 500) return { outcome: 'retry', error: why, stop: true };
  if (/sender|not activated|suspended|unauthori[sz]ed|permission denied/i.test(`${data?.code ?? ''} ${data?.message ?? ''}`)) {
    return { outcome: 'retry', error: `${why}. Check the sender in the data service’s settings and in Brevo, Senders.`.slice(0, 300), stop: true, senderRejected: true };
  }
  return { outcome: 'failed', error: why };
}

/** brevoConfig for member updates: from UPDATES_SENDER_EMAIL with Reply-To to it, when set (src/email.js). */
function updatesConfig(env, cfg) {
  const u = updatesSenderOf(env);
  return u ? { ...cfg, senderEmail: u.email, senderName: u.name, replyTo: u.email } : cfg;
}

/** brevoSend for a member update: from the updates sender; if Brevo refuses that sender, again from the account sender. */
async function brevoSendUpdate(env, cfg, to, email, opts) {
  const updates = updatesConfig(env, cfg);
  const r = await brevoSend(updates, to, email, opts);
  if (updates === cfg || !r.senderRejected) return r;
  console.log(`email-send ${JSON.stringify({ kind: opts?.tags?.[0] ?? 'email', provider: 'brevo', outcome: 'sender_refused', detail: 'updates_sender' })}`);
  return brevoSend({ ...cfg, replyTo: updates.replyTo }, to, email, opts);
}

/** _shared/onesignal.ts sendPush */
async function sendPush(cfg, site, row) {
  let res;
  try {
    res = await fetch(ONESIGNAL_ENDPOINT, {
      method: 'POST',
      headers: { Authorization: `Key ${cfg.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        app_id: cfg.appId,
        target_channel: 'push',
        include_aliases: { external_id: [row.profileId] },
        headings: { en: row.heading },
        contents: { en: row.body },
        url: pushUrl(site, row.link),
        // One badge per kind of news rather than a pile-up on the lock screen.
        web_push_topic: row.link.slice(0, 60),
      }),
    });
  } catch (e) {
    return { outcome: 'retry', error: `Couldn't reach OneSignal: ${e.message}`.slice(0, 300), stop: true };
  }
  let data = {};
  try { data = await res.json(); } catch { /* an empty answer */ }
  if (res.ok && data?.id) return { outcome: 'sent' };
  if (res.ok) return { outcome: 'failed', error: 'The member has no device signed up for notifications any more.' };
  const why = `OneSignal answered ${res.status}${data?.errors ? `: ${JSON.stringify(data.errors)}` : ''}`.slice(0, 300);
  if (res.status === 401 || res.status === 403) return { outcome: 'retry', error: `${why}. Check the OneSignal key in the data service’s settings.`.slice(0, 300), stop: true };
  if (res.status === 429 || res.status >= 500) return { outcome: 'retry', error: why, stop: true };
  return { outcome: 'failed', error: why };
}

/**
 * The member invite's lines about signing in, on Cloudflare (no passwords): emailWords' invite.choose and invite.once said
 * "choose your password". signIn/onceCode: the member signs in with a code emailed to this address; open/onceLink: the
 * one-time link signs them in.
 */
const CLOUDFLARE_INVITE = {
  en: {
    signIn: (url) => `Sign in with this email address here: ${url}`,
    onceCode: 'Each time you sign in, we email you a short code, so there’s no password to choose or remember.',
    open: (url) => `Open your invite here: ${url}`,
    onceLink: 'This link works once and for 7 days. After that, you sign in with a code we email you; there’s no password.',
  },
  es: {
    signIn: (url) => `Inicia sesión con esta dirección de correo aquí: ${url}`,
    onceCode: 'Cada vez que inicies sesión te enviamos un código corto por correo, así que no hay contraseña que elegir ni recordar.',
    open: (url) => `Abre tu invitación aquí: ${url}`,
    onceLink: 'Este enlace funciona una sola vez y durante 7 días. Después inicias sesión con un código que te enviamos por correo; no hay contraseña.',
  },
  fr: {
    signIn: (url) => `Connectez-vous avec cette adresse e-mail ici : ${url}`,
    onceCode: 'À chaque connexion, nous vous envoyons un code court par e-mail : aucun mot de passe à choisir ni à retenir.',
    open: (url) => `Ouvrez votre invitation ici : ${url}`,
    onceLink: 'Ce lien ne fonctionne qu’une fois et pendant 7 jours. Ensuite, vous vous connectez avec un code envoyé par e-mail ; il n’y a pas de mot de passe.',
  },
  pt: {
    signIn: (url) => `Entre com este endereço de e-mail aqui: ${url}`,
    onceCode: 'A cada acesso enviamos um código curto por e-mail, então não há senha para escolher nem lembrar.',
    open: (url) => `Abra seu convite aqui: ${url}`,
    onceLink: 'Este link funciona uma única vez e por 7 dias. Depois disso, você entra com um código que enviamos por e-mail; não há senha.',
  },
};

// ---- Email words: supabase/functions/_shared/emailWords.ts, copied as it is ----
const EMAIL_LANGS = ['en', 'es', 'fr', 'pt'];
/** "es", "es-MX", "pt_BR" → the language; anything else → English. */
function emailLang(lang) {
  const code = String(lang ?? '').trim().toLowerCase().split(/[-_]/)[0] ?? '';
  return EMAIL_LANGS.includes(code) ? code : 'en';
}
const en = {
  locale: 'en-US',
  hi: (name) => `Hi ${name || 'there'},`,
  tierNames: { storyteller: 'Collective+ Emerging', talent: 'Collective+ Talent', filmmaker: 'Collective+ Creator', talent_creator: 'Collective+ Talent & Creator', studio: 'Studio' },
  membershipWord: 'membership',
  signOff: 'Joseph Eulo\nIndie Film Lab',
  footer: 'You’re getting this because you applied to Indie Film Lab. Emails about your application are always sent; they can’t be switched off.',
  membershipSignOff: 'Joseph Eulo\nThe Indie Film Collective',
  membershipFooter: 'You’re getting this because you have a paid membership with the Indie Film Collective. Billing emails are always sent.',
  inviteFooter: 'You’re getting this because the Indie Film Collective’s founder added you as a member. If you weren’t expecting it, you can ignore this email.',
  teamSignOff: 'The Indie Film Collective',
  teamFooter: 'You’re getting this because you’re on the Indie Film Collective’s support team.',
  digestFooter: 'You’re getting this because your Email summary is set to Weekly. Change it in Settings, Notifications.',
  guideFooter: 'This email was written by the Collective’s AI community guide, not a person. You’re getting it because “Let the guide email me” is on in Settings, Community guide.',
  guideFooterNoTag: 'This email is from the Collective’s community guide. You’re getting it because “Let the guide email me” is on in Settings, Community guide.',
  unsubscribeInOneClick: (url) => `Unsubscribe in one click: ${url}`,
  guide: {
    defaultName: 'Community guide',
    aiTag: ' (AI)',
    signOffLine: 'The Indie Film Collective’s community guide',
    subjectWelcome: 'Welcome to the Indie Film Collective',
    subjectCheckin: 'We’ve missed you at the Indie Film Collective',
    subjectNote: 'A note from the Indie Film Collective',
    community: (url) => `The community: ${url}`,
  },
  invite: {
    subject: 'You’re invited to the Indie Film Collective',
    subjectAgain: 'Your invite to the Indie Film Collective (sent again)',
    defaultInviter: 'Joseph Eulo',
    added: (inviter) => `${inviter} has added you to the Indie Film Collective, a community for independent filmmakers. Your profile is ready for you.`,
    choose: (url) => `Choose your password here: ${url}`,
    once: 'This link works once and for 7 days. Nobody else sees or sets your password.',
  },
  bug: {
    subject: (reporter) => `Bug report from ${reporter || 'a member'}`,
    reported: (reporter, where) => `${reporter || 'A member'} reported a problem${where ? ` (where: ${where})` : ''}:`,
    see: (url) => `See it in Admin, Support: ${url}`,
  },
  digest: {
    subject: 'This week in the Indie Film Collective',
    intro: 'Here’s what you might have missed this week.',
    topPosts: 'Top posts',
    comingUp: 'Coming up',
    rsvp: (url) => `RSVP on the Events page: ${url}`,
    discover: (url) => `See everything new on Discover: ${url}`,
  },
  support: {
    subject: (member) => `${member || 'A member'} would like a person in Support`,
    waiting: (member, subject) => `${member || 'A member'} is waiting for a person to reply in their Support chat${subject ? ` about “${subject}”` : ''}.`,
    reply: (url) => `Reply in Admin, Support: ${url}`,
  },
  health: {
    subject: 'The community site needs a look',
    found: 'The daily check found:',
    see: (url) => `See Admin, Health: ${url}`,
  },
  trial: {
    subject: 'Your free trial ends in 3 days',
    ends: (tier, when) => `Your free ${tier} trial ends${when ? ` on ${when}` : ' in 3 days'}. After that, the card you added is charged the ${tier} price each month, and nothing changes for you.`,
    change: (url) => `To change tier or cancel before then, open Manage billing: ${url}`,
    thanks: 'Thanks for trying it. I hope it’s been useful.',
  },
  memberAction: {
    reasons: { kindness_code: 'Kindness Code violation', under_review: 'Under review', threats: 'Threats', sexual_misconduct: 'Sexual misconduct', unsafe_work_pressure: 'Unsafe-work pressure', hate_speech: 'Hate speech', other: 'A breach of the community rules' },
    hibernatedSubject: 'Your account is hibernated',
    hibernated: 'The team has hibernated your Indie Film Collective account. It is hidden from the community for now, and nothing has been deleted.',
    hibernatedBack: (url) => `Sign in at ${url} any time to bring it back.`,
    deletedSubject: 'Your account has been removed',
    deleted: 'The team has removed your Indie Film Collective account, with the posts, comments and files it held. This can’t be undone.',
    deletedHelp: 'If you think this is a mistake, reply to this email.',
    suspendedSubject: 'Your Indie Film Collective account is suspended',
    suspendedUntil: (when) => `Your account in the Indie Film Collective community is suspended until ${when}.`,
    suspendedReview: 'Your account in the Indie Film Collective community is suspended while we review what happened.',
    why: (reason) => `Why: ${reason}, under our Kindness Code.`,
    standards: (url) => `Read our Community Standards: ${url}`,
    meanwhile: "While you're suspended, you can't post or send messages, and your profile won't appear in the community. Your work, credits and profile are kept safe.",
    appealLink: (days, url) => `If you think this is a mistake, you can appeal within ${days} days here: ${url}. A person on our team will review it, and it won't be the person who made this decision.`,
    endsAuto: 'When the suspension ends, your account comes back automatically.',
    decision: "We'll let you know our decision within 7 days.",
    signOff: 'With care,\nThe IFC Community Team',
  },
  hibernation: {
    subject: 'Your account will be hidden in 7 days',
    soon: (days, when) => `You haven’t used the community in a while. In ${days} days${when ? `, on ${when},` : ''} your account will be hibernated: hidden from the directory, search and profile pages. Nothing is deleted.`,
    back: (url) => `To keep it visible, just sign in: ${url}. Signing in at any time, even later, brings it back at once.`,
  },
  payment: {
    subject: 'Your membership payment didn’t go through',
    didnt: 'Your latest membership payment didn’t go through. Stripe will try the card again on its own.',
    keep: (until, url) => `You keep everything${until ? ` until ${until}` : ' for now'}. To update your card, open Manage billing: ${url}`,
    after: 'If it isn’t sorted by then, your account moves to the free Community level. Nothing is deleted, and you can upgrade again any time.',
  },
  lab: {
    receivedAgainSubject: 'Your updated Indie Film Lab application is in',
    receivedAgainThanks: 'Thanks for sending the extra details. Your application is back with me, and I’ll email you again once I’ve decided.',
    seeWhere: (url) => `You can see where it stands at any time: ${url}`,
    receivedSubject: 'We got your Indie Film Lab application',
    receivedThanks: 'Thanks for applying to Indie Film Lab. Your application is in, and I read every one myself.',
    receivedNotYet: 'Sending it doesn’t open the Lab yet. I’ll email you again once I’ve made a decision, or if I need to know a little more.',
    receivedMeantime: 'In the meantime, the rest of the Collective is open to you.',
    infoSubject: 'A question about your Indie Film Lab application',
    infoThanks: 'Thanks for applying to Indie Film Lab. Before I decide, I’d like to know a little more:',
    infoAdd: (url) => `You can add it to your application here: ${url}`,
    infoOnce: 'Once you send it again, it comes straight back to me.',
    approvedSubject: 'You’re in: welcome to Indie Film Lab',
    approvedNews: 'Good news: I’ve approved your application, and Indie Film Lab is open to you now.',
    approvedIn: (url) => `Come on in: ${url}`,
    approvedFind: 'You’ll find the Lab’s discussions, workshops, monthly challenges and Rough Cuts screenings there. Say hello when you arrive.',
    endedSubject: 'Your Indie Film Lab access has changed',
    endedNote: 'I’m writing to let you know that your access to Indie Film Lab has ended.',
    stillMember: 'You’re still a full member of the Indie Film Collective, with all of its Spaces and events.',
    declinedSubject: 'About your Indie Film Lab application',
    declinedThanks: 'Thank you for applying to Indie Film Lab and for telling me about your work. I’m not able to offer you a place this time.',
    stillMemberHope: 'You’re still a full member of the Indie Film Collective, with all of its Spaces and events, and I hope to see you there.',
  },
};
const es = {
  locale: 'es',
  hi: (name) => (name ? `Hola, ${name}:` : 'Hola:'),
  tierNames: { storyteller: 'Collective+ Emerging', talent: 'Collective+ Talent', filmmaker: 'Collective+ Creator', talent_creator: 'Collective+ Talent & Creator', studio: 'Studio' },
  membershipWord: 'membresía',
  signOff: 'Joseph Eulo\nIndie Film Lab',
  footer: 'Recibes este correo porque solicitaste unirte a Indie Film Lab. Los correos sobre tu solicitud siempre se envían; no se pueden desactivar.',
  membershipSignOff: 'Joseph Eulo\nIndie Film Collective',
  membershipFooter: 'Recibes este correo porque tienes una membresía de pago en el Indie Film Collective. Los correos de facturación siempre se envían.',
  inviteFooter: 'Recibes este correo porque el fundador del Indie Film Collective te agregó como miembro. Si no lo esperabas, puedes ignorar este correo.',
  teamSignOff: 'Indie Film Collective',
  teamFooter: 'Recibes este correo porque formas parte del equipo de soporte del Indie Film Collective.',
  digestFooter: 'Recibes este correo porque tu resumen por correo está configurado como semanal. Cámbialo en Configuración, Notificaciones.',
  guideFooter: 'Este correo lo escribió el guía de la comunidad del Collective, que es una IA, no una persona. Lo recibes porque “Dejar que el guía me escriba” está activado en Configuración, Guía de la comunidad.',
  guideFooterNoTag: 'Este correo es del guía de la comunidad del Collective. Lo recibes porque “Dejar que el guía me escriba” está activado en Configuración, Guía de la comunidad.',
  unsubscribeInOneClick: (url) => `Date de baja con un clic: ${url}`,
  guide: {
    defaultName: 'Guía de la comunidad',
    aiTag: ' (IA)',
    signOffLine: 'Guía de la comunidad del Indie Film Collective',
    subjectWelcome: 'Te damos la bienvenida al Indie Film Collective',
    subjectCheckin: 'Te extrañamos en el Indie Film Collective',
    subjectNote: 'Una nota del Indie Film Collective',
    community: (url) => `La comunidad: ${url}`,
  },
  invite: {
    subject: 'Te invitamos al Indie Film Collective',
    subjectAgain: 'Tu invitación al Indie Film Collective (enviada de nuevo)',
    defaultInviter: 'Joseph Eulo',
    added: (inviter) => `${inviter} te agregó al Indie Film Collective, una comunidad de cineastas independientes. Tu perfil ya está listo.`,
    choose: (url) => `Elige tu contraseña aquí: ${url}`,
    once: 'Este enlace funciona una sola vez y durante 7 días. Nadie más ve ni elige tu contraseña.',
  },
  bug: {
    subject: (reporter) => `Informe de error de ${reporter || 'un miembro'}`,
    reported: (reporter, where) => `${reporter || 'Un miembro'} informó de un problema${where ? ` (dónde: ${where})` : ''}:`,
    see: (url) => `Míralo en Admin, Soporte: ${url}`,
  },
  digest: {
    subject: 'Esta semana en el Indie Film Collective',
    intro: 'Esto es lo que quizá te perdiste esta semana.',
    topPosts: 'Publicaciones destacadas',
    comingUp: 'Próximamente',
    rsvp: (url) => `Confirma tu asistencia en la página de Eventos: ${url}`,
    discover: (url) => `Mira todo lo nuevo en Descubrir: ${url}`,
  },
  support: {
    subject: (member) => `${member || 'Un miembro'} quiere hablar con una persona en Soporte`,
    waiting: (member, subject) => `${member || 'Un miembro'} espera que una persona responda en su chat de Soporte${subject ? ` sobre “${subject}”` : ''}.`,
    reply: (url) => `Responde en Admin, Soporte: ${url}`,
  },
  health: {
    subject: 'El sitio de la comunidad necesita una revisión',
    found: 'La revisión diaria encontró:',
    see: (url) => `Mira Admin, Estado: ${url}`,
  },
  trial: {
    subject: 'Tu prueba gratuita termina en 3 días',
    ends: (tier, when) => `Tu prueba gratuita de ${tier} termina${when ? ` el ${when}` : ' en 3 días'}. Después, se cobrará cada mes el precio de ${tier} a la tarjeta que agregaste, y para ti no cambia nada.`,
    change: (url) => `Para cambiar de nivel o cancelar antes, abre Administrar facturación: ${url}`,
    thanks: 'Gracias por probarlo. Espero que te haya sido útil.',
  },
  memberAction: {
    reasons: { kindness_code: 'Infracción del Código de Amabilidad', under_review: 'En revisión', threats: 'Amenazas', sexual_misconduct: 'Conducta sexual inapropiada', unsafe_work_pressure: 'Presión para trabajar sin seguridad', hate_speech: 'Discurso de odio', other: 'Un incumplimiento de las normas de la comunidad' },
    hibernatedSubject: 'Tu cuenta está en reposo',
    hibernated: 'El equipo ha puesto en reposo tu cuenta de Indie Film Collective. Por ahora está oculta para la comunidad y no se ha borrado nada.',
    hibernatedBack: (url) => `Inicia sesión en ${url} cuando quieras para recuperarla.`,
    deletedSubject: 'Tu cuenta ha sido eliminada',
    deleted: 'El equipo ha eliminado tu cuenta de Indie Film Collective, con las publicaciones, comentarios y archivos que tenía. No se puede deshacer.',
    deletedHelp: 'Si crees que es un error, responde a este correo.',
    suspendedSubject: 'Tu cuenta de Indie Film Collective está suspendida',
    suspendedUntil: (when) => `Tu cuenta en la comunidad de Indie Film Collective está suspendida hasta el ${when}.`,
    suspendedReview: 'Tu cuenta en la comunidad de Indie Film Collective está suspendida mientras revisamos lo que pasó.',
    why: (reason) => `Motivo: ${reason}, según nuestro Código de Amabilidad.`,
    standards: (url) => `Lee nuestras Normas de la Comunidad: ${url}`,
    meanwhile: 'Mientras estés suspendido, no puedes publicar ni enviar mensajes, y tu perfil no aparecerá en la comunidad. Tu trabajo, tus créditos y tu perfil se conservan.',
    appealLink: (days, url) => `Si crees que es un error, puedes apelar en un plazo de ${days} días aquí: ${url}. Lo revisará una persona de nuestro equipo, y no será quien tomó esta decisión.`,
    endsAuto: 'Cuando termine la suspensión, tu cuenta volverá automáticamente.',
    decision: 'Te comunicaremos nuestra decisión en un plazo de 7 días.',
    signOff: 'Con cariño,\nEl equipo de la comunidad IFC',
  },
  hibernation: {
    subject: 'Tu cuenta se ocultará en 7 días',
    soon: (days, when) => `Hace tiempo que no usas la comunidad. En ${days} días${when ? `, el ${when},` : ''} tu cuenta pasará a estar en reposo: oculta del directorio, de la búsqueda y de los perfiles. No se borra nada.`,
    back: (url) => `Para que siga visible, solo inicia sesión: ${url}. Iniciar sesión en cualquier momento, incluso después, la recupera al instante.`,
  },
  payment: {
    subject: 'El pago de tu membresía no se completó',
    didnt: 'El último pago de tu membresía no se completó. Stripe volverá a intentar el cobro a la tarjeta por su cuenta.',
    keep: (until, url) => `Conservas todo${until ? ` hasta el ${until}` : ' por ahora'}. Para actualizar tu tarjeta, abre Administrar facturación: ${url}`,
    after: 'Si no se resuelve para entonces, tu cuenta pasará al nivel gratuito Comunidad. No se borra nada y puedes volver a mejorar tu plan cuando quieras.',
  },
  lab: {
    receivedAgainSubject: 'Recibimos tu solicitud actualizada a Indie Film Lab',
    receivedAgainThanks: 'Gracias por enviar los detalles adicionales. Tu solicitud vuelve a estar conmigo y te escribiré de nuevo cuando haya decidido.',
    seeWhere: (url) => `Puedes ver en qué punto está cuando quieras: ${url}`,
    receivedSubject: 'Recibimos tu solicitud a Indie Film Lab',
    receivedThanks: 'Gracias por solicitar unirte a Indie Film Lab. Tu solicitud ya está aquí y leo cada una personalmente.',
    receivedNotYet: 'Enviarla todavía no abre el Lab. Te escribiré de nuevo cuando haya tomado una decisión, o si necesito saber un poco más.',
    receivedMeantime: 'Mientras tanto, el resto del Collective está abierto para ti.',
    infoSubject: 'Una pregunta sobre tu solicitud a Indie Film Lab',
    infoThanks: 'Gracias por solicitar unirte a Indie Film Lab. Antes de decidir, me gustaría saber un poco más:',
    infoAdd: (url) => `Puedes agregarlo a tu solicitud aquí: ${url}`,
    infoOnce: 'En cuanto la envíes de nuevo, vuelve directamente a mí.',
    approvedSubject: 'Ya estás dentro: te damos la bienvenida a Indie Film Lab',
    approvedNews: 'Buenas noticias: he aprobado tu solicitud e Indie Film Lab ya está abierto para ti.',
    approvedIn: (url) => `Pasa: ${url}`,
    approvedFind: 'Allí encontrarás los debates, talleres, retos mensuales y proyecciones de Rough Cuts del Lab. Saluda cuando llegues.',
    endedSubject: 'Tu acceso a Indie Film Lab ha cambiado',
    endedNote: 'Te escribo para avisarte de que tu acceso a Indie Film Lab ha terminado.',
    stillMember: 'Sigues siendo miembro de pleno derecho del Indie Film Collective, con todos sus Espacios y eventos.',
    declinedSubject: 'Sobre tu solicitud a Indie Film Lab',
    declinedThanks: 'Gracias por solicitar unirte a Indie Film Lab y por contarme sobre tu trabajo. Esta vez no puedo ofrecerte un lugar.',
    stillMemberHope: 'Sigues siendo miembro de pleno derecho del Indie Film Collective, con todos sus Espacios y eventos, y espero verte allí.',
  },
};
const fr = {
  locale: 'fr-FR',
  hi: (name) => (name ? `Bonjour ${name},` : 'Bonjour,'),
  tierNames: { storyteller: 'Collective+ Emerging', talent: 'Collective+ Talent', filmmaker: 'Collective+ Creator', talent_creator: 'Collective+ Talent & Creator', studio: 'Studio' },
  membershipWord: 'abonnement',
  signOff: 'Joseph Eulo\nIndie Film Lab',
  footer: 'Vous recevez ce message parce que vous avez postulé à Indie Film Lab. Les e-mails concernant votre candidature sont toujours envoyés ; ils ne peuvent pas être désactivés.',
  membershipSignOff: 'Joseph Eulo\nIndie Film Collective',
  membershipFooter: 'Vous recevez ce message parce que vous avez un abonnement payant à l’Indie Film Collective. Les e-mails de facturation sont toujours envoyés.',
  inviteFooter: 'Vous recevez ce message parce que le fondateur de l’Indie Film Collective vous a ajouté comme membre. Si vous ne vous y attendiez pas, vous pouvez ignorer cet e-mail.',
  teamSignOff: 'Indie Film Collective',
  teamFooter: 'Vous recevez ce message parce que vous faites partie de l’équipe d’assistance de l’Indie Film Collective.',
  digestFooter: 'Vous recevez ce message parce que votre résumé par e-mail est réglé sur Hebdomadaire. Modifiez-le dans Paramètres, Notifications.',
  guideFooter: 'Cet e-mail a été écrit par le guide de la communauté du Collective, une IA, et non par une personne. Vous le recevez parce que « Autoriser le guide à m’écrire » est activé dans Paramètres, Guide de la communauté.',
  guideFooterNoTag: 'Cet e-mail vient du guide de la communauté du Collective. Vous le recevez parce que « Autoriser le guide à m’écrire » est activé dans Paramètres, Guide de la communauté.',
  unsubscribeInOneClick: (url) => `Se désabonner en un clic : ${url}`,
  guide: {
    defaultName: 'Guide de la communauté',
    aiTag: ' (IA)',
    signOffLine: 'Le guide de la communauté de l’Indie Film Collective',
    subjectWelcome: 'Bienvenue à l’Indie Film Collective',
    subjectCheckin: 'Vous nous avez manqué à l’Indie Film Collective',
    subjectNote: 'Un mot de l’Indie Film Collective',
    community: (url) => `La communauté : ${url}`,
  },
  invite: {
    subject: 'Vous êtes invité à rejoindre l’Indie Film Collective',
    subjectAgain: 'Votre invitation à l’Indie Film Collective (renvoyée)',
    defaultInviter: 'Joseph Eulo',
    added: (inviter) => `${inviter} vous a ajouté à l’Indie Film Collective, une communauté de cinéastes indépendants. Votre profil vous attend.`,
    choose: (url) => `Choisissez votre mot de passe ici : ${url}`,
    once: 'Ce lien ne fonctionne qu’une fois et pendant 7 jours. Personne d’autre ne voit ni ne choisit votre mot de passe.',
  },
  bug: {
    subject: (reporter) => `Signalement de bug de ${reporter || 'un membre'}`,
    reported: (reporter, where) => `${reporter || 'Un membre'} a signalé un problème${where ? ` (où : ${where})` : ''} :`,
    see: (url) => `Voir dans Admin, Assistance : ${url}`,
  },
  digest: {
    subject: 'Cette semaine à l’Indie Film Collective',
    intro: 'Voici ce que vous avez peut-être manqué cette semaine.',
    topPosts: 'Publications à la une',
    comingUp: 'À venir',
    rsvp: (url) => `Répondez sur la page Événements : ${url}`,
    discover: (url) => `Toutes les nouveautés sur Découvrir : ${url}`,
  },
  support: {
    subject: (member) => `${member || 'Un membre'} souhaite parler à une personne dans l’Assistance`,
    waiting: (member, subject) => `${member || 'Un membre'} attend qu’une personne réponde dans son chat d’assistance${subject ? ` au sujet de « ${subject} »` : ''}.`,
    reply: (url) => `Répondre dans Admin, Assistance : ${url}`,
  },
  health: {
    subject: 'Le site de la communauté a besoin d’un coup d’œil',
    found: 'La vérification quotidienne a trouvé :',
    see: (url) => `Voir Admin, État : ${url}`,
  },
  trial: {
    subject: 'Votre essai gratuit se termine dans 3 jours',
    ends: (tier, when) => `Votre essai gratuit ${tier} se termine${when ? ` le ${when}` : ' dans 3 jours'}. Ensuite, la carte que vous avez ajoutée sera débitée du prix ${tier} chaque mois, et rien ne change pour vous.`,
    change: (url) => `Pour changer de formule ou annuler d’ici là, ouvrez Gérer la facturation : ${url}`,
    thanks: 'Merci de l’avoir essayé. J’espère qu’il vous a été utile.',
  },
  memberAction: {
    reasons: { kindness_code: 'Infraction au Code de bienveillance', under_review: 'En cours d’examen', threats: 'Menaces', sexual_misconduct: 'Inconduite sexuelle', unsafe_work_pressure: 'Pressions pour travailler dangereusement', hate_speech: 'Propos haineux', other: 'Un manquement aux règles de la communauté' },
    hibernatedSubject: 'Votre compte est en veille',
    hibernated: 'L’équipe a mis votre compte Indie Film Collective en veille. Il est masqué de la communauté pour l’instant, et rien n’a été supprimé.',
    hibernatedBack: (url) => `Connectez-vous sur ${url} à tout moment pour le réactiver.`,
    deletedSubject: 'Votre compte a été supprimé',
    deleted: 'L’équipe a supprimé votre compte Indie Film Collective, avec les publications, commentaires et fichiers qu’il contenait. C’est irréversible.',
    deletedHelp: 'Si vous pensez qu’il s’agit d’une erreur, répondez à cet e-mail.',
    suspendedSubject: 'Votre compte Indie Film Collective est suspendu',
    suspendedUntil: (when) => `Votre compte dans la communauté Indie Film Collective est suspendu jusqu’au ${when}.`,
    suspendedReview: 'Votre compte dans la communauté Indie Film Collective est suspendu le temps que nous examinions ce qui s’est passé.',
    why: (reason) => `Motif : ${reason}, au titre de notre Code de bienveillance.`,
    standards: (url) => `Lisez nos Règles de la communauté : ${url}`,
    meanwhile: 'Pendant la suspension, vous ne pouvez ni publier ni envoyer de messages, et votre profil n’apparaît pas dans la communauté. Votre travail, vos crédits et votre profil sont conservés.',
    appealLink: (days, url) => `Si vous pensez qu’il s’agit d’une erreur, vous pouvez faire appel dans les ${days} jours ici : ${url}. Une personne de notre équipe l’examinera, et ce ne sera pas celle qui a pris cette décision.`,
    endsAuto: 'À la fin de la suspension, votre compte revient automatiquement.',
    decision: 'Nous vous ferons connaître notre décision sous 7 jours.',
    signOff: 'Avec bienveillance,\nL’équipe de la communauté IFC',
  },
  hibernation: {
    subject: 'Votre compte sera masqué dans 7 jours',
    soon: (days, when) => `Vous n’avez pas utilisé la communauté depuis un moment. Dans ${days} jours${when ? `, le ${when},` : ''} votre compte sera mis en veille : masqué de l’annuaire, de la recherche et des pages de profil. Rien n’est supprimé.`,
    back: (url) => `Pour qu’il reste visible, connectez-vous simplement : ${url}. Vous connecter à tout moment, même plus tard, le réactive aussitôt.`,
  },
  payment: {
    subject: 'Le paiement de votre abonnement n’a pas abouti',
    didnt: 'Le dernier paiement de votre abonnement n’a pas abouti. Stripe réessaiera automatiquement la carte.',
    keep: (until, url) => `Vous conservez tout${until ? ` jusqu’au ${until}` : ' pour le moment'}. Pour mettre à jour votre carte, ouvrez Gérer la facturation : ${url}`,
    after: 'Si ce n’est pas réglé d’ici là, votre compte passera à la formule gratuite Communauté. Rien n’est supprimé, et vous pourrez reprendre une formule supérieure à tout moment.',
  },
  lab: {
    receivedAgainSubject: 'Votre candidature mise à jour à Indie Film Lab est bien arrivée',
    receivedAgainThanks: 'Merci pour ces précisions. Votre candidature m’est revenue, et je vous écrirai de nouveau dès que j’aurai pris ma décision.',
    seeWhere: (url) => `Vous pouvez voir où elle en est à tout moment : ${url}`,
    receivedSubject: 'Nous avons bien reçu votre candidature à Indie Film Lab',
    receivedThanks: 'Merci d’avoir postulé à Indie Film Lab. Votre candidature est bien arrivée, et je les lis toutes moi-même.',
    receivedNotYet: 'L’envoyer n’ouvre pas encore le Lab. Je vous écrirai de nouveau dès que j’aurai pris une décision, ou si j’ai besoin d’en savoir un peu plus.',
    receivedMeantime: 'En attendant, le reste du Collective vous est ouvert.',
    infoSubject: 'Une question sur votre candidature à Indie Film Lab',
    infoThanks: 'Merci d’avoir postulé à Indie Film Lab. Avant de décider, j’aimerais en savoir un peu plus :',
    infoAdd: (url) => `Vous pouvez l’ajouter à votre candidature ici : ${url}`,
    infoOnce: 'Dès que vous la renverrez, elle me reviendra directement.',
    approvedSubject: 'C’est bon : bienvenue à Indie Film Lab',
    approvedNews: 'Bonne nouvelle : j’ai accepté votre candidature, et Indie Film Lab vous est désormais ouvert.',
    approvedIn: (url) => `Entrez : ${url}`,
    approvedFind: 'Vous y trouverez les discussions, ateliers, défis mensuels et projections Rough Cuts du Lab. Venez dire bonjour en arrivant.',
    endedSubject: 'Votre accès à Indie Film Lab a changé',
    endedNote: 'Je vous écris pour vous informer que votre accès à Indie Film Lab a pris fin.',
    stillMember: 'Vous restez membre à part entière de l’Indie Film Collective, avec tous ses Espaces et événements.',
    declinedSubject: 'À propos de votre candidature à Indie Film Lab',
    declinedThanks: 'Merci d’avoir postulé à Indie Film Lab et de m’avoir présenté votre travail. Je ne peux pas vous proposer de place cette fois-ci.',
    stillMemberHope: 'Vous restez membre à part entière de l’Indie Film Collective, avec tous ses Espaces et événements, et j’espère vous y voir.',
  },
};
const pt = {
  locale: 'pt-BR',
  hi: (name) => (name ? `Olá, ${name},` : 'Olá,'),
  tierNames: { storyteller: 'Collective+ Emerging', talent: 'Collective+ Talent', filmmaker: 'Collective+ Creator', talent_creator: 'Collective+ Talent & Creator', studio: 'Studio' },
  membershipWord: 'assinatura',
  signOff: 'Joseph Eulo\nIndie Film Lab',
  footer: 'Você está recebendo este e-mail porque se candidatou ao Indie Film Lab. Os e-mails sobre a sua candidatura são sempre enviados; não é possível desativá-los.',
  membershipSignOff: 'Joseph Eulo\nIndie Film Collective',
  membershipFooter: 'Você está recebendo este e-mail porque tem uma assinatura paga do Indie Film Collective. Os e-mails de cobrança são sempre enviados.',
  inviteFooter: 'Você está recebendo este e-mail porque o fundador do Indie Film Collective adicionou você como membro. Se não estava esperando, pode ignorar este e-mail.',
  teamSignOff: 'Indie Film Collective',
  teamFooter: 'Você está recebendo este e-mail porque faz parte da equipe de suporte do Indie Film Collective.',
  digestFooter: 'Você está recebendo este e-mail porque o seu resumo por e-mail está definido como semanal. Altere em Configurações, Notificações.',
  guideFooter: 'Este e-mail foi escrito pelo guia da comunidade do Collective, que é uma IA, não uma pessoa. Você está recebendo porque “Deixar o guia me enviar e-mails” está ativado em Configurações, Guia da comunidade.',
  guideFooterNoTag: 'Este e-mail é do guia da comunidade do Collective. Você está recebendo porque “Deixar o guia me enviar e-mails” está ativado em Configurações, Guia da comunidade.',
  unsubscribeInOneClick: (url) => `Cancele a inscrição com um clique: ${url}`,
  guide: {
    defaultName: 'Guia da comunidade',
    aiTag: ' (IA)',
    signOffLine: 'Guia da comunidade do Indie Film Collective',
    subjectWelcome: 'Boas-vindas ao Indie Film Collective',
    subjectCheckin: 'Sentimos sua falta no Indie Film Collective',
    subjectNote: 'Um recado do Indie Film Collective',
    community: (url) => `A comunidade: ${url}`,
  },
  invite: {
    subject: 'Você foi convidado para o Indie Film Collective',
    subjectAgain: 'Seu convite para o Indie Film Collective (enviado de novo)',
    defaultInviter: 'Joseph Eulo',
    added: (inviter) => `${inviter} adicionou você ao Indie Film Collective, uma comunidade de cineastas independentes. Seu perfil já está pronto.`,
    choose: (url) => `Escolha sua senha aqui: ${url}`,
    once: 'Este link funciona uma única vez e por 7 dias. Ninguém mais vê ou define a sua senha.',
  },
  bug: {
    subject: (reporter) => `Relato de erro de ${reporter || 'um membro'}`,
    reported: (reporter, where) => `${reporter || 'Um membro'} relatou um problema${where ? ` (onde: ${where})` : ''}:`,
    see: (url) => `Veja em Admin, Suporte: ${url}`,
  },
  digest: {
    subject: 'Esta semana no Indie Film Collective',
    intro: 'Veja o que você pode ter perdido esta semana.',
    topPosts: 'Publicações em destaque',
    comingUp: 'Em breve',
    rsvp: (url) => `Confirme presença na página de Eventos: ${url}`,
    discover: (url) => `Veja todas as novidades em Descobrir: ${url}`,
  },
  support: {
    subject: (member) => `${member || 'Um membro'} quer falar com uma pessoa no Suporte`,
    waiting: (member, subject) => `${member || 'Um membro'} está esperando uma pessoa responder no chat de Suporte${subject ? ` sobre “${subject}”` : ''}.`,
    reply: (url) => `Responda em Admin, Suporte: ${url}`,
  },
  health: {
    subject: 'O site da comunidade precisa de atenção',
    found: 'A verificação diária encontrou:',
    see: (url) => `Veja Admin, Saúde: ${url}`,
  },
  trial: {
    subject: 'Seu teste grátis termina em 3 dias',
    ends: (tier, when) => `Seu teste grátis do ${tier} termina${when ? ` em ${when}` : ' em 3 dias'}. Depois disso, o cartão que você adicionou será cobrado pelo preço do ${tier} todo mês, e nada muda para você.`,
    change: (url) => `Para mudar de plano ou cancelar antes disso, abra Gerenciar cobrança: ${url}`,
    thanks: 'Obrigado por experimentar. Espero que tenha sido útil.',
  },
  memberAction: {
    reasons: { kindness_code: 'Violação do Código de Gentileza', under_review: 'Em análise', threats: 'Ameaças', sexual_misconduct: 'Má conduta sexual', unsafe_work_pressure: 'Pressão para trabalhar sem segurança', hate_speech: 'Discurso de ódio', other: 'Uma violação das regras da comunidade' },
    hibernatedSubject: 'Sua conta está em hibernação',
    hibernated: 'A equipe colocou sua conta do Indie Film Collective em hibernação. Por enquanto ela está oculta da comunidade, e nada foi apagado.',
    hibernatedBack: (url) => `Entre em ${url} quando quiser para trazê-la de volta.`,
    deletedSubject: 'Sua conta foi removida',
    deleted: 'A equipe removeu sua conta do Indie Film Collective, com as publicações, comentários e arquivos que ela tinha. Isso não pode ser desfeito.',
    deletedHelp: 'Se você acha que é um engano, responda a este e-mail.',
    suspendedSubject: 'Sua conta do Indie Film Collective está suspensa',
    suspendedUntil: (when) => `Sua conta na comunidade do Indie Film Collective está suspensa até ${when}.`,
    suspendedReview: 'Sua conta na comunidade do Indie Film Collective está suspensa enquanto analisamos o que aconteceu.',
    why: (reason) => `Motivo: ${reason}, conforme o nosso Código de Gentileza.`,
    standards: (url) => `Leia nossas Normas da Comunidade: ${url}`,
    meanwhile: 'Enquanto estiver suspenso, você não pode publicar nem enviar mensagens, e seu perfil não aparece na comunidade. Seu trabalho, seus créditos e seu perfil ficam guardados.',
    appealLink: (days, url) => `Se você acha que é um engano, pode recorrer em até ${days} dias aqui: ${url}. Uma pessoa da nossa equipe vai analisar, e não será quem tomou esta decisão.`,
    endsAuto: 'Quando a suspensão terminar, sua conta volta automaticamente.',
    decision: 'Vamos informar nossa decisão em até 7 dias.',
    signOff: 'Com carinho,\nA equipe da comunidade IFC',
  },
  hibernation: {
    subject: 'Sua conta será ocultada em 7 dias',
    soon: (days, when) => `Faz tempo que você não usa a comunidade. Em ${days} dias${when ? `, em ${when},` : ''} sua conta entrará em hibernação: oculta do diretório, da busca e das páginas de perfil. Nada é apagado.`,
    back: (url) => `Para mantê-la visível, basta entrar: ${url}. Entrar a qualquer momento, mesmo depois, a traz de volta na hora.`,
  },
  payment: {
    subject: 'O pagamento da sua assinatura não foi concluído',
    didnt: 'O último pagamento da sua assinatura não foi concluído. A Stripe vai tentar cobrar o cartão de novo automaticamente.',
    keep: (until, url) => `Você mantém tudo${until ? ` até ${until}` : ' por enquanto'}. Para atualizar seu cartão, abra Gerenciar cobrança: ${url}`,
    after: 'Se não for resolvido até lá, sua conta passa para o plano gratuito Comunidade. Nada é apagado, e você pode fazer upgrade de novo quando quiser.',
  },
  lab: {
    receivedAgainSubject: 'Recebemos sua candidatura atualizada ao Indie Film Lab',
    receivedAgainThanks: 'Obrigado por enviar os detalhes extras. Sua candidatura voltou para mim, e vou escrever de novo assim que eu decidir.',
    seeWhere: (url) => `Você pode ver em que pé ela está a qualquer momento: ${url}`,
    receivedSubject: 'Recebemos sua candidatura ao Indie Film Lab',
    receivedThanks: 'Obrigado por se candidatar ao Indie Film Lab. Sua candidatura chegou, e eu mesmo leio cada uma.',
    receivedNotYet: 'Enviá-la ainda não abre o Lab. Vou escrever de novo assim que tomar uma decisão, ou se precisar saber um pouco mais.',
    receivedMeantime: 'Enquanto isso, o resto do Collective está aberto para você.',
    infoSubject: 'Uma pergunta sobre sua candidatura ao Indie Film Lab',
    infoThanks: 'Obrigado por se candidatar ao Indie Film Lab. Antes de decidir, gostaria de saber um pouco mais:',
    infoAdd: (url) => `Você pode acrescentar isso à sua candidatura aqui: ${url}`,
    infoOnce: 'Assim que você enviar de novo, ela volta direto para mim.',
    approvedSubject: 'Você entrou: boas-vindas ao Indie Film Lab',
    approvedNews: 'Boa notícia: aprovei sua candidatura, e o Indie Film Lab já está aberto para você.',
    approvedIn: (url) => `Pode entrar: ${url}`,
    approvedFind: 'Lá você encontra as discussões, oficinas, desafios mensais e sessões do Rough Cuts do Lab. Diga olá quando chegar.',
    endedSubject: 'Seu acesso ao Indie Film Lab mudou',
    endedNote: 'Estou escrevendo para avisar que o seu acesso ao Indie Film Lab terminou.',
    stillMember: 'Você continua sendo membro pleno do Indie Film Collective, com todos os seus Espaços e eventos.',
    declinedSubject: 'Sobre sua candidatura ao Indie Film Lab',
    declinedThanks: 'Obrigado por se candidatar ao Indie Film Lab e por me contar sobre o seu trabalho. Desta vez não posso oferecer uma vaga.',
    stillMemberHope: 'Você continua sendo membro pleno do Indie Film Collective, com todos os seus Espaços e eventos, e espero ver você lá.',
  },
};
const WORDS = { en, es, fr, pt };
/** The words for a recipient's language (English when it's unknown or missing). */
function emailWords(lang) {
  return WORDS[emailLang(lang)];
}

// ---- The site's emails: supabase/functions/_shared/email.ts (the templates and renderEmail), copied as it is ----
const EMAIL_TEMPLATES = ['lab_received', 'lab_info_requested', 'lab_approved', 'lab_declined'];
const MEMBERSHIP_EMAIL_TEMPLATES = ['trial_ending', 'payment_failed', 'hibernation_warning', 'member_hibernated', 'member_suspended', 'member_deleted'];
const OPERATIONS_EMAIL_TEMPLATES = ['member_invite', 'bug_report', 'support_person', 'health_alert'];
const COMMUNITY_EMAIL_TEMPLATES = ['weekly_digest', NOTICE_TEMPLATE];
const GUIDE_EMAIL_TEMPLATES = ['guide_welcome', 'guide_checkin', 'guide_note'];
const TEMPLATE_NAMES = {
  lab_received: 'Application received',
  lab_info_requested: 'More information needed',
  lab_approved: 'Approved',
  lab_declined: 'Declined',
  trial_ending: 'Trial ending',
  payment_failed: 'Payment failed',
  hibernation_warning: 'Account hibernation warning',
  member_hibernated: 'Member hibernated',
  member_suspended: 'Member suspended',
  member_deleted: 'Member removed',
  member_invite: 'Member invite',
  bug_report: 'Bug report',
  support_person: 'Support: a member wants a person',
  health_alert: 'Site health alert',
  weekly_digest: 'Weekly summary',
  member_notices: 'Someone reached out',
  guide_welcome: 'Guide: welcome',
  guide_checkin: 'Guide: check-in',
  guide_note: 'Guide: a note',
};
/** A date in words, in the recipient's language ("Friday, November 20" in US English). */
function longDate(iso, locale = 'en-US') {
  if (!iso)
    return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime()))
    return null;
  return d.toLocaleDateString(locale, { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'America/New_York' });
}
function isGuide(template) {
  return GUIDE_EMAIL_TEMPLATES.includes(template);
}
function isOperations(template) {
  return OPERATIONS_EMAIL_TEMPLATES.includes(template);
}
/** member_actions' three emails sign as the community team (the owner's text). */
function isMemberAction(template) {
  return template === 'member_hibernated' || template === 'member_suspended' || template === 'member_deleted';
}
function isMembership(template) {
  return MEMBERSHIP_EMAIL_TEMPLATES.includes(template);
}
/** A message written in the app's editor, as plain text: emphasis marks removed, links written out. */
function plainMessage(message) {
  return String(message ?? '')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+|mailto:[^)\s]+)\)/g, (_m, text, url) => (text === url ? url : `${text} (${url})`))
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(^|[^\w*])[*_]([^*_\n]+)[*_](?=[^\w*]|$)/g, '$1$2')
    .replace(/^>\s?/gm, '')
    .replace(/[​-‏‪-‮⁦-⁩]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
function escapeHtml(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function trimSlash(url) {
  return url.replace(/\/+$/, '');
}
/**
 * The words of one email, in the recipient's language (emailWords.ts). Paragraphs are separated by blank lines; a
 * paragraph that is Joseph's own message is marked so the HTML version can set it apart.
 */
function paragraphs(template, data, siteUrl, w) {
  const hi = { text: w.hi((data.firstName ?? '').trim() || null) };
  const message = plainMessage(data.message);
  const apply = `${trimSlash(siteUrl)}/lab/apply`;
  const lab = `${trimSlash(siteUrl)}/lab`;
  const quote = message ? [{ text: message, quote: true }] : [];
  const billing = `${trimSlash(siteUrl)}/settings#membership`;
  const tierName = data.levelName ?? w.tierNames[String(data.tier ?? '')] ?? w.membershipWord;
  const who = (s) => (s ?? '').trim() || null;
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
          // Changed on Cloudflare (no passwords): how they sign in, instead of w.invite.choose and w.invite.once.
          ...(data.signInWith === 'email_code'
            ? [{ text: CLOUDFLARE_INVITE[emailLang(data.lang)].signIn(data.inviteUrl ?? `${trimSlash(siteUrl)}/sign-in`) }, { text: CLOUDFLARE_INVITE[emailLang(data.lang)].onceCode }]
            : [{ text: CLOUDFLARE_INVITE[emailLang(data.lang)].open(data.inviteUrl ?? `${trimSlash(siteUrl)}/accept-invite`) }, { text: CLOUDFLARE_INVITE[emailLang(data.lang)].onceLink }]),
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
    case 'member_hibernated':
      return { subject: w.memberAction.hibernatedSubject, body: [hi, { text: w.memberAction.hibernated }, { text: w.memberAction.hibernatedBack(`${trimSlash(siteUrl)}/sign-in`) }] };
    case 'member_suspended': {
      // The owner's text (2026-12-19): a timed suspension (L3) names its end date; an immediate hold (L4) is under review.
      const m = w.memberAction;
      const held = !data.until;
      return {
        subject: m.suspendedSubject,
        body: [hi, { text: held ? m.suspendedReview : m.suspendedUntil(longDate(data.until, w.locale)) },
          { text: m.why(m.reasons[data.reason] ?? m.reasons.other) }, { text: m.standards(`${trimSlash(siteUrl)}/community-standards`) },
          { text: m.meanwhile }, { text: m.appealLink(14, data.appealUrl || `${trimSlash(siteUrl)}/account-suspended`) },
          { text: held ? m.decision : m.endsAuto }],
      };
    }
    case 'member_deleted':
      return { subject: w.memberAction.deletedSubject, body: [hi, { text: w.memberAction.deleted }, { text: w.memberAction.deletedHelp }] };
    case 'hibernation_warning':
      return {
        subject: w.hibernation.subject,
        body: [hi, { text: w.hibernation.soon(data.days ?? 7, longDate(data.on, w.locale)) }, { text: w.hibernation.back(`${trimSlash(siteUrl)}/sign-in`) }],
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
/**
 * The branded layout (email_template_v2, src/emailLayout.js) for the same email: the same words, with a heading, the
 * links that end a paragraph as buttons, the weekly summary's posts and events as cards, and the footer's settings and
 * unsubscribe links. The subject and the plain-text words are the ones renderEmail would send.
 */
/** "Sign in here: https://…" becomes "Sign in here:" and a button; any other paragraph stays as it is. */
function linkToButton(text, label) {
  const m = /^([\s\S]*?\S)\s*(https:\/\/[^\s<>"']+?)[.]?$/.exec(text);
  if (m && !/https:\/\//.test(m[1])) return [{ p: m[1] }, { button: { href: m[2], label } }];
  return [{ p: text }];
}
function renderEmailV2(template, data, opts) {
  const w = emailWords(data.lang);
  const L = layoutWords(emailLang(data.lang));
  const site = trimSlash(opts.siteUrl);
  const { subject, body } = paragraphs(template, data, opts.siteUrl, w);
  const guideName = (data.guideName ?? '').trim() || w.guide.defaultName;
  const tag = data.guideAiTag !== false;
  const signOff = isMemberAction(template) ? w.memberAction.signOff : isGuide(template) ? `${guideName}${tag ? w.guide.aiTag : ''}\n${w.guide.signOffLine}` : template === 'weekly_digest' ? w.teamSignOff : template === 'member_invite' ? w.membershipSignOff : isOperations(template) ? w.teamSignOff : isMembership(template) ? w.membershipSignOff : w.signOff;
  const note = isGuide(template) ? (tag ? w.guideFooter : w.guideFooterNoTag) : template === 'weekly_digest' ? w.digestFooter : template === 'member_invite' ? w.inviteFooter : isOperations(template) ? w.teamFooter : isMembership(template) ? w.membershipFooter : w.footer;
  // Emails you can turn off carry an unsubscribe link: the guide's one-click link; the summary is turned off in Settings.
  const unsubscribeUrl = isGuide(template) ? (data.unsubscribeUrl ?? `${site}/settings#community-guide`) : template === 'weekly_digest' ? `${site}/settings#notifications` : null;
  const settingsUrl = isGuide(template) ? `${site}/settings#community-guide` : `${site}/settings#notifications`;
  const signature = opts.signature ?? DEFAULT_SIGNATURE;
  let blocks;
  let heading = subject;
  let kicker;
  if (template === 'weekly_digest') {
    // The weekly summary, warm and personal: "Hi Maya, here's what's rolling this week".
    const posts = (data.posts ?? []).slice(0, 5).map((p) => ({ kind: 'post', title: plainMessage(p.excerpt), href: `${site}/posts/${p.id}`, button: L.read }));
    const events = (data.events ?? []).slice(0, 5).map((e) => ({ kind: 'event', title: e.title, date: e.startsAt, where: e.location, online: e.online === true, href: `${site}/events/${e.id}`, button: L.rsvp }));
    const newMembers = (data.newMembers ?? []).slice(0, 6).map((m) => ({ name: m.name, role: m.role, chapter: m.chapter, href: m.handle ? `${site}/members/${encodeURIComponent(m.handle)}` : null }));
    const film = data.featuredFilm && data.featuredFilm.id ? data.featuredFilm : null;
    heading = L.digestHeading(String(data.firstName ?? '').trim());
    const day = data.weekOf ? new Date(`${data.weekOf}T12:00:00Z`) : null;
    kicker = day && !Number.isNaN(day.getTime()) ? `${L.weekKicker} · ${day.toLocaleString(w.locale, { month: 'short', day: 'numeric', timeZone: 'UTC' })}` : L.weekKicker;
    blocks = [{ p: L.digestIntro }, { p: L.belong },
      ...(events.length ? [{ cards: { heading: L.comingUp, items: events } }] : []),
      ...(newMembers.length ? [{ members: { heading: L.newMembers, note: L.membersNote, items: newMembers, button: { href: `${site}/members`, label: L.sayHi } } }] : []),
      ...(posts.length || film ? [{ h2: L.community }] : []),
      ...(film ? [{ feature: { title: film.title, by: film.by, summary: film.logline, href: `${site}/rough-cuts/${film.id}`, button: L.watch } }] : []),
      ...(posts.length ? [{ cards: { items: posts } }] : []),
      { button: { href: `${site}/discover`, label: L.discover } }];
  } else {
    blocks = body.flatMap((p) => (p.quote ? [{ quote: p.text }] : linkToButton(p.text, L.view)));
  }
  // A guide signs as itself; everything else carries the founder's sign-off (a setting: email_settings).
  const sign = isGuide(template) || isMemberAction(template) ? { signOff } : { signature: template === 'weekly_digest' ? { ...signature, thanks: L.thanks } : signature };
  const email = brandedEmail({ lang: emailLang(data.lang), siteUrl: site, subject, heading, kicker, preheader: template === 'weekly_digest' ? L.belong : body[1]?.text ?? '',
    blocks, ...sign, footer: { note, unsubscribeUrl, settingsUrl }, area: opts.area });
  return { ...email, ...(isGuide(template) && data.unsubscribeUrl ? { listUnsubscribe: data.unsubscribeUrl } : isGuide(template) ? { listUnsubscribe: unsubscribeUrl } : {}) };
}
/** One email, as plain text and simple HTML, in the recipient's language (data.lang; English when unknown). */
function renderEmail(template, data, opts) {
  // A kit module's own email was drawn when it was queued (src/moduleEmail.js).
  if (template === MODULE_EMAIL_TEMPLATE) return renderModuleEmail(data);
  // member_notice_emails has its own words and both looks (noticeEmails.js).
  if (template === NOTICE_TEMPLATE) return renderNoticeEmail(data, opts);
  if (opts.v2) return renderEmailV2(template, data, opts);
  const w = emailWords(data.lang);
  const { subject, body } = paragraphs(template, data, opts.siteUrl, w);
  const guideName = (data.guideName ?? '').trim() || w.guide.defaultName;
  const tag = data.guideAiTag !== false;
  const signOff = isMemberAction(template) ? w.memberAction.signOff : isGuide(template) ? `${guideName}${tag ? w.guide.aiTag : ''}\n${w.guide.signOffLine}` : template === 'weekly_digest' ? w.teamSignOff : template === 'member_invite' ? w.membershipSignOff : isOperations(template) ? w.teamSignOff : isMembership(template) ? w.membershipSignOff : w.signOff;
  const unsubscribe = isGuide(template) ? (data.unsubscribeUrl ?? `${trimSlash(opts.siteUrl)}/settings#community-guide`) : null;
  const note = isGuide(template) ? (tag ? w.guideFooter : w.guideFooterNoTag) : template === 'weekly_digest' ? w.digestFooter : template === 'member_invite' ? w.inviteFooter : isOperations(template) ? w.teamFooter : isMembership(template) ? w.membershipFooter : w.footer;
  // The sign-up email's signature area ends this email too (EM-SIG-001); the guide's unsubscribe link moves into its footer.
  const area = signatureAreaBlock({ ...(opts.area ?? {}), lang: emailLang(data.lang), reason: note,
    links: unsubscribe ? [{ href: unsubscribe, label: w.unsubscribeInOneClick('').replace(/[\s:]+$/, '') }] : [] });
  const text = [...body.map((p) => p.text), signOff, area.text].join('\n\n');
  const linkify = (s) => escapeHtml(s).replace(/https?:\/\/[^\s<]+/g, (url) => `<a href="${url}">${url}</a>`);
  const html = [
    '<div style="font-family:Georgia,serif;font-size:16px;line-height:1.5;color:#1a1a1a;max-width:560px">',
    ...body.map((p) => p.quote
      ? `<blockquote style="margin:0 0 16px;padding-left:12px;border-left:3px solid #c8963e">${linkify(p.text).replace(/\n/g, '<br>')}</blockquote>`
      : `<p style="margin:0 0 16px">${linkify(p.text)}</p>`),
    `<p style="margin:0 0 16px">${escapeHtml(signOff).replace(/\n/g, '<br>')}</p>`,
    '</div>',
    area.html,
  ].join('\n');
  return { subject, text, html, ...(unsubscribe ? { listUnsubscribe: unsubscribe } : {}) };
}

// ---- The newsletter email: supabase/functions/_shared/brevo.ts and newsletterWords.ts, copied as they are ----
const escapeAll = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
// The site's colours, written out because mail apps don't read the site's stylesheet.
const INK = '#14120f';
const GOLD = '#fcc01a'; // the logo's yellow (Nov 26), the app's --color-gold
const RED = '#c62f2a';
const PAPER = '#f2efe8';
const TEXT = '#1d1b18';
const MUTED = '#6b665c';
const LINE = '#e6e1d6';
const SANS = 'Arial,Helvetica,sans-serif';
const SERIF = "Georgia,'Times New Roman',serif";
/** Escaped text with https addresses turned into links (the address is escaped too). */
function linkifyLine(line) {
  const parts = line.split(/(https:\/\/[^\s<>"']+)/g);
  return parts.map((p, i) => {
    if (i % 2 === 0)
      return escapeAll(p);
    // A full stop or comma right after an address belongs to the sentence.
    const m = /^(.*?)([.,;:!?)]*)$/.exec(p);
    const url = escapeAll(m[1]);
    return `<a href="${url}" style="color:#836102">${url}</a>${escapeAll(m[2])}`;
  }).join('');
}
function newsletterParagraphs(body) {
  return body.replace(/\r\n?/g, '\n').split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
}
const NEWSLETTER_TEXT_EN = {
  logoAlt: 'Indie Film Collective',
  testCopy: 'Test copy: only you got this one.',
  memberIntro: 'You’re getting this because you’re a member of the Indie Film Collective. It comes now and then, and you can turn it off any time.',
  introUnsubscribe: 'Unsubscribe',
  introTail: 'in one click, or in your settings.',
  posts: 'From the community',
  events: 'Coming up',
  read: 'Read',
  rsvp: 'RSVP',
  by: 'By',
  memberFooter: 'You get this as a member of the Indie Film Collective.',
  visitorFooter: 'You get this because you signed up for the Indie Film Collective newsletter.',
  unsubscribe: 'Unsubscribe',
  inOneClick: 'in one click.',
  settingsTail: 'in one click, or turn it off any time in your settings.',
  textUnsubscribe: 'Unsubscribe in one click:',
  textSettings: 'Turn it off any time in your settings, or unsubscribe in one click:',
  timeZoneLabel: 'ET',
  textUnsubscribeLabel: 'Unsubscribe:',
};
const MEMBER_FOOTER = NEWSLETTER_TEXT_EN.memberFooter;
const VISITOR_FOOTER = NEWSLETTER_TEXT_EN.visitorFooter;
const MEMBER_INTRO = NEWSLETTER_TEXT_EN.memberIntro;
const COMMUNITY_TZ = 'America/New_York';
function eventWhen(iso, locale, text) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime()))
    return '';
  return `${d.toLocaleString(locale, { timeZone: COMMUNITY_TZ, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} ${text.timeZoneLabel}`;
}
function postWhen(iso, locale) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(locale, { timeZone: COMMUNITY_TZ, month: 'short', day: 'numeric' });
}
function dateTile(iso, locale) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime()))
    return { month: '', day: '' };
  return {
    month: d.toLocaleString(locale, { timeZone: COMMUNITY_TZ, month: 'short' }).toUpperCase(),
    day: d.toLocaleString(locale, { timeZone: COMMUNITY_TZ, day: 'numeric' }),
  };
}
const safeColour = (c) => (c && /^#[0-9A-Fa-f]{6}$/.test(c) ? c : '#3a342b');
const siteLink = (site, path) => (/^\/[A-Za-z0-9/_-]*$/.test(path) ? `${site}${path}` : site);
/** A button that looks like one in every mail app, Outlook too (no images, no CSS it ignores). */
function button(href, label) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="${INK}" style="background:${INK};border-radius:4px">`
    + `<a href="${escapeAll(href)}" style="display:inline-block;padding:10px 18px;font-family:${SANS};font-size:14px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:4px">${escapeAll(label)}</a>`
    + '</td></tr></table>';
}
function cardHtml(c, site, locale, text) {
  const href = siteLink(site, c.link);
  const title = escapeAll(c.title);
  const picture = c.image && /^https:\/\//.test(c.image)
    ? `<tr><td style="padding:0;line-height:0"><a href="${escapeAll(href)}"><img src="${escapeAll(c.image)}" width="536" alt="${title}" style="display:block;width:100%;max-width:536px;height:auto;border:0;background:${safeColour(c.colour)};color:#ffffff;font-family:${SANS};font-size:14px"></a></td></tr>`
    : `<tr><td height="8" bgcolor="${safeColour(c.colour)}" style="height:8px;line-height:8px;font-size:0;background:${safeColour(c.colour)}">&nbsp;</td></tr>`;
  const summary = c.summary ? `<p style="margin:6px 0 0;font-family:${SERIF};font-size:15px;line-height:1.5;color:${TEXT}">${escapeAll(c.summary)}</p>` : '';
  let body;
  if (c.kind === 'event') {
    const tile = dateTile(c.date, locale);
    const where = c.where ? ` · ${escapeAll(c.where)}` : '';
    body = '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>'
      + `<td width="64" valign="top" style="width:64px;padding:0 16px 0 0"><table role="presentation" width="64" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" bgcolor="${RED}" style="background:${RED};border-radius:6px;padding:8px 0;font-family:${SANS};color:#ffffff">`
      + `<div style="font-size:12px;font-weight:bold;letter-spacing:1px;line-height:1.2">${escapeAll(tile.month)}</div><div style="font-size:26px;font-weight:bold;line-height:1.1">${escapeAll(tile.day)}</div></td></tr></table></td>`
      + `<td valign="top"><p style="margin:0;font-family:${SERIF};font-size:18px;line-height:1.3;font-weight:bold;color:${TEXT}"><a href="${escapeAll(href)}" style="color:${TEXT};text-decoration:none">${title}</a></p>`
      + `<p style="margin:4px 0 0;font-family:${SANS};font-size:13px;line-height:1.4;color:${MUTED}">${escapeAll(eventWhen(c.date, locale, text))}${where}</p>${summary}`
      + `<div style="height:12px;line-height:12px;font-size:0">&nbsp;</div>${button(href, text.rsvp)}</td></tr></table>`;
  }
  else {
    const meta = [c.by ? `${text.by} ${c.by}` : '', postWhen(c.date, locale)].filter(Boolean).join(' · ');
    body = `<p style="margin:0;font-family:${SERIF};font-size:18px;line-height:1.3;font-weight:bold;color:${TEXT}"><a href="${escapeAll(href)}" style="color:${TEXT};text-decoration:none">${title}</a></p>`
      + (meta ? `<p style="margin:4px 0 0;font-family:${SANS};font-size:13px;line-height:1.4;color:${MUTED}">${escapeAll(meta)}</p>` : '')
      + summary + `<div style="height:12px;line-height:12px;font-size:0">&nbsp;</div>${button(href, text.read)}`;
  }
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid ${LINE};border-radius:6px;border-collapse:separate;margin:0 0 16px">`
    + picture + `<tr><td class="card-pad" style="padding:16px 20px 20px">${body}</td></tr></table>`;
}
function cardSection(cards, heading, site, locale, text) {
  if (!cards.length)
    return '';
  return `<tr><td class="px" style="padding:8px 32px 0"><p style="margin:0 0 12px;font-family:${SANS};font-size:12px;font-weight:bold;letter-spacing:1.5px;text-transform:uppercase;color:#836102">${escapeAll(heading)}</p>`
    + cards.map((c) => cardHtml(c, site, locale, text)).join('') + '</td></tr>';
}
function cardText(c, site, locale, text) {
  const when = c.kind === 'event' ? eventWhen(c.date, locale, text) + (c.where ? ` · ${c.where}` : '') : [c.by ? `${text.by} ${c.by}` : '', postWhen(c.date, locale)].filter(Boolean).join(' · ');
  return [`- ${c.title}`, when ? `  ${when}` : '', c.summary ? `  ${c.summary}` : '', `  ${c.kind === 'event' ? text.rsvp : text.read}: ${siteLink(site, c.link)}`].filter(Boolean).join('\n');
}
/**
 * The newsletter email (Joey 2026-11-16: the header band and the post and event cards). Built from tables with the styles
 * written on each element, which Gmail, Outlook and Apple Mail all keep, and 600px wide at most, so it fits a phone.
 * With pictures blocked it still reads: the logo's alt text shows in gold on the dark band, and cards keep their colour
 * band, title, date and button.
 */
function renderNewsletter(input) {
  const t = input.text ?? NEWSLETTER_TEXT_EN;
  const locale = input.locale ?? 'en-US';
  const site = (input.siteUrl ?? 'https://community.theindiefilmcollective.org').replace(/\/+$/, '');
  // The branded layout (email_template_v2): the same words and cards in the shared layout, with its dark-mode colours.
  if (input.v2) {
    const visitor = input.kind === 'visitor';
    const cards = (input.cards ?? []).slice(0, 6).map((c) => ({ kind: c.kind, title: c.title, date: c.date, where: c.where, by: c.by, summary: c.summary,
      image: c.image, href: siteLink(site, c.link), button: c.kind === 'event' ? t.rsvp : t.read }));
    const lang = /^[a-z]{2,3}$/.test(input.lang ?? '') ? input.lang : 'en';
    const intro = !visitor && Boolean(input.intro) ? [{ small: `${t.memberIntro} ${t.textUnsubscribe} ${input.unsubscribeUrl}` }] : [];
    const email = brandedEmail({ lang, siteUrl: site, logoUrl: input.logoUrl, subject: (input.isTest ? '[Test] ' : '') + input.subject, heading: input.subject.replace(/[\r\n]+/g, ' ').trim(),
      isTest: input.isTest, testNote: t.testCopy,
      blocks: [...intro, ...newsletterParagraphs(input.body).map((p) => ({ p })),
        { cards: { heading: t.posts, items: cards.filter((c) => c.kind === 'post') } }, { cards: { heading: t.events, items: cards.filter((c) => c.kind === 'event') } }],
      signature: input.signature ?? DEFAULT_SIGNATURE, area: input.area,
      footer: { note: visitor ? t.visitorFooter : t.memberFooter, unsubscribeUrl: input.unsubscribeUrl, settingsUrl: visitor ? `${site}/newsletter` : `${site}/settings#notifications` } });
    return email;
  }
  const logo = input.logoUrl ?? `${site}/email/ifc-logo.png`;
  const paras = newsletterParagraphs(input.body);
  const visitor = input.kind === 'visitor';
  const intro = !visitor && Boolean(input.intro);
  const cards = (input.cards ?? []).slice(0, 6);
  const posts = cards.filter((c) => c.kind === 'post');
  const events = cards.filter((c) => c.kind === 'event');
  const unsubscribe = escapeAll(input.unsubscribeUrl);
  const area = signatureAreaBlock({ ...(input.area ?? {}), lang: /^[a-z]{2,3}$/.test(input.lang ?? '') ? input.lang : 'en', reason: visitor ? t.visitorFooter : t.memberFooter,
    links: [...(visitor ? [] : [{ href: `${site}/settings#notifications`, label: layoutWords(input.lang).howOften }]), { href: input.unsubscribeUrl, label: t.unsubscribe }] });
  const subject = (input.isTest ? '[Test] ' : '') + input.subject.replace(/[\r\n]+/g, ' ').trim();
  const heading = escapeAll(subject.replace(/^\[Test\] /, ''));
  const html = [
    `<!doctype html><html lang="${escapeAll(/^[a-z]{2,3}$/.test(input.lang ?? '') ? input.lang : 'en')}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">`,
    '<meta name="x-apple-disable-message-reformatting"><meta name="color-scheme" content="light only">',
    `<title>${heading}</title>`,
    '<style>@media (max-width:480px){.px{padding-left:20px!important;padding-right:20px!important}.card-pad{padding:14px 16px 18px!important}}</style>',
    `</head><body style="margin:0;padding:0;background:${PAPER}">`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${PAPER}" style="background:${PAPER}"><tr><td align="center" style="padding:24px 12px">`,
    '<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="width:100%;max-width:600px;background:#ffffff;border-radius:8px;border-collapse:separate;overflow:hidden">',
    // The header band: the logo on near-black, with a gold rule under it.
    `<tr><td class="px" bgcolor="${INK}" style="background:${INK};padding:24px 32px;border-bottom:3px solid ${GOLD}">`,
    `<a href="${escapeAll(site)}" style="text-decoration:none"><img src="${escapeAll(logo)}" width="180" height="61" alt="${escapeAll(t.logoAlt)}" style="display:block;border:0;width:180px;height:auto;color:${GOLD};font-family:${SERIF};font-size:22px;font-weight:bold;line-height:1.2"></a>`,
    '</td></tr>',
    input.isTest ? `<tr><td class="px" style="padding:16px 32px 0;font-family:${SANS};font-size:13px;color:#836102">${escapeAll(t.testCopy)}</td></tr>` : '',
    intro ? `<tr><td class="px" style="padding:20px 32px 0"><p style="margin:0;padding:10px 12px;background:${PAPER};border-radius:6px;font-family:${SANS};font-size:13px;line-height:1.5;color:${MUTED}">${escapeAll(t.memberIntro)} <a href="${unsubscribe}" style="color:${MUTED}">${escapeAll(t.introUnsubscribe)}</a> ${escapeAll(t.introTail)}</p></td></tr>` : '',
    `<tr><td class="px" style="padding:28px 32px 8px"><h1 style="margin:0 0 20px;font-family:${SERIF};font-size:26px;line-height:1.25;color:${TEXT}">${heading}</h1>`,
    ...paras.map((p) => `<p style="margin:0 0 16px;font-family:${SERIF};font-size:16px;line-height:1.6;color:${TEXT}">${p.split('\n').map(linkifyLine).join('<br>')}</p>`),
    '</td></tr>',
    cardSection(posts, t.posts, site, locale, t),
    cardSection(events, t.events, site, locale, t),
    // The sign-up email's signature area (EM-SIG-001), with this email's unsubscribe link in its footer, as before.
    '<tr><td style="padding:0 0 8px"></td></tr></table>',
    area.html,
    '</td></tr></table></body></html>',
  ].join('');
  const cardBlock = (list, heading) => (list.length ? `\n\n${heading}\n${list.map((c) => cardText(c, site, locale, t)).join('\n\n')}` : '');
  const text = [input.isTest ? `${t.testCopy}\n` : '',
    intro ? `${t.memberIntro} ${t.textUnsubscribe} ${input.unsubscribeUrl}\n\n` : '',
    paras.join('\n\n'), cardBlock(posts, t.posts), cardBlock(events, t.events), '\n\n',
    area.text].join('');
  return { subject, html, text };
}
/**
 * The List-Unsubscribe headers: the one-click https address (an answer to a POST, as Gmail and Yahoo send it) when
 * there is one, then the page address. Without a one-click address, only the page.
 */
function unsubscribeHeaders(pageUrl, oneClickUrl) {
  return oneClickUrl
    ? { 'List-Unsubscribe': `<${oneClickUrl}>, <${pageUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' }
    : { 'List-Unsubscribe': `<${pageUrl}>` };
}
/** After this many refused addresses in a row, a run stops and keeps the rest queued: something bigger is wrong. */
const MAX_FAILURES_IN_A_ROW = 5;
const NEWSLETTER_TEXT = {
  es: {
    logoAlt: 'Indie Film Collective',
    testCopy: 'Copia de prueba: solo tú la recibiste.',
    memberIntro: 'Recibes esto porque eres miembro del Indie Film Collective. Llega de vez en cuando y puedes desactivarlo cuando quieras.',
    introUnsubscribe: 'Darte de baja',
    introTail: 'con un clic, o en tu configuración.',
    posts: 'De la comunidad',
    events: 'Próximamente',
    read: 'Leer',
    rsvp: 'Confirmar asistencia',
    by: 'Por',
    memberFooter: 'Recibes esto como miembro del Indie Film Collective.',
    visitorFooter: 'Recibes esto porque te suscribiste al boletín del Indie Film Collective.',
    unsubscribe: 'Darte de baja',
    inOneClick: 'con un clic.',
    settingsTail: 'con un clic, o desactívalo cuando quieras en tu configuración.',
    textUnsubscribe: 'Date de baja con un clic:',
    textSettings: 'Desactívalo cuando quieras en tu configuración, o date de baja con un clic:',
    timeZoneLabel: 'hora de Nueva York',
    textUnsubscribeLabel: 'Darte de baja:',
  },
  fr: {
    logoAlt: 'Indie Film Collective',
    testCopy: 'Copie de test : vous seul l’avez reçue.',
    memberIntro: 'Vous recevez ceci parce que vous êtes membre de l’Indie Film Collective. Elle arrive de temps en temps, et vous pouvez la désactiver à tout moment.',
    introUnsubscribe: 'Se désinscrire',
    introTail: 'en un clic, ou dans vos paramètres.',
    posts: 'De la communauté',
    events: 'À venir',
    read: 'Lire',
    rsvp: 'Répondre',
    by: 'Par',
    memberFooter: 'Vous recevez ceci en tant que membre de l’Indie Film Collective.',
    visitorFooter: 'Vous recevez ceci parce que vous vous êtes inscrit à la newsletter de l’Indie Film Collective.',
    unsubscribe: 'Se désinscrire',
    inOneClick: 'en un clic.',
    settingsTail: 'en un clic, ou désactivez-la à tout moment dans vos paramètres.',
    textUnsubscribe: 'Se désinscrire en un clic :',
    textSettings: 'Désactivez-la à tout moment dans vos paramètres, ou désinscrivez-vous en un clic :',
    timeZoneLabel: 'heure de New York',
    textUnsubscribeLabel: 'Se désinscrire :',
  },
  pt: {
    logoAlt: 'Indie Film Collective',
    testCopy: 'Cópia de teste: só você recebeu esta.',
    memberIntro: 'Você está recebendo isto porque é membro do Indie Film Collective. Chega de vez em quando, e você pode desativar quando quiser.',
    introUnsubscribe: 'Cancelar inscrição',
    introTail: 'com um clique, ou nas suas configurações.',
    posts: 'Da comunidade',
    events: 'Em breve',
    read: 'Ler',
    rsvp: 'Confirmar presença',
    by: 'Por',
    memberFooter: 'Você recebe isto como membro do Indie Film Collective.',
    visitorFooter: 'Você recebe isto porque se inscreveu na newsletter do Indie Film Collective.',
    unsubscribe: 'Cancelar inscrição',
    inOneClick: 'com um clique.',
    settingsTail: 'com um clique, ou desative quando quiser nas suas configurações.',
    textUnsubscribe: 'Cancele a inscrição com um clique:',
    textSettings: 'Desative quando quiser nas suas configurações, ou cancele a inscrição com um clique:',
    timeZoneLabel: 'horário de Nova York',
    textUnsubscribeLabel: 'Cancelar inscrição:',
  },
};
const LOCALE = { en: 'en-US', es: 'es', fr: 'fr-FR', pt: 'pt-BR' };
/** The newsletter's words, date locale and html lang for a recipient's language (anything unknown: English). */
function newsletterWords(lang) {
  const l = emailLang(lang);
  return { text: l === 'en' ? NEWSLETTER_TEXT_EN : NEWSLETTER_TEXT[l], locale: LOCALE[l], lang: l };
}

// send-emails: the email outbox ---------------------------------------------------------------------------------------

// MODULE_EMAIL_TEMPLATE: an email a kit module drew itself (src/moduleEmail.js), sent as it is while its switches are on.
const ALL_TEMPLATES = [...EMAIL_TEMPLATES, ...MEMBERSHIP_EMAIL_TEMPLATES, ...OPERATIONS_EMAIL_TEMPLATES, ...COMMUNITY_EMAIL_TEMPLATES, ...GUIDE_EMAIL_TEMPLATES, MODULE_EMAIL_TEMPLATE];
/**
 * Which sender each email comes from (src/email.js). Member updates come from UPDATES_SENDER_EMAIL (hello@), with
 * Reply-To to it: the weekly summary, the emails about who reached out, the Community Guide's emails, a kit module's own
 * emails (src/moduleEmail.js) and the newsletter (runNewsletter). Everything else
 * is account email from BREVO_SENDER_EMAIL (support@): the Lab's application notices, trial and payment notices,
 * invites, support and bug-report mail to the team, the health alert, onboarding invites and sign-in codes.
 */
export const UPDATE_TEMPLATES = [...COMMUNITY_EMAIL_TEMPLATES, ...GUIDE_EMAIL_TEMPLATES, MODULE_EMAIL_TEMPLATE];
export const streamOf = (template) => (UPDATE_TEMPLATES.includes(template) ? 'updates' : 'account');

/** send-emails addressFor: the member's sign-in email, unless the account is deleted or an AI account. */
async function addressFor(env, profileId) {
  const p = await env.DB.prepare('select email, deleted_at, is_ai from profiles where id = ?1').bind(profileId).first();
  if (!p || p.deleted_at || p.is_ai === 1) return null;
  return typeof p.email === 'string' && p.email.trim() !== '' ? p.email.trim() : null;
}

/** private.email_in_member_language, at send time: the member's language while the Languages module is on. */
async function withMemberLanguage(env, profileId, data) {
  if (Object.prototype.hasOwnProperty.call(data, 'lang')) return data;
  const lang = (await env.DB.prepare('select language from account_settings where profile_id = ?1').bind(profileId).first())?.language ?? null;
  return lang && lang !== 'en' && (await moduleOn(env, 'languages')) ? { ...data, lang } : data;
}

/** send-emails prepare: what's made at send time. Null cancels the email. */
async function prepareEmail(env, row, data, site, to = null) {
  // A kit module's own email: only while every switch it names is on and the person still wants it (src/moduleEmail.js).
  if (row.template === MODULE_EMAIL_TEMPLATE) return prepareModuleEmail(env, data, row.profile_id, to);
  if (row.template === NOTICE_TEMPLATE) return prepareNoticeEmail(env, row, data, { site, api: publicUrl(env) });
  // A guide email's one-click unsubscribe link is made now; opening it only turns guide emails off.
  if (row.template.startsWith('guide_')) {
    const token = await issueGuideUnsubscribe(env, row.profile_id);
    return token ? { ...data, unsubscribeUrl: `${site}/unsubscribe?token=${encodeURIComponent(String(token))}` } : null;
  }
  // member_actions: the suspension email's appeal link, a one-time token made now; only its hash is stored (memberActions.js).
  if (row.template === 'member_suspended' && data.sanctionId) {
    const appealUrl = await issueAppealLink(env, data.sanctionId, site);
    return appealUrl ? { ...data, appealUrl } : data;
  }
  // The level's name as the Super Admin words it (member_levels_editor); the built-in one while that is off or empty.
  if (row.template === 'trial_ending') {
    const levelName = await editedLevelName(env, String(data.tier ?? ''));
    return levelName ? { ...data, levelName } : data;
  }
  if (row.template !== 'member_invite') return data;
  // Added by the Super Admin on Cloudflare: they sign in with a code emailed to this address. No link to make.
  if (data.signInWith === 'email_code') return { ...data, inviteUrl: `${site}/sign-in` };
  // A one-time link, made for this email only; only its hash is stored.
  const code = await issueMemberInviteToken(env, row.profile_id);
  return code ? { ...data, inviteUrl: `${site}/accept-invite?code=${encodeURIComponent(String(code))}` } : null;
}

/** How long a run that never finished keeps an email from the next run (the newsletter's 15 minutes). */
export const OUTBOX_HELD_MS = 15 * 60e3;
/** Whether this run may send this email: true for one run only. */
const takeEmail = async (env, id) => (await env.DB.prepare("update email_outbox set sent_at = ?2 where id = ?1 and status = 'queued' and (sent_at is null or sent_at < ?3)")
  .bind(id, nowIso(), ago(OUTBOX_HELD_MS)).run()).meta.changes === 1;
/** What an email that could not be made says in last_error, and how old one must be before it is given up as failed. */
const NOT_MADE = 'This email could not be made.';
export const OUTBOX_NOT_MADE_MS = 12 * 3600e3;

/**
 * The send-emails function: up to 50 waiting emails, oldest first. Each is rendered in the member's language and sent
 * through Brevo; sent ones are marked sent, an email to someone with no address (a deleted or AI account) or with nothing
 * left to send (an invite already used or cancelled) is cancelled, and an email Brevo refuses is marked failed. When
 * Brevo can't take emails right now (a wrong key, a full day, Brevo down) the run stops and the rest stay waiting, as
 * they do after five refusals in a row. Answers { status, body }; the body is send-emails' { sent, results }.
 *
 * Two runs can overlap (a slow minute, or the Super Admin's "send now"), so each email is taken before anything is made for
 * it: takeEmail writes the time in sent_at, which a waiting email doesn't use, and only one run can. The other passes it by.
 * An email put back to wait is let go at once; one whose run died is free again after OUTBOX_HELD_MS, as in the newsletter.
 *
 * One email that can't be made (its data is broken, or the database didn't answer while it was prepared) never stops the
 * ones behind it. It stays taken, so it is tried again after OUTBOX_HELD_MS and is not in the way until then. When it is
 * older than OUTBOX_NOT_MADE_MS and could not be made the last time either, it is marked failed, which site health counts.
 * So a mistake of ours that breaks many emails for an hour loses none of them.
 */
export async function runEmailOutbox(env) {
  const cfg = brevoConfig(env);
  if (!cfg && !fallbackReady(env)) {
    const waiting = (await env.DB.prepare("select count(*) as n from email_outbox where status = 'queued'").first())?.n ?? 0;
    return { status: 503, body: { error: BREVO_NOT_CONNECTED, connected: false, waiting } };
  }
  const site = siteUrl(env);
  // A kit module's own emails (src/moduleEmail.js) go after the others and keep ROOM_KEPT of Brevo's day for sign-in
  // codes: above it through Brevo, at or below it through a fallback when one is ready, otherwise not today (left out of
  // this run, so they never hold up the emails behind them).
  let kept = await roomBeforeReserve(env);
  const modulesNow = kept > ROOM_KEPT || fallbackReady(env);
  const rows = (await env.DB.prepare(`select id, template, profile_id, data, status, created_at, last_error from email_outbox where status = 'queued'
    and (sent_at is null or sent_at < ?1) and (?2 = 1 or template <> ?3) order by (template = ?3), id limit 50`)
    .bind(ago(OUTBOX_HELD_MS), modulesNow ? 1 : 0, MODULE_EMAIL_TEMPLATE).all()).results;
  const results = [];
  const v2 = await emailTemplateV2On(env); // the branded layout (email_template_v2), read once per run
  const signature = v2 ? await emailSignature(env) : null;
  let room = await brevoRoom(env);
  let inARow = 0;
  let stopped = null;
  const mark = (sql, ...binds) => env.DB.prepare(sql).bind(...binds).run();
  for (const row of rows) {
    if (stopped) break;
    // Brevo's day is full: with a fallback ready, the rest go through it; otherwise they wait for tomorrow.
    if (room <= 0 && !fallbackReady(env)) { stopped = 'Today’s 300 emails through Brevo are used up, so the rest wait for tomorrow.'; break; }
    if (!(await takeEmail(env, row.id))) continue;
    if (!ALL_TEMPLATES.includes(row.template)) {
      await mark("update email_outbox set status = 'failed', sent_at = null, last_error = ?2 where id = ?1 and status = 'queued'", row.id, 'Unknown email template.');
      results.push({ id: row.id, outcome: 'failed', error: 'Unknown email template.' });
      continue;
    }
    const stored = parse(row.data);
    let to; let data; let email;
    try {
      // The address is a database read too: if it fails, this email waits like one that can't be made (NOTICE-003).
      to = await addressFor(env, row.profile_id);
      if (to) data = await prepareEmail(env, row, await withMemberLanguage(env, row.profile_id, stored && typeof stored === 'object' ? stored : {}), site, to);
      if (data) email = renderEmail(row.template, data, { siteUrl: site, v2, signature, area: signatureAreaOptions(env) });
    }
    catch (e) {
      // It never holds up the others. One about who reached out is dropped at once, and its news waits four hours.
      const notice = row.template === NOTICE_TEMPLATE;
      console.error('email not made', row.id, row.template, e?.message);
      if (!notice && !(row.last_error === NOT_MADE && row.created_at < ago(OUTBOX_NOT_MADE_MS))) {
        // sent_at stays: this run still holds it, so it is out of the way until OUTBOX_HELD_MS has passed.
        await mark("update email_outbox set last_error = ?2, attempts = attempts + 1 where id = ?1 and status = 'queued'", row.id, NOT_MADE);
        results.push({ id: row.id, outcome: 'waiting', error: NOT_MADE });
        continue;
      }
      if (notice) await dropNoticeEmail(env, stored);
      await mark("update email_outbox set status = 'failed', sent_at = null, last_error = ?2, attempts = attempts + 1 where id = ?1 and status = 'queued'", row.id, NOT_MADE);
      results.push({ id: row.id, outcome: 'failed', error: NOT_MADE });
      continue;
    }
    if (!to) {
      await mark("update email_outbox set status = 'cancelled', sent_at = null, last_error = ?2 where id = ?1 and status = 'queued'", row.id, 'No address for this member.');
      results.push({ id: row.id, outcome: 'cancelled', error: 'No address for this member.' });
      continue;
    }
    if (!data) {
      const why = row.template === MODULE_EMAIL_TEMPLATE ? 'Its switch was turned off, or the person no longer gets these emails, so it wasn’t sent.' : 'Nothing to send any more (the invite was used or cancelled).';
      await mark("update email_outbox set status = 'cancelled', sent_at = null, last_error = ?2 where id = ?1 and status = 'queued'", row.id, why);
      results.push({ id: row.id, outcome: 'cancelled', error: why });
      continue;
    }
    // A kit module's own email keeps ROOM_KEPT of Brevo's day for sign-in codes: a fallback, or it waits for tomorrow.
    const keepForCodes = row.template === MODULE_EMAIL_TEMPLATE && kept <= ROOM_KEPT;
    if (keepForCodes && !fallbackReady(env)) {
      await mark("update email_outbox set sent_at = null where id = ?1 and status = 'queued'", row.id);
      results.push({ id: row.id, outcome: 'waiting', error: 'Today’s remaining emails are kept for sign-in codes.' });
      continue;
    }
    // Brevo first, then the fallbacks in EMAIL_FALLBACK (src/email.js). The provider is kept in
    // provider_message_id: Resend's ids start with "resend:", Cloudflare's with "cloudflare:".
    const r = await sendTransactionalEmail(env, { kind: row.template, stream: streamOf(row.template), to: { email: to }, subject: email.subject, html: email.html, text: email.text,
      headers: email.headers ?? (email.listUnsubscribe ? { 'List-Unsubscribe': `<${email.listUnsubscribe}>` } : null),
      tags: [row.template, ...(row.template === MODULE_EMAIL_TEMPLATE && typeof data.tag === 'string' ? [data.tag] : [])] }, { skipBrevo: !cfg || room <= 0 || keepForCodes });
    if (r.outcome === 'not_configured') r.outcome = 'retry';
    if (r.outcome === 'sent') {
      await mark("update email_outbox set status = 'sent', sent_at = ?2, provider_message_id = ?3, attempts = attempts + 1, last_error = null where id = ?1 and status = 'queued'",
        row.id, nowIso(), storedMessageId(r));
      results.push({ id: row.id, outcome: 'sent', provider: r.provider, providerId: r.messageId });
      if (r.provider === 'brevo') { room -= 1; kept -= 1; }
      inARow = 0;
    } else if (r.outcome === 'failed') {
      await mark("update email_outbox set status = 'failed', sent_at = null, last_error = ?2, attempts = attempts + 1 where id = ?1 and status = 'queued'", row.id, r.error.slice(0, 500));
      results.push({ id: row.id, outcome: 'failed', error: r.error.slice(0, 500) });
      inARow += 1;
      if (inARow >= MAX_FAILURES_IN_A_ROW) stopped = `${inARow} emails in a row were refused, so the rest wait. Last answer: ${r.error}`.slice(0, 300);
    } else {
      // Brevo can't take emails right now: this one waits for the next run, and so do the rest.
      await mark("update email_outbox set sent_at = null, last_error = ?2, attempts = attempts + 1 where id = ?1 and status = 'queued'", row.id, r.error.slice(0, 500));
      results.push({ id: row.id, outcome: 'waiting', error: r.error });
      stopped = r.error;
    }
  }
  return { status: 200, body: { sent: results.filter((r) => r.outcome === 'sent').length, results, stopped } };
}

/**
 * member_actions' goodbye email (member_deleted), sent at once rather than queued: the account's address is erased right
 * after, and send-emails cancels email to deleted accounts. Only called once the owner approved its text. Never throws.
 */
export async function sendMemberActionEmailNow(env, template, profileId, data = {}) {
  const p = await env.DB.prepare('select email, display_name, deleted_at, is_ai from profiles where id = ?1').bind(profileId).first();
  if (!p || p.deleted_at || p.is_ai === 1 || !p.email || !MEMBERSHIP_EMAIL_TEMPLATES.includes(template)) return { outcome: 'skipped' };
  const site = siteUrl(env);
  const v2 = await emailTemplateV2On(env);
  const firstName = String(p.display_name ?? '').trim().split(/\s+/)[0] || 'there';
  const full = await withMemberLanguage(env, profileId, { firstName, ...data });
  const email = renderEmail(template, full, { siteUrl: site, v2, signature: v2 ? await emailSignature(env) : null, area: signatureAreaOptions(env) });
  return sendTransactionalEmail(env, { kind: template, stream: streamOf(template), to: { email: p.email }, subject: email.subject, html: email.html, text: email.text, tags: [template] });
}

// send-newsletter -------------------------------------------------------------------------------------------------------

/** private.newsletter_audience, for one member. */
const inNewsletterAudience = async (env, id) => Boolean(await env.DB.prepare(`select 1 from profiles p left join account_settings s on s.profile_id = p.id
  where p.id = ?1 and coalesce(s.newsletter_opt_in, 1) = 1 and p.deleted_at is null and p.trashed_at is null and p.is_ai = 0 and p.is_demo = 0`).bind(id).first());
/** private.newsletter_member_with_email */
const memberWithEmail = async (env, email) => (await env.DB.prepare('select id from profiles where lower(email) = lower(?1) and deleted_at is null order by created_at limit 1')
  .bind(btrim(String(email ?? ''))).first())?.id ?? null;
/** sha256(convert_to(text, 'UTF8')), as the bytes D1 keeps in its blob columns (outreach.js reads them the same way). */
const sha256 = async (text) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
/** private.newsletter_email_hash */
const newsletterEmailHash = (email) => sha256('ifc-newsletter:' + btrim(String(email ?? '')).toLowerCase());

/** private.newsletter_finish_issues */
const finishIssuesStatement = (env) => env.DB.prepare(`update newsletter_issues set status = 'sent', finished_at = ?1, updated_at = ?1
  where status = 'sending' and not exists (select 1 from newsletter_deliveries d where d.issue_id = newsletter_issues.id and d.is_test = 0 and d.status in ('queued', 'sending'))`).bind(nowIso());

/**
 * public.newsletter_claim_batch: at most the room left today (the daily cap less today's sends, and Brevo's own room),
 * tests first. Someone who has left, gone to the trash or said no since the send is skipped. Each claimed email gets a
 * one-time unsubscribe token (only its hash is kept) and is marked sending.
 */
export async function claimNewsletterBatch(env, maxRows = 50) {
  if (!(await serviceModuleOn(env, 'newsletter'))) return { rows: [], reason: 'off' };
  await env.DB.batch([
    env.DB.prepare("update newsletter_deliveries set status = 'queued', claimed_at = null where status = 'sending' and claimed_at < ?1").bind(ago(15 * 60e3)),
    // private.newsletter_prune_visitors
    env.DB.prepare(`delete from newsletter_subscribers where confirmed_at is null and consented_at < ?1
      and not exists (select 1 from newsletter_deliveries d where d.subscriber_id = newsletter_subscribers.id and d.status = 'sending')`).bind(ago(7 * DAY)),
  ]);
  const cap = (await env.DB.prepare('select newsletter_daily_cap as v from service_settings order by id desc limit 1').first())?.v ?? 280;
  const sentToday = (await env.DB.prepare('select sent from newsletter_daily where day = ?1').bind(nyToday()).first())?.sent ?? 0;
  const sending = (await env.DB.prepare("select count(*) as n from newsletter_deliveries where status = 'sending'").first())?.n ?? 0;
  let room = Math.min(cap - sentToday, await brevoRoom(env)) - sending;
  room = Math.min(Math.max(room, 0), Math.max(Number(maxRows ?? 50) || 0, 0), 200);
  if (room === 0) return { rows: [], reason: 'daily_cap' };
  const candidates = (await env.DB.prepare(`select d.id, d.issue_id, d.profile_id, d.subscriber_id, d.is_test, i.subject, i.body, p.display_name, s.email as visitor_email
    from newsletter_deliveries d join newsletter_issues i on i.id = d.issue_id
      left join profiles p on p.id = d.profile_id left join newsletter_subscribers s on s.id = d.subscriber_id
    where d.status = 'queued' and (d.is_test = 1 or i.status = 'sending')
    order by d.is_test desc, d.id limit ?1`).bind(room).all()).results;
  const out = [];
  for (const r of candidates) {
    if (r.is_test !== 1) {
      const gone = r.profile_id !== null
        ? !(await inNewsletterAudience(env, r.profile_id))
        : r.subscriber_id !== null && (!(await env.DB.prepare('select 1 from newsletter_subscribers where id = ?1 and confirmed_at is not null').bind(r.subscriber_id).first())
          || (await memberWithEmail(env, r.visitor_email)) !== null);
      if (gone) {
        await env.DB.prepare("update newsletter_deliveries set status = 'skipped' where id = ?1 and status = 'queued'").bind(r.id).run();
        continue;
      }
    }
    const token = crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '');
    const firstOne = r.profile_id !== null
      && !(await env.DB.prepare("select 1 from newsletter_deliveries x where x.profile_id = ?1 and x.is_test = 0 and x.status = 'sent'").bind(r.profile_id).first());
    const now = nowIso();
    // Marked sending only while it is still waiting; the token is kept only when that mark was made.
    const [claimed] = await env.DB.batch([
      env.DB.prepare("update newsletter_deliveries set status = 'sending', claimed_at = ?2 where id = ?1 and status = 'queued'").bind(r.id, now),
      r.profile_id !== null
        ? env.DB.prepare('insert into newsletter_unsubscribes (token_hash, profile_id, created_at) select ?1, ?2, ?3 where changes() = 1').bind(await sha256(token), r.profile_id, now)
        : env.DB.prepare('insert into newsletter_unsubscribes (token_hash, email_hash, created_at) select ?1, ?2, ?3 where changes() = 1').bind(await sha256(token), await newsletterEmailHash(r.visitor_email), now),
    ]);
    if (!claimed.meta.changes) continue;
    out.push({ id: r.id, issueId: r.issue_id, profileId: r.profile_id, isTest: r.is_test === 1, kind: r.profile_id !== null ? 'member' : 'visitor',
      email: r.visitor_email ?? null, intro: firstOne, subject: r.subject, body: r.body, name: r.display_name ?? null, unsubscribeToken: token });
  }
  await finishIssuesStatement(env).run();
  return { rows: out, reason: out.length === 0 ? 'empty' : null };
}

/** public.newsletter_mark: sent, retry (back in the queue) or failed; only while the email is still marked sending. */
export async function markNewsletterDelivery(env, delivery, outcome, { messageId = null, error = null } = {}) {
  const d = await env.DB.prepare('select id, issue_id, is_test, status from newsletter_deliveries where id = ?1').bind(delivery).first();
  if (!d || d.status !== 'sending') return;
  const now = nowIso();
  const out = [];
  if (outcome === 'sent') {
    out.push(env.DB.prepare("update newsletter_deliveries set status = 'sent', sent_at = ?2, provider_message_id = ?3, last_error = null where id = ?1")
      .bind(d.id, now, messageId === null ? null : left(messageId, 200)),
    env.DB.prepare('insert into newsletter_daily (day, sent) values (?1, 1) on conflict (day) do update set sent = newsletter_daily.sent + 1').bind(nyToday()));
    if (d.is_test !== 1) out.push(env.DB.prepare('update newsletter_issues set sent = sent + 1 where id = ?1').bind(d.issue_id));
  } else if (outcome === 'retry') {
    out.push(env.DB.prepare("update newsletter_deliveries set status = 'queued', claimed_at = null, last_error = ?2 where id = ?1").bind(d.id, error === null ? null : left(error, 300)));
  } else {
    out.push(env.DB.prepare("update newsletter_deliveries set status = 'failed', last_error = ?2 where id = ?1").bind(d.id, left(error ?? 'Brevo refused it', 300)));
    if (d.is_test !== 1) out.push(env.DB.prepare('update newsletter_issues set failed = failed + 1 where id = ?1').bind(d.issue_id));
  }
  out.push(finishIssuesStatement(env));
  await env.DB.batch(out);
}

// The newsletter's post and event cards, read again at send time: private.newsletter_post_card, newsletter_event_card and
// newsletter_card_now, the same as outreach.js has them (not exported there).
const plainText = (t) => btrim(String(t ?? '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_#>`~|]+/g, ''));
const imageOf = (pic) => {
  const src = pic && typeof pic === 'object' ? pic.src : null;
  return typeof src === 'string' && /^https:\/\/[A-Za-z0-9.-]+\/[A-Za-z0-9._~%/+-]*\.(jpe?g|png|webp|gif)$/.test(src) ? src : null;
};
const colourOf = (pic) => {
  const c = pic && typeof pic === 'object' ? pic.from : null;
  return typeof c === 'string' && /^#[0-9A-Fa-f]{6}$/.test(c) ? c : null;
};
async function postCard(env, id) {
  if (typeof id !== 'string' || !id) return null;
  const p = await env.DB.prepare(`select p.id, p.body, p.media, p.created_at, a.display_name, a.is_ai
    from posts p join profiles a on a.id = p.author_id left join spaces s on s.id = p.space_id
    where p.id = ?1 and p.visibility = 'public' and p.hidden_at is null and p.trashed_at is null and a.deleted_at is null and a.is_demo = 0
      and a.trashed_at is null and (p.space_id is null or s.trashed_at is null)
      and (p.space_id is null or (s.id is not null and s.trashed_at is null and s.visibility = 'public'
        and coalesce((select m.enabled from space_modules m where m.space_id = p.space_id and m.module_id = 'activity'), 1) = 1))`).bind(id).first();
  if (!p) return null;
  const text = plainText(p.body);
  const first = text.split('\n')[0];
  const rest = [...text].slice(chars(first)).join('');
  const media = parse(p.media);
  return {
    kind: 'post', id: p.id,
    title: left(first !== '' ? first : 'A post from ' + p.display_name, 90),
    summary: left(btrim(rest.replace(/\s+/g, ' ')), 160) || null,
    by: p.display_name + (p.is_ai === 1 ? ' (AI)' : ''),
    date: p.created_at,
    image: media?.kind === 'image' ? imageOf(media.still) : null,
    colour: media?.kind === 'image' || media?.kind === 'video' ? colourOf(media.still) : null,
    link: '/posts/' + p.id,
  };
}
async function eventCard(env, id) {
  if (typeof id !== 'string' || !id) return null;
  const e = await env.DB.prepare(`select e.id, e.title, e.summary, e.location, e.starts_at, e.image, e.banner
    from events e left join spaces s on s.id = e.space_id
    where e.id = ?1 and e.approval = 'approved' and e.status <> 'cancelled' and e.starts_at > ?2 and e.trashed_at is null and e.is_demo = 0
      and (e.space_id is null or (s.visibility = 'public' and s.trashed_at is null
        and coalesce((select m.enabled from space_modules m where m.space_id = e.space_id and m.module_id = 'events'), 1) = 1))
      and (coalesce((select enabled from community_modules where id = 'challenges'), 0) = 1
        or not exists (select 1 from challenges c where e.id in (c.kickoff_event_id, c.screening_event_id)))`).bind(id, nowIso()).first();
  if (!e) return null;
  const image = parse(e.image);
  const banner = parse(e.banner);
  return {
    kind: 'event', id: e.id, title: e.title, summary: e.summary, where: e.location, date: e.starts_at,
    image: imageOf(image) ?? imageOf(banner), colour: colourOf(image) ?? colourOf(banner), link: '/events/' + e.id,
  };
}
const cardNow = (env, card) => {
  const id = card?.id === undefined || card?.id === null ? null : String(card.id);
  return card?.kind === 'post' ? postCard(env, id) : card?.kind === 'event' ? eventCard(env, id) : null;
};

/** public.newsletter_issue_cards: each issue's picked cards that are still public, read again now, in their order. */
export async function newsletterIssueCards(env, issueIds) {
  const out = {};
  for (const id of issueIds) {
    const row = await env.DB.prepare('select cards from newsletter_issues where id = ?1').bind(id).first();
    if (!row) continue;
    const cards = parse(row.cards);
    const now = [];
    for (const c of Array.isArray(cards) ? cards : []) {
      const fresh = await cardNow(env, c);
      if (fresh) now.push(c);
    }
    out[id] = now;
  }
  return out;
}

const ONE_CLICK = /^https:\/\/[A-Za-z0-9.-]+\/[A-Za-z0-9/_-]*$/;

/**
 * The send-newsletter function: claims up to 40 emails, renders each in the reader's language (a member's choice in
 * Settings, a visitor's from the page they signed up on) with the issue's posts and events, sends it through Brevo with
 * the List-Unsubscribe headers, and marks it. Never sends an issue without the cards it was meant to carry: if they
 * can't be read, the run waits. unsubscribeEndpoint: the one-click address (this data service's /newsletter/one-click
 * unless another is given). Answers { status, body }.
 */
export async function runNewsletter(env, { unsubscribeEndpoint } = {}) {
  const cfg = brevoConfig(env);
  if (!cfg) return { status: 503, body: { error: BREVO_NOT_CONNECTED, connected: false } };
  const own = publicUrl(env);
  const endpoint = typeof unsubscribeEndpoint === 'string' ? unsubscribeEndpoint : own ? `${own}/newsletter/one-click` : null;
  const oneClick = endpoint && ONE_CLICK.test(endpoint) ? endpoint : null;
  const site = siteUrl(env);
  const v2 = await emailTemplateV2On(env); // the branded layout (email_template_v2)
  const signature = v2 ? await emailSignature(env) : null;
  const claim = await claimNewsletterBatch(env, 40);
  const rows = claim.rows;
  let cardsOf = {};
  let stopped = null;
  try {
    cardsOf = await newsletterIssueCards(env, [...new Set(rows.map((r) => r.issueId))]);
  } catch (e) {
    stopped = `The newsletter's posts and events couldn't be read, so the emails wait for the next run. ${e.message}`.slice(0, 300);
  }
  // Each reader's language: a member's choice in Settings, a visitor's from the page they signed up on.
  const langOf = new Map();
  for (const id of new Set(rows.filter((r) => r.kind !== 'visitor' && r.profileId).map((r) => r.profileId))) {
    const l = (await env.DB.prepare('select language from account_settings where profile_id = ?1').bind(id).first())?.language;
    if (l) langOf.set(`m:${id}`, l);
  }
  for (const email of new Set(rows.filter((r) => r.kind === 'visitor' && r.email).map((r) => r.email.toLowerCase()))) {
    const l = (await env.DB.prepare('select lang from newsletter_subscribers where lower(email) = ?1').bind(email).first())?.lang;
    if (l) langOf.set(`v:${email}`, l);
  }
  let sent = 0; let failed = 0; let inARow = 0;
  for (const row of rows) {
    if (stopped) { await markNewsletterDelivery(env, row.id, 'retry', { error: stopped }); continue; }
    // A visitor's email comes with the row; a member's from their sign-in.
    const email = row.kind === 'visitor' ? row.email
      : row.profileId ? (await env.DB.prepare('select email from profiles where id = ?1').bind(row.profileId).first())?.email ?? null : null;
    if (!email) { await markNewsletterDelivery(env, row.id, 'failed', { error: 'No email address on the account' }); failed++; continue; }
    const unsubscribeUrl = `${site}/newsletter/unsubscribe?token=${encodeURIComponent(row.unsubscribeToken)}`;
    const words = newsletterWords(row.kind === 'visitor' ? langOf.get(`v:${email.toLowerCase()}`) : langOf.get(`m:${row.profileId}`));
    const message = renderNewsletter({ v2, signature, area: signatureAreaOptions(env), subject: row.subject, body: row.body, name: row.name, unsubscribeUrl, isTest: row.isTest, kind: row.kind === 'visitor' ? 'visitor' : 'member',
      intro: Boolean(row.intro), cards: cardsOf[row.issueId] ?? [], siteUrl: site, text: words.text, locale: words.locale, lang: words.lang });
    const oneClickUrl = oneClick ? `${oneClick}?token=${encodeURIComponent(row.unsubscribeToken)}` : null;
    const r = await brevoSendUpdate(env, cfg, { email, name: row.kind === 'visitor' ? null : row.name }, message,
      { headers: unsubscribeHeaders(unsubscribeUrl, oneClickUrl), tags: ['newsletter'] });
    if (r.outcome === 'sent') { await markNewsletterDelivery(env, row.id, 'sent', { messageId: r.messageId }); sent++; inARow = 0; }
    else {
      await markNewsletterDelivery(env, row.id, r.outcome, { error: r.error });
      if (r.outcome === 'failed') { failed++; inARow++; }
      if (r.stop) stopped = r.error;
      else if (inARow >= MAX_FAILURES_IN_A_ROW) stopped = `${inARow} emails in a row were refused, so the rest wait. Last answer: ${r.error}`.slice(0, 300);
    }
  }
  return { status: 200, body: { claimed: rows.length, sent, failed, stopped, reason: claim.reason ?? null } };
}

// send-push -------------------------------------------------------------------------------------------------------------

/**
 * public.push_claim_batch: pushes stuck sending for 10 minutes go back in the queue, pushes older than a day are
 * skipped, and members who turned push off or left since are skipped. The rest are marked sending (one more attempt).
 */
export async function claimPushBatch(env, maxRows = 100) {
  if (!(await serviceModuleOn(env, 'push_notifications'))) return { rows: [], reason: 'off' };
  await env.DB.batch([
    env.DB.prepare("update push_outbox set status = 'queued', claimed_at = null where status = 'sending' and claimed_at < ?1").bind(ago(10 * 60e3)),
    env.DB.prepare("update push_outbox set status = 'skipped', last_error = 'Too old to send' where status = 'queued' and created_at < ?1").bind(ago(DAY)),
  ]);
  const limit = Math.min(Math.max(Number(maxRows ?? 100) || 0, 0), 500);
  const queued = (await env.DB.prepare(`select o.id, o.profile_id, o.heading, o.body, o.link,
      coalesce((select s.push_opt_in from account_settings s where s.profile_id = o.profile_id), 0) as opted_in,
      exists (select 1 from profiles p where p.id = o.profile_id and p.deleted_at is null and p.trashed_at is null) as active
    from push_outbox o where o.status = 'queued' order by o.id limit ?1`).bind(limit).all()).results;
  if (!queued.length) return { rows: [] };
  const now = nowIso();
  const res = await env.DB.batch(queued.map((r) => (r.opted_in === 1 && r.active === 1
    ? env.DB.prepare("update push_outbox set status = 'sending', claimed_at = ?2, attempts = attempts + 1 where id = ?1 and status = 'queued'").bind(r.id, now)
    : env.DB.prepare("update push_outbox set status = 'skipped' where id = ?1 and status = 'queued'").bind(r.id))));
  const rows = queued.filter((r, i) => r.opted_in === 1 && r.active === 1 && res[i].meta.changes)
    .map((r) => ({ id: r.id, profileId: r.profile_id, heading: r.heading, body: r.body, link: r.link }));
  return { rows };
}

/** public.push_mark */
export async function markPushes(env, ids, outcome, error = null) {
  if (!ids.length) return;
  const at = nowIso();
  await env.DB.batch(ids.map((id) => (outcome === 'sent'
    ? env.DB.prepare("update push_outbox set status = 'sent', sent_at = ?2, last_error = null where id = ?1 and status = 'sending'").bind(id, at)
    : outcome === 'retry'
      ? env.DB.prepare("update push_outbox set status = case when attempts >= 3 then 'failed' else 'queued' end, claimed_at = null, last_error = ?2 where id = ?1 and status = 'sending'")
        .bind(id, error === null ? null : left(error, 300))
      : env.DB.prepare("update push_outbox set status = 'failed', last_error = ?2 where id = ?1 and status = 'sending'").bind(id, left(error ?? 'OneSignal refused it', 300)))));
}

/** public.prune_push_outbox: pushes older than 30 days go. Answers how many. */
export async function prunePushOutbox(env) {
  return (await env.DB.prepare('delete from push_outbox where created_at < ?1').bind(ago(30 * DAY)).run()).meta.changes ?? 0;
}

/**
 * The send-push function: claims up to 100 pushes and sends each through OneSignal to the member's devices (their
 * profile id is their OneSignal external id). prune: also keep the outbox small (send-push did it on one run in fifty).
 */
export async function runPush(env, { prune = Math.random() < 0.02 } = {}) {
  const cfg = oneSignalConfig(env);
  if (!cfg) return { status: 503, body: { error: ONESIGNAL_NOT_CONNECTED, connected: false } };
  const site = env.APP_ORIGIN || DEFAULT_SITE;
  const { rows, reason } = await claimPushBatch(env, 100);
  const sentIds = []; const retry = []; let failed = 0; let stopped = null;
  for (const row of rows) {
    if (stopped) { retry.push(row.id); continue; }
    const r = await sendPush(cfg, site, row);
    if (r.outcome === 'sent') sentIds.push(row.id);
    else if (r.outcome === 'failed') { failed++; await markPushes(env, [row.id], 'failed', r.error); }
    else { retry.push(row.id); if (r.stop) stopped = r.error; }
  }
  await markPushes(env, sentIds, 'sent');
  await markPushes(env, retry, 'retry', stopped ?? 'Try again');
  const pruned = prune ? await prunePushOutbox(env) : 0;
  return { status: 200, body: { claimed: rows.length, sent: sentIds.length, failed, stopped, reason: reason ?? null, pruned } };
}

// daily-upkeep ----------------------------------------------------------------------------------------------------------

/** private.subscription_gives_access */
function subscriptionGivesAccess(s, now) {
  if (!s.s_profile) return false;
  if (s.s_status === 'trialing' || s.s_status === 'active') return true;
  if (s.s_status === 'past_due') return s.grace_until !== null && s.grace_until > now;
  if (s.s_status === 'canceled') return s.current_period_end !== null && s.current_period_end > now;
  return false;
}

/**
 * public.refresh_tiers: every member with a grant or a subscription whose tier is no longer what private.effective_tier
 * says (a grant or trial ended, a grace period ran out) gets the right one, with private.sync_tier's audit line.
 * Answers how many changed.
 */
export async function refreshTiers(env) {
  const now = nowIso();
  const rows = (await env.DB.prepare(`select p.id, p.tier, p.display_name, g.profile_id as g_profile, g.tier as g_tier, g.ends_at as g_ends,
      s.profile_id as s_profile, s.tier as s_tier, s.status as s_status, s.grace_until, s.current_period_end
    from profiles p left join tier_grants g on g.profile_id = p.id left join subscriptions s on s.profile_id = p.id
    where p.deleted_at is null and (g.profile_id is not null or s.profile_id is not null)`).all()).results;
  const out = [];
  for (const r of rows) {
    // private.effective_tier
    const tier = r.g_profile && (r.g_ends === null || r.g_ends > now) ? r.g_tier : subscriptionGivesAccess(r, now) ? r.s_tier : 'community';
    if (tier === r.tier) continue;
    out.push(env.DB.prepare('update profiles set tier = ?2 where id = ?1').bind(r.id, tier),
      auditStatement(env, null, 'billing', `Tier for ${r.display_name ?? 'a member'} is now ${tier}`, { detail: `Was ${r.tier}.` }));
  }
  if (out.length) await env.DB.batch(out);
  return out.length / 2;
}

/** private.queue_email: one email waiting in the outbox, to a member who isn't deleted or an AI account. */
const queueEmailStatement = (env, template, recipient, data) => env.DB.prepare(`insert into email_outbox (template, profile_id, application_id, data, created_at)
  select ?1, p.id, null, json_patch(json_object('firstName', coalesce(nullif(trim(substr(trim(p.display_name), 1, instr(trim(p.display_name) || ' ', ' ') - 1)), ''), 'there')), ?3), ?4
  from profiles p where p.id = ?2 and p.deleted_at is null and p.is_ai = 0`).bind(template, recipient, JSON.stringify(data ?? {}), nowIso());

/**
 * private.health_alerts over the parts of private.health_json they read (operations.js keeps both for the site health
 * page; they aren't exported there).
 */
export async function healthAlerts(env) {
  const one = async (sql, ...b) => Object.values((await env.DB.prepare(sql).bind(...b).first()) ?? { v: null })[0];
  const errors24h = Number((await one('select coalesce(sum(times), 0) as v from client_errors where last_at > ?1', ago(DAY))) ?? 0);
  const emailsFailed7d = await one("select count(*) as v from email_outbox where status = 'failed' and created_at > ?1", ago(7 * DAY));
  const oldestWaiting = await one("select min(created_at) as v from email_outbox where status = 'queued'");
  const lastUpkeepAt = await one('select max(at) as v from retention_runs');
  const longAgo = (iso, ms) => iso != null && iso < ago(ms);
  return [
    errors24h >= 50 ? `${errors24h} errors reported in the last day.` : null,
    emailsFailed7d > 0 ? `${emailsFailed7d} emails failed to send this week.` : null,
    longAgo(oldestWaiting, DAY) ? 'Emails have been waiting to send for over a day.' : null,
    // Backups are not in this daily email: the backup-check job sends its own alert, once until the next success.
    lastUpkeepAt == null || longAgo(lastUpkeepAt, 36 * 3600e3) ? 'The daily upkeep hasn\'t run in the last day and a half.' : null,
  ].filter(Boolean);
}

/** public.queue_health_alert: when site health needs a look, an email to the Super Admin, at most once in 20 hours. */
export async function queueHealthAlert(env) {
  const alerts = await healthAlerts(env);
  if (alerts.length === 0) return { alerts: [], queued: false };
  if (await env.DB.prepare("select 1 from email_outbox where template = 'health_alert' and created_at > ?1").bind(ago(20 * 3600e3)).first()) return { alerts, queued: false };
  const admins = (await env.DB.prepare("select id from profiles where platform_role = 'super_admin' and deleted_at is null").all()).results;
  if (admins.length) await env.DB.batch(admins.map((a) => queueEmailStatement(env, 'health_alert', a.id, { alerts })));
  return { alerts, queued: true };
}

/** date_trunc('week', now())::date: this week's Monday (UTC), as text. */
function weekOf(d = new Date()) {
  const day = (d.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day)).toISOString().slice(0, 10);
}

/**
 * public.queue_weekly_digest: once a week, each member whose Email summary is Weekly gets the week's top five posts and
 * the next two weeks' events that they can see (public or members-only posts and events, and those in Spaces they belong
 * to); nobody gets an empty one. Answers how many were queued (0 when this week's already ran).
 *
 * Demo items follow the Demo Content switch, as on the site (demoOn): while it is on, demo events, demo Spaces with their
 * posts and events, and posts by demo people are included; once it is off, none of them are. Never included: posts by
 * trashed people, trashed events or Spaces, events that aren't scheduled or approved, events while the Events module is
 * off, challenge events while Challenges is off, and events in a Space whose Events are switched off (the reading rules
 * in events.js).
 */
/**
 * The week's new members for the branded summary: up to 7 who joined in the last 7 days, newest first, with their first
 * role and their chapter (members see each other's profiles, so names are fine here). Not the deleted, the binned, AI
 * members, or demo people while demo content is off.
 */
async function digestNewMembers(env, demo) {
  const rows = (await env.DB.prepare(`select p.id, p.display_name, p.handle,
      (select coalesce(pr.display_label, r.label) from profile_roles pr join roles r on r.id = pr.role_id where pr.profile_id = p.id order by pr.rank limit 1) as role,
      (select c.name from chapter_members cm join chapters c on c.id = cm.chapter_id where cm.profile_id = p.id and c.archived_at is null order by cm.joined_at limit 1) as chapter
    from profiles p
    where p.created_at > ?1 and p.deleted_at is null and p.trashed_at is null and p.is_ai = 0 and (coalesce(p.is_demo, 0) = 0 or ?2 = 1)
    order by p.created_at desc limit 7`).bind(ago(7 * DAY), demo).all()).results;
  return rows.map((r) => ({ id: r.id, name: String(r.display_name ?? '').trim(), handle: r.handle ?? null, role: r.role ?? '', chapter: r.chapter ?? '' })).filter((r) => r.name);
}

/** One Rough Cut to watch: the newest listed one shared with all members in the last 14 days, while Rough Cuts is on. */
async function digestFeaturedFilm(env, demo) {
  if (!(await moduleOn(env, 'rough_cuts'))) return null;
  const f = await env.DB.prepare(`select f.id, f.title, f.logline, o.display_name as owner from films f join profiles o on o.id = f.owner_id
    where f.kind = 'rough_cut' and f.status = 'listed' and f.audience = 'members' and coalesce(f.listed_at, f.created_at) > ?1
      and o.trashed_at is null and o.deleted_at is null and (coalesce(o.is_demo, 0) = 0 or ?2 = 1)
    order by coalesce(f.listed_at, f.created_at) desc limit 1`).bind(ago(14 * DAY), demo).first();
  return f ? { id: f.id, title: f.title, logline: String(f.logline ?? '').slice(0, 200), by: f.owner ?? '' } : null;
}

export async function queueWeeklyDigest(env) {
  const week = weekOf();
  if (await env.DB.prepare('select 1 from digest_runs where week_of = ?1').bind(week).first()) return 0;
  const now = nowIso();
  const members = (await env.DB.prepare(`select p.id, p.display_name, p.platform_role from profiles p join account_settings s on s.profile_id = p.id
    where s.email_digest = 'weekly' and p.deleted_at is null and p.trashed_at is null and p.is_ai = 0`).all()).results;
  // The week's posts and the coming events, read once; who can see each is decided per member below.
  const demo = (await demoOn(env)) ? 1 : 0;
  const posts = (await env.DB.prepare(`select po.id, po.body, po.author_id, po.visibility, po.space_id, po.created_at, sp.visibility as space_visibility,
      (select count(*) from reactions re where re.post_id = po.id) + (select count(*) from comments c where c.post_id = po.id) as score
    from posts po left join spaces sp on sp.id = po.space_id and sp.trashed_at is null
    where po.created_at > ?1 and po.hidden_at is null and po.trashed_at is null
      and not exists (select 1 from profiles a where a.id = po.author_id and (a.trashed_at is not null or (coalesce(a.is_demo, 0) = 1 and ?2 = 0)))
      and (po.space_id is null or (sp.id is not null and (coalesce(sp.is_demo, 0) = 0 or ?2 = 1)))
    order by score desc, po.created_at desc`).bind(ago(7 * DAY), demo).all()).results;
  // Challenges is off unless its row says on (private.challenges_on, as in events.js).
  const [eventsOn, challengesRow] = await Promise.all([moduleOn(env, 'events'), env.DB.prepare("select enabled from community_modules where id = 'challenges'").first()]);
  const challengesOn = (challengesRow?.enabled ?? 0) === 1;
  const events = !eventsOn ? [] : (await env.DB.prepare(`select e.id, e.title, e.starts_at, e.location, e.online, e.space_id, sp.visibility as space_visibility
    from events e left join spaces sp on sp.id = e.space_id and sp.trashed_at is null
    where e.starts_at between ?1 and ?2 and e.trashed_at is null and e.status = 'scheduled' and e.approval = 'approved'
      and (coalesce(e.is_demo, 0) = 0 or ?4 = 1)
      and (e.space_id is null or (sp.id is not null and (coalesce(sp.is_demo, 0) = 0 or ?4 = 1)))
      and not exists (select 1 from space_modules sm where sm.space_id = e.space_id and sm.module_id = 'events' and sm.enabled = 0)
      and (?3 = 1 or not exists (select 1 from challenges c where c.kickoff_event_id = e.id or c.screening_event_id = e.id))
    order by e.starts_at`).bind(now, later(14 * DAY), challengesOn ? 1 : 0, demo).all()).results;
  const spaces = [...new Set([...posts, ...events].map((x) => x.space_id).filter(Boolean))];
  const memberOf = new Set();
  for (let i = 0; i < spaces.length; i += 90) {
    const chunk = spaces.slice(i, i + 90);
    const rows = (await env.DB.prepare(`select space_id, profile_id from space_members where space_id in (${chunk.map((_, k) => '?' + (k + 1)).join(',')})`).bind(...chunk).all()).results;
    for (const r of rows) memberOf.add(`${r.space_id}:${r.profile_id}`);
  }
  const open = (v) => v === 'public' || v === 'members';
  // The branded layout (email_template_v2) adds two warm sections: the week's new members and one Rough Cut to watch.
  // Read only while it's on, so the summary queued while it's off is exactly as before.
  const v2 = await emailTemplateV2On(env);
  const newMembers = v2 ? await digestNewMembers(env, demo) : [];
  const featuredFilm = v2 ? await digestFeaturedFilm(env, demo) : null;
  // The Rough Cut is only featured to a member whose tier can open Rough Cuts (the module_access rule, as on the site:
  // anything but 'locked'; a Super Admin always can). Everyone else's summary leaves the section out.
  const canOpenRoughCuts = async (m) => (await moduleAccessFor(env, { id: m.id, signedIn: true, superAdmin: m.platform_role === 'super_admin' }, 'rough_cuts')) !== 'locked';
  const out = [];
  for (const m of members) {
    const film = featuredFilm && (await canOpenRoughCuts(m)) ? featuredFilm : null;
    const top = posts.filter((po) => po.author_id !== m.id
      && ((open(po.visibility) && (po.space_id === null || open(po.space_visibility)))
        || (po.space_id !== null && memberOf.has(`${po.space_id}:${m.id}`) && po.space_visibility != null)))
      .slice(0, 5).map((po) => ({ id: po.id, excerpt: left(String(po.body ?? '').replace(/\s+/g, ' '), 140), score: po.score }));
    const upcoming = events.filter((e) => e.space_id === null || open(e.space_visibility) || memberOf.has(`${e.space_id}:${m.id}`))
      .slice(0, 5).map((e) => ({ id: e.id, title: e.title, startsAt: e.starts_at, location: e.location, ...(v2 ? { online: e.online === 1 } : {}) }));
    if (top.length + upcoming.length === 0) continue;
    out.push(env.DB.prepare('insert into email_outbox (template, profile_id, data, created_at) values (?1, ?2, ?3, ?4)')
      .bind('weekly_digest', m.id, JSON.stringify({ firstName: String(m.display_name ?? '').split(' ')[0], posts: top, events: upcoming, weekOf: week,
        ...(v2 ? { newMembers: newMembers.filter((x) => x.id !== m.id).slice(0, 6).map(({ id, ...rest }) => rest), featuredFilm: film } : {}) }), now));
  }
  out.push(env.DB.prepare('insert into digest_runs (week_of, queued, ran_at) values (?1, ?2, ?3)').bind(week, out.length, now));
  await env.DB.batch(out);
  return out.length - 1;
}

/**
 * The daily-upkeep function: old trash and data under the retention rules (operations.js runUpkeep), tiers whose trial,
 * grace period or hand-set end has passed, the health alert, and on Mondays (New York) the weekly summaries. A step that
 * fails is reported and the others still run. Answers { status, body } as daily-upkeep did.
 */
export async function runDaily(env, at = new Date()) {
  const errors = [];
  const step = async (fn) => { try { return await fn(); } catch (e) { errors.push(String(e?.message ?? e)); return null; } };
  const removed = await step(() => runUpkeep(env));
  const tiersRefreshed = await step(() => refreshTiers(env));
  const health = await step(() => queueHealthAlert(env));
  const digestsQueued = nyMonday(at) ? await step(() => queueWeeklyDigest(env)) : null;
  return { status: errors.length ? 500 : 200, body: { removed, tiersRefreshed, health, digestsQueued, errors } };
}

// onboarding-invite and onboarding-signup -------------------------------------------------------------------------------

/** _shared/onboardingInvite.ts inviteLink: the join page for a token, on the app's first https address. */
export function inviteLink(appOrigin, token) {
  const origin = String(appOrigin ?? '').split(',').map((s) => s.trim()).find((s) => /^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(s));
  if (!origin || !/^[0-9a-f]{64}$/.test(token)) return null;
  return `${origin}/join?invite=${token}`;
}

/**
 * The approved message as the email's blocks: a line on its own between stars is a gold section title, lines that start with
 * "1." are the sign-up email's gold numbers, lines that start with a bullet get gold bullets, and *words* between stars
 * inside a paragraph are gold. The rest stays paragraphs, exactly as written.
 */
const TITLE = /^\*[^*\n]+\*$/, STEP = /^\d{1,2}\.\s+/, BULLET = /^[•-]\s+/;
export function bodyBlocks(body) {
  const kind = (l) => (TITLE.test(l) ? 'h2' : STEP.test(l) ? 'steps' : BULLET.test(l) ? 'bullets' : 'p');
  const out = [];
  for (const raw of body.split('\n')) {
    const l = raw.trim(), k = l ? kind(l) : 'gap', last = out.at(-1);
    if (k === 'steps' || k === 'bullets') { const t = l.replace(k === 'steps' ? STEP : BULLET, ''); if (last?.k === k) last.v.push(t); else out.push({ k, v: [t] }); }
    else if (k === 'p' && last?.k === 'p') last.v += `\n${l}`;
    else out.push({ k, v: k === 'h2' ? l.slice(1, -1) : l });
  }
  return out.filter((b) => b.k !== 'gap').map((b) => (b.k === 'p' ? (/\*[^*\n]+\*/.test(b.v) ? { gold: b.v } : { p: b.v }) : { [b.k]: b.v }));
}
const plainWords = (t) => t.replace(/\*([^*\n]+)\*/g, '$1');
/** A first name typed all in small letters or all in capitals, tidied for a greeting: maria and MARIA become Maria. */
export const tidyName = (n) => (n.length > 1 && (n === n.toLowerCase() || (n.length > 2 && n === n.toUpperCase()))
  ? n.toLowerCase().replace(/(^|[\s'’-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase()) : n);

/**
 * The invitation's holiday picture (XMAS-001, owner Dec 23, 2026: the logo tied with a bow and a gift tag, for the
 * invitations that go out on Christmas Day). By date alone, through Three Kings Day (January 6) Pacific; then the usual logo.
 */
export const GIFT_UNTIL = '2027-01-07T08:00:00Z';
export const isGiftSeason = (at) => { const t = Date.parse(at ?? new Date().toISOString()); return t >= Date.parse('2026-12-23T00:00:00Z') && t < Date.parse(GIFT_UNTIL); };

/**
 * _shared/onboardingInvite.ts renderInviteEmail. Changed on Cloudflare: the small print said "you choose your own
 * password or sign in with Google"; there are no passwords, so it says they sign in with a code we email them or with Google.
 */
const INVITE_REASON = 'You’re getting this because you signed up on the indie film collective’s site.';
export function renderInviteEmail(firstName, link, opts = {}) {
  // No braces in a name: someone who signs up as "{{whatsapp_link}}" must not turn their greeting into a link (INVITE-010).
  const name = tidyName(left(String(firstName ?? '').replace(/[{}]/g, '').trim(), 60));
  // email_send_controls' wording editor (EMAILSEND-002): the latest APPROVED words, placeholders filled, when there are any
  // (emailWording.js liveWording); otherwise the built-in words below, exactly as before. Either way the words are plain
  // text: the layout escapes them, and the join link, signature and footer are never part of them.
  const wd = opts.wording ? fillWording(opts.wording, { firstName: name, linkDays: LINK_DAYS }) : null;
  const hi = wd ? wd.blocks.greeting : (name ? `Hi ${name},` : 'Hi,');
  const body = wd ? wd.blocks.body : 'Thanks for signing up. Your spot in the Indie Film Collective is ready: actors, artists and filmmakers sharing work, crewing up and making films together.';
  const small = wd ? wd.blocks.small : 'The link works for 30 days. It fills in the join form with what you told us; you sign in with a code we email you, or with Google. If this wasn’t you, ignore this email.';
  const subject = wd ? wd.subject : 'You’re invited to the Indie Film Collective';
  // The body's {{whatsapp_link}} and {{kindness_code_link}} (INVITE-010), drawn last, once every word is escaped.
  const withLinks = (e, style) => ({ ...e, html: linksInHtml(e.html, opts.links, (href, words) => `<a href="${escapeAll(href)}" target="_blank" rel="noopener" style="${style}">${escapeAll(words)}</a>`),
    text: linksInText(e.text, opts.links) });
  // The branded layout (email_template_v2): the same words, with the logo band, a heading and the footer.
  if (opts.v2) {
    return withLinks(brandedEmail({ lang: 'en', siteUrl: opts.siteUrl, subject, heading: wd ? wd.blocks.heading : 'Your spot is *ready*', preheader: linkWordsOnly(plainWords(body)),
      blocks: [{ p: hi }, ...bodyBlocks(body), { button: { href: link, label: wd ? wd.blocks.button : 'Come join us' } }, { small }],
      hero: isGiftSeason(opts.at) ? { url: `${trimSlash(opts.siteUrl ?? '')}/email/gift-logo-v1.jpg`, alt: 'The indie film collective logo tied with a red bow and a gift tag: To you, love, IFC' } : undefined,
      signature: opts.signature ?? DEFAULT_SIGNATURE, area: opts.area, footer: { note: INVITE_REASON, settingsUrl: `${trimSlash(opts.siteUrl ?? '')}/settings` } }),
    'color:#fcc01a;text-decoration:underline');
  }
  const area = signatureAreaBlock({ ...(opts.area ?? {}), lang: 'en', reason: INVITE_REASON });
  const url = escapeAll(link);
  const lines = (t) => escapeAll(t).replace(/\n/g, '<br>');
  const html = [
    '<!doctype html><html lang="en"><body style="margin:0;padding:24px;background:#f6f4ef;font-family:Georgia,serif;color:#1d1b18">',
    '<div style="max-width:600px;margin:0 auto;background:#ffffff;padding:32px;border-radius:8px">',
    `<p style="font-size:16px;line-height:1.6;margin:0 0 12px">${lines(hi)}</p>`,
    `<p style="font-size:16px;line-height:1.6;margin:0 0 20px">${lines(plainWords(body))}</p>`,
    `<p style="margin:0 0 24px"><a href="${url}" style="display:inline-block;background:#1d1b18;color:#ffffff;font-family:Arial,sans-serif;font-size:15px;text-decoration:none;padding:12px 20px;border-radius:6px">${escapeAll(wd ? wd.blocks.button : 'Join the Collective')}</a></p>`,
    `<p style="font-family:Arial,sans-serif;font-size:12px;line-height:1.5;color:#6b665c">${lines(small)}</p>`,
    '</div>',
    // The sign-up email's signature area (EM-SIG-001): its footer carries the company, the nonprofit line and the address.
    area.html,
    '</body></html>',
  ].join('');
  const text = `${hi}\n\n${plainWords(body)}\n\nJoin here: ${link}\n\n${small}\n\n${area.text}`;
  return withLinks({ subject, html, text }, 'color:#1d1b18');
}

export class Refusal extends Error { constructor(message, status = 400) { super(message); this.status = status; } }
const signupRow = (r) => (r ? { ...r, why_joining: parse(r.why_joining) ?? [] } : r);

/** public.onboarding_invite_link: the card's join link token, made again when asked or when it's nearly expired. */
export async function onboardingLinkFor(env, signup, fresh) {
  // member_actions: the same read says whether the address belongs to a suspended member (one statement per card, review
  // M1). Before migration 0069 the tables aren't there, so the plain read answers instead.
  let c;
  try {
    c = await env.DB.prepare(`select o.*, exists (select 1 from community_modules m, profiles p join member_status s on s.profile_id = p.id
      where m.id = 'member_actions' and m.enabled = 1 and lower(p.email) = lower(o.email) and s.state = 'suspended') as suspended_member
      from onboarding_signups o where o.id = ?1`).bind(signup).first();
  } catch { c = await env.DB.prepare('select * from onboarding_signups where id = ?1').bind(signup).first(); }
  if (!c) throw new Refusal('That sign-up isn\'t there any more.');
  if (c.suspended_member === 1) throw new Refusal('This person’s account is suspended, so they can’t be invited until the suspension is lifted.', 409);
  if (c.status === 'joined') throw new Refusal('They have already joined.');
  if (fresh || c.invite_token === null || c.invite_expires_at === null || c.invite_expires_at < later(DAY)) {
    const token = crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '');
    const expires = later(30 * DAY);
    await env.DB.prepare('update onboarding_signups set invite_token = ?2, invite_expires_at = ?3, updated_at = ?4 where id = ?1').bind(c.id, token, expires, nowIso()).run();
    // The new token and expiry are known here, so the card isn't read again (review M1).
    c = { ...c, invite_token: token, invite_expires_at: expires };
  }
  return { token: c.invite_token, expiresAt: c.invite_expires_at, email: c.email, firstName: c.first_name, lastName: c.last_name, inviteCount: c.invite_count ?? 0 };
}

/** POST /admin/onboarding/link: public.onboarding_invite_link ({ signup, fresh }), the Super Admin's "copy link". Audited
 *  (B4: copy_link, the card's id only). The answer stays as before; inviteCount is internal and not sent. */
async function onboardingInviteLinkRoute({ env, actor, request }) {
  const { signup = null, fresh = false } = await readJson(request);
  if (!isSuperAdmin(actor)) return fail('permission denied for function onboarding_invite_link');
  if (typeof signup !== 'string' || !UUID.test(signup)) return fail(`invalid input syntax for type uuid: "${signup ?? ''}"`);
  let l;
  try { l = await onboardingLinkFor(env, signup, fresh === true); } catch (e) { if (e instanceof Refusal) return fail(e.message); throw e; }
  await onboardingAudit(env, actor.id, 'copy_link', signup, { fresh: fresh === true }).run();
  const { inviteCount, ...link } = l;
  return json(link);
}

/**
 * The onboarding-invite function's work for one card: Brevo's room today, the card's join link, the invite email through
 * Brevo, and only once Brevo took it the card marked invited (public.mark_onboarding_invited), the email counted and (B4)
 * an audit line written in the same batch. Answers { status, body } with the function's own words and statuses.
 * POST /admin/onboarding/invite, and admin_card_v2's Resend and Bulk invite (invitationCard.js), all come through here.
 * approves (approve_after_signup): this press may be the Super Admin's OK too, when the card already showed a finished
 * sign-up (signupApproval.js); a resent email never is.
 * audit: 'invite' (invite, or invite_again when the card was invited before), 'resend', or null (Bulk invite writes one
 * line for the whole run). detail: extra ids or counts for the line, never an address.
 */
/** The invite's card answer: B1's public columns, and admin_card_v2's own columns only while it (and Onboarding) is on. */
function cardForScreens(row) {
  if (!row) return null;
  // photo_key, bio and pronouns are copied whatever front_door_v2 (PHOTO-001); only the Admin list shows them, while it is
  // on, and the photo's storage key never leaves the data service.
  const { admin_card_v2_, archived_at, signup_source, signup_campaign, send_claimed_at, photo_key, bio, pronouns,
    role_2, role_3, place_label, website_email, edited_at, ...rest } = row;
  const out = publicCard(signupRow(rest));
  return admin_card_v2_ === 1 ? { ...out, archived_at: archived_at ?? null } : out;
}

/** What every invite needs and is the same for all of them: Brevo's room today, the v2 layout and its signature, tracking. */
export async function inviteSettings(env) {
  const room = await brevoRoom(env);
  const v2 = await emailTemplateV2On(env);
  // wording: the invite's latest approved words (email_send_controls' wording editor), or null for the built-in ones.
  // insights: email_insights (EMAILSEND-003) keeps a copy of each invite sent (emailInsights.js recordSentCopy).
  return { room, v2, signature: v2 ? await emailSignature(env) : null, tracking: await emailTrackingOn(env), wording: await liveWording(env, '1'), links: wordingLinks(env), insights: await emailInsightsOn(env) };
}

/** Review M2: one card's send slot, every SEND_SLOT_MS at most, claimed before an email goes out. */
export const SEND_SLOT_MS = 10 * 60e3;

/**
 * Claims the card's send slot with one conditional update: not joined, not archived, (for Resend) invited, and no send in
 * the last 10 minutes. Answers { claim } (the slot's time, to give back on failure), { claim: null } before migration 0064
 * (today's behaviour, no slot), or { refuse: { status, body } } with why.
 */
async function claimSendSlot(env, signupId, { requireInvited = false } = {}) {
  const now = nowIso();
  let r;
  try {
    r = await env.DB.prepare(`update onboarding_signups set send_claimed_at = ?2 where id = ?1 and status <> 'joined'
      and archived_at is null and (?4 = 0 or status = 'invited') and (send_claimed_at is null or send_claimed_at <= ?3)`)
      .bind(signupId, now, new Date(Date.now() - SEND_SLOT_MS).toISOString(), requireInvited ? 1 : 0).run();
  } catch (e) {
    if (missingColumn(e)) {
      if (requireInvited) return { refuse: { status: 409, body: { error: 'Resending isn’t ready yet (its database update hasn’t run).' } } };
      return { claim: null };
    }
    throw e;
  }
  if (r.meta.changes) return { claim: now };
  const c = await env.DB.prepare('select status, archived_at from onboarding_signups where id = ?1').bind(signupId).first();
  if (!c) return { refuse: { status: 400, body: { error: 'That sign-up isn\'t there any more.' } } };
  if (c.status === 'joined') return { refuse: { status: 400, body: { error: 'They have already joined.' } } };
  if (c.archived_at) return { refuse: { status: 409, body: { error: 'That card is archived. Unarchive it first.', code: 'archived' } } };
  if (requireInvited && c.status !== 'invited') return { refuse: { status: 409, body: { error: 'Only an invited card can be resent.', code: 'not_invited' } } };
  return { refuse: { status: 429, body: { error: 'An email just went to this person. Try again in a few minutes.', code: 'rate_limited' } } };
}

async function releaseSendSlot(env, signupId, claim) {
  if (!claim) return;
  await env.DB.prepare('update onboarding_signups set send_claimed_at = null where id = ?1 and send_claimed_at = ?2').bind(signupId, claim).run();
}

export async function inviteCard(env, actor, signupId, fresh, { audit = 'invite', detail = {}, settings = null, requireInvited = false, answerCard = true, approves = audit === 'invite' } = {}) {
  // Bulk invite reads the shared settings once and passes them in (review M1); one invite reads them here, as before.
  const s = settings ?? await inviteSettings(env);
  if (missingLinks(s.wording, s.links).length) return { status: 409, body: { ...LINK_NOT_SET } };
  const brevoFull = s.room <= 0;
  if (brevoFull && !fallbackReady(env)) return { status: 429, body: { error: 'Today’s 300 emails through Brevo are used up. Try again tomorrow.' } };
  const slot = await claimSendSlot(env, signupId, { requireInvited });
  if (slot.refuse) return slot.refuse;
  const res = await sendInvite(env, actor, signupId, fresh, { audit, detail, s, brevoFull, answerCard, approves });
  if (res.status !== 200) await releaseSendSlot(env, signupId, slot.claim);
  return res;
}

async function sendInvite(env, actor, signupId, fresh, { audit, detail, s, brevoFull, answerCard, approves }) {
  let l;
  try { l = await onboardingLinkFor(env, signupId, fresh); } catch (e) {
    if (e instanceof Refusal) return { status: e.status ?? 400, body: { error: e.message || 'That invite couldn’t be made.' } };
    throw e;
  }
  const url = inviteLink(env.APP_ORIGIN, String(l.token ?? ''));
  if (!url || !l.email) return { status: 500, body: { error: 'The site’s address isn’t set, so the link can’t be made.' } };
  const cfg = brevoConfig(env);
  if (!cfg && !fallbackReady(env)) return { status: 503, body: { error: 'Brevo isn’t connected yet (its keys go in the data service’s settings in the Cloudflare dashboard). Copy the invite link and send it yourself for now.' } };
  // An invite the person asked for: transactional, so a fallback may take it when Brevo can't (src/email.js).
  const invite = renderInviteEmail(String(l.firstName ?? ''), url, { v2: s.v2, siteUrl: siteUrl(env), signature: s.signature, wording: s.wording, links: s.links, area: signatureAreaOptions(env) });
  const sent = await sendTransactionalEmail(env, { kind: 'onboarding-invite', to: { email: l.email, name: String(l.firstName ?? '') || null },
    // email_tracking: the invite is email 1 of the onboarding series; its tag lets Brevo's webhook say what happened to it.
    subject: invite.subject, html: invite.html, text: invite.text, tags: ['newsletter-confirm', ...(s.tracking ? ['series-1'] : [])] }, { skipBrevo: !cfg || brevoFull });
  if (sent.outcome !== 'sent') {
    console.error(`onboarding-invite: the invite wasn't sent. ${sent.error}`);
    return { status: 502, body: { error: 'Brevo didn’t take the email. Try again in a moment, or copy the invite link.' } };
  }
  // approve_after_signup: inviting someone whose card already shows a finished sign-up is the Super Admin's OK too.
  const approved = approves && (await inviteIsApproval(env, signupId));
  const now = nowIso();
  const what = audit === 'invite' ? (l.inviteCount > 0 ? 'invite_again' : 'invite') : audit;
  const [marked] = await env.DB.batch([
    env.DB.prepare(`update onboarding_signups set status = case when status = 'joined' then status else 'invited' end,
      invited_at = ?2, invited_by = ?3, invite_count = invite_count + 1, updated_at = ?2 where id = ?1`).bind(signupId, now, actor.id),
    ...(approved ? [approvedStatement(env, signupId, actor.id, now)] : []),
    // Counts against Brevo's daily room, so only an invite Brevo sent.
    ...(sent.provider === 'brevo' ? [env.DB.prepare('insert into newsletter_daily (day, invites) values (?1, 1) on conflict (day) do update set invites = newsletter_daily.invites + 1').bind(nyToday())] : []),
    ...(what ? [onboardingAudit(env, actor.id, what, signupId, { fresh: fresh === true, ...detail })] : []),
  ]);
  if (!marked.meta.changes) return { status: 500, body: { error: 'The email went out, but the card couldn’t be marked invited.' } };
  if (sent.provider === 'brevo') s.room -= 1;
  // email_insights: what this invite said (the wording version and the first name; never the link or a token), best effort.
  if (s.insights) await recordSentCopy(env, { signupId, series: '1', email: l.email, wording: s.wording, firstName: l.firstName, v2: s.v2, messageId: sent.messageId, sentAt: now });
  if (!answerCard) return { status: 200, body: { ok: true } };
  // B1: the card as the screens may see it, never its token (L1: nor admin_card_v2's columns while it is off).
  const row = await env.DB.prepare(`select *, ((select enabled from community_modules where id = 'admin_card_v2')
    * (select enabled from community_modules where id = 'onboarding')) as admin_card_v2_ from onboarding_signups where id = ?1`).bind(signupId).first();
  // admin_card_v2: the invite just went out and was recorded, so the card can say so (onboardingShared.js inviteSendsFor).
  const card = cardForScreens(row);
  return { status: 200, body: { ok: true, signup: row?.admin_card_v2_ === 1 ? { ...card, invite_sent_at: now } : card } };
}

/** approve_after_signup's email, in the invite's layout (words: plain text, like the wording editor's). */
const APPROVED_WORDS = {
  subject: 'You’re approved. Come join the indie film collective',
  blocks: {
    heading: 'You’re *in*', greeting: 'Hi {{first_name}},', button: 'Join now',
    body: 'Your sign-up is approved, and your spot in the indie film collective is ready. One last step: open the link below and sign in.',
    small: 'The link works for {{link_days}} days. It fills in the join form with what you told us; you sign in with a code we email you, or with Google. If this wasn’t you, ignore this email.',
  },
};
/** Emails someone the Super Admin just approved their join link ({ token, email, firstName } from onboardingLinkFor). Answers
 *  whether it went. Never throws: the approval is saved already. */
export async function sendApprovedEmail(env, l) {
  try {
    const s = await inviteSettings(env);
    const cfg = brevoConfig(env);
    const url = inviteLink(env.APP_ORIGIN, String(l.token ?? ''));
    if (!url || !l.email || (!fallbackReady(env) && (!cfg || s.room <= 0))) return false;
    const mail = renderInviteEmail(String(l.firstName ?? ''), url, { v2: s.v2, siteUrl: siteUrl(env), signature: s.signature, wording: APPROVED_WORDS, links: s.links, area: signatureAreaOptions(env) });
    const sent = await sendTransactionalEmail(env, { kind: 'onboarding-approved', to: { email: l.email, name: String(l.firstName ?? '') || null },
      subject: mail.subject, html: mail.html, text: mail.text, tags: ['newsletter-confirm'] }, { skipBrevo: !cfg || s.room <= 0 });
    if (sent.outcome !== 'sent') { console.error(`onboarding-approved: the email wasn't sent. ${sent.error}`); return false; }
    if (sent.provider === 'brevo') await env.DB.prepare('insert into newsletter_daily (day, invites) values (?1, 1) on conflict (day) do update set invites = newsletter_daily.invites + 1').bind(nyToday()).run();
    return true;
  } catch (e) { console.error('onboarding-approved not sent', { error: e?.name ?? 'Error' }); return false; }
}

/**
 * The onboarding-invite function, POST /admin/onboarding/invite { signupId, fresh? }: see inviteCard. Answers { ok, signup }
 * or { error } with the function's own words and statuses.
 */
async function onboardingInvite({ env, actor, request }) {
  if (!actor.signedIn) return json({ error: 'Sign in first.' }, 401);
  let body;
  try { body = await readJson(request); } catch { return json({ error: 'That request can’t be read.' }, 400); }
  const signupId = String(body?.signupId ?? '');
  if (!UUID.test(signupId)) return json({ error: 'That sign-up can’t be found.' }, 400);
  if (!isSuperAdmin(actor)) return json({ error: 'Only the Super Admin can send invites.' }, 403);
  const r = await inviteCard(env, actor, signupId, body.fresh === true);
  return json(r.body, r.status);
}

// _shared/turnstile.ts, for the "onboarding" action.
const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const TURNSTILE_NOT_CONNECTED = 'The “I’m human” check isn’t set up yet.';
const isTokenShape = (t) => typeof t === 'string' && t.length >= 10 && t.length <= 2048 && /^[A-Za-z0-9._:-]+$/.test(t);
const turnstileSecret = (env) => {
  const s = typeof env.TURNSTILE_SECRET_KEY === 'string' ? env.TURNSTILE_SECRET_KEY.trim() : '';
  return /^(0x|1x|2x|3x)[A-Za-z0-9_-]{16,120}$/.test(s) ? s : null;
};
const appHostnames = (origins) => {
  const hosts = String(origins ?? '').split(',').map((o) => { try { return new URL(o.trim()).hostname; } catch { return ''; } }).filter(Boolean);
  return hosts.length ? [...new Set([...hosts, 'localhost'])] : [];
};
function readSiteverify(status, body, action, hostnames) {
  const b = body ?? {};
  const codes = Array.isArray(b['error-codes']) ? b['error-codes'].map(String) : [];
  if (status !== 200) return { ok: false, message: 'The check couldn’t be confirmed just now. Try again.' };
  if (codes.includes('invalid-input-secret') || codes.includes('missing-input-secret')) return { ok: false, message: TURNSTILE_NOT_CONNECTED };
  if (b.success !== true) {
    return { ok: false, message: codes.includes('timeout-or-duplicate') ? 'That check has expired. Let it run again, then try again.' : 'The check didn’t pass. Let it run again, then try again.' };
  }
  if (typeof b.action === 'string' && b.action !== '' && b.action !== action) return { ok: false, message: 'The check didn’t pass. Let it run again, then try again.' };
  if (hostnames.length && typeof b.hostname === 'string' && !hostnames.includes(b.hostname)) return { ok: false, message: 'The check didn’t pass. Let it run again, then try again.' };
  return { ok: true, message: 'Human.' };
}


/**
 * The onboarding-signup function, POST /onboarding-signup/checked: the front site's sign-up card when Turnstile is on.
 * The token (made with action "onboarding") is checked with Cloudflare while Turnstile is on, then the card goes through
 * the same checks and limits as POST /onboarding-signup. Answers { result: off | invalid (+ field) | slow_down | busy | ok }.
 */
async function onboardingSignupChecked({ env, request }) {
  let body;
  try { body = await readJson(request); } catch { return json({ error: 'That request can’t be read.' }, 400); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) body = {};
  // public.onboarding_signup_config
  if (!(await moduleOn(env, 'onboarding'))) return json({ result: 'off' });
  // Cloudflare sets this and a visitor can't; any other header could be made up, so none is used.
  const ip = request.headers.get('CF-Connecting-IP')?.trim() || null;
  if (await serviceModuleOn(env, 'turnstile')) {
    const secret = turnstileSecret(env);
    if (!secret) return json({ error: TURNSTILE_NOT_CONNECTED }, 503);
    if (!isTokenShape(body.token)) return json({ error: 'Finish the quick “I’m human” check first.' }, 400);
    const form = new URLSearchParams({ secret, response: body.token, idempotency_key: crypto.randomUUID() });
    if (ip) form.set('remoteip', ip);
    try {
      const res = await fetch(SITEVERIFY, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form });
      const origins = [env.APP_ORIGIN, env.FRONT_SITE_ORIGIN].filter(Boolean).join(',');
      const outcome = readSiteverify(res.status, await res.json().catch(() => null), 'onboarding', appHostnames(origins));
      if (!outcome.ok) return json({ error: outcome.message }, 403);
    } catch {
      return json({ error: 'The check couldn’t be confirmed just now. Try again.' }, 502);
    }
  }
  // onboarding.js's card intake, handed the card as posted, without the Turnstile token.
  const { token: _token, ...card } = body;
  return intakeCard(env, request, card);
}

// The newsletter's one-click unsubscribe ----------------------------------------------------------------------------------

/** outreach.js's public.unsubscribe_newsletter (POST /newsletter/unsubscribe), handed a token. */
const unsubscribeNewsletter = outreachRoutes.find((r) => r.method === 'POST' && r.path === '/newsletter/unsubscribe').handler;
const plain = (text, status) => new Response(text, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });

/**
 * The newsletter's one-click unsubscribe (RFC 8058), as the scheduler Worker answered it: mail apps such as Gmail POST
 * here with the token in the address. Only a POST acts; a plain visit (GET, which link scanners also make) is sent to
 * the site's page, which asks first.
 */
async function oneClickUnsubscribe({ env, request, url }) {
  const token = url.searchParams.get('token') ?? '';
  if (request.method === 'GET') return new Response(null, { status: 303, headers: { Location: `${siteUrl(env)}/newsletter/unsubscribe?token=${encodeURIComponent(token)}`, 'Cache-Control': 'no-store' } });
  if (!/^[a-f0-9]{64}$/.test(token)) return plain('That link isn’t complete.', 400);
  const res = await unsubscribeNewsletter({ env, request: new Request(request.url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }) }) });
  const ok = res.ok && (await res.json().catch(() => false)) === true;
  return ok ? plain('You’re unsubscribed from the Indie Film Collective newsletter.', 200) : plain('That link didn’t work.', 400);
}

// The scheduled entry point ---------------------------------------------------------------------------------------------

/** Which jobs each Cron Trigger runs (wrangler "triggers": { "crons": Object.keys(JOBS) }). */
// Nightly D1 backup: trigger and check (DEV-OPS-006) ----------------------------------------------------------------
// GitHub's scheduler runs nightly-d1-backup.yml late or not at all, so the 07:37 UTC cron asks GitHub to run it
// (workflow_dispatch); the workflow's own schedule stays as a fallback, and a second run the same day skips (the day's
// copy is already in R2). The 10-minute cron records successful runs in backup_runs (which the site health page shows)
// and, once the last success is more than 26 hours old, emails the Super Admin one alert, not again until a newer
// success. Both need the Worker secret GITHUB_BACKUP_DISPATCH_TOKEN: a fine-grained token for this one repository with
// Actions: Read and write and nothing else. Without it both do nothing (503), as the other jobs do without their keys.
const BACKUP_REPO = 'JosephEULO/site-ifc-community-org';
const BACKUP_WORKFLOW = 'nightly-d1-backup.yml';
const BACKUP_RECENT_MS = 24 * 3600e3; // while the last success is newer than this, GitHub isn't asked
const BACKUP_STALE_MS = 26 * 3600e3;
const backupToken = (env) => String(env.GITHUB_BACKUP_DISPATCH_TOKEN ?? '').trim();
const github = (env, path, init = {}) => fetch(`https://api.github.com/repos/${BACKUP_REPO}${path}`, {
  ...init,
  headers: { Authorization: `Bearer ${backupToken(env)}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'ifc-data-worker', ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
});

/** backup-dispatch: asks GitHub to run nightly-d1-backup.yml on main. */
export async function dispatchBackup(env) {
  if (!backupToken(env)) return { status: 503, body: { error: 'GITHUB_BACKUP_DISPATCH_TOKEN is not set' } };
  const r = await github(env, `/actions/workflows/${BACKUP_WORKFLOW}/dispatches`, { method: 'POST', body: JSON.stringify({ ref: 'main' }) });
  return r.status === 204 ? { status: 200, body: { dispatched: true } } : { status: 502, body: { dispatched: false, github: r.status } };
}

/** backup-check: records the latest successful backup run and alerts once when the last success is over 26 hours old. */
export async function checkBackups(env, at = new Date()) {
  if (!backupToken(env)) return { status: 503, body: { error: 'GITHUB_BACKUP_DISPATCH_TOKEN is not set' } };
  const now = at.getTime();
  // Rows copied from the Supabase era may use another date format: compare times, keep ISO text.
  const iso = (v) => (v != null && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null);
  const oks = (await env.DB.prepare('select at from backup_runs where ok = 1 order by id desc limit 50').all()).results.map((r) => iso(r.at)).filter(Boolean);
  let last = oks.length ? oks.reduce((a, b) => (a > b ? a : b)) : null;
  let asked = null;
  if (last == null || now - Date.parse(last) > BACKUP_RECENT_MS) {
    const r = await github(env, `/actions/workflows/${BACKUP_WORKFLOW}/runs?status=success&per_page=1`);
    asked = r.status;
    const run = r.ok ? (await r.json())?.workflow_runs?.[0] : null;
    const doneAt = iso(run?.updated_at);
    if (doneAt && (last == null || doneAt > last)) {
      await env.DB.prepare('insert into backup_runs (at, ok, note) values (?1, 1, ?2)').bind(doneAt, `${BACKUP_WORKFLOW} run ${Number(run.id) || 0}`).run();
      last = doneAt;
    }
  }
  const stale = last == null || now - Date.parse(last) > BACKUP_STALE_MS;
  if (!stale) return { status: 200, body: { stale: false, lastOk: last, asked, alerted: false } };
  // One alert per stale spell: none if one was already queued after the last success.
  if (await env.DB.prepare("select 1 from email_outbox where template = 'health_alert' and json_extract(data, '$.kind') = 'backup_stale' and created_at > ?1")
    .bind(last ?? '').first()) return { status: 200, body: { stale: true, lastOk: last, asked, alerted: false } };
  const alerts = [last == null ? 'No successful nightly database backup has been recorded.'
    : `The last successful nightly database backup finished at ${last}, more than 26 hours ago.`];
  if (asked != null && asked !== 200) alerts.push(`GitHub could not be asked about backups (it answered ${asked}); check the GITHUB_BACKUP_DISPATCH_TOKEN secret.`);
  const admins = (await env.DB.prepare("select id from profiles where platform_role = 'super_admin' and deleted_at is null").all()).results;
  if (admins.length) await env.DB.batch(admins.map((a) => queueEmailStatement(env, 'health_alert', a.id, { kind: 'backup_stale', alerts })));
  return { status: 200, body: { stale: true, lastOk: last, asked, alerted: admins.length > 0 } };
}

export const JOBS = {
  '* * * * *': ['send-emails', 'send-push', 'settle-call-pushes'],
  // media-backup: the nightly incremental copy of ifc-media-prod into ifc-media-backup (starts 07:40 UTC, continues on
  // later ticks if one call does not finish it); media-backup-check: one email when it is more than 26 hours old.
  // green-rooms: greenRooms.js runGreenRoomsBackfill, the referrals not yet in their inviter's Green Room (switch green_rooms).
  // member-actions: memberActions.js runMemberActions, timed suspensions lift when their time is up (switch member_actions).
  // notice-emails: noticeEmails.js runNoticeEmails, members who are away when someone reaches out (switch member_notice_emails).
  '*/10 * * * *': ['notice-emails', 'send-newsletter', 'community-guide', 'front-site-signups', 'backup-check', 'media-backup', 'media-backup-check', 'green-rooms', 'member-actions'],
  // builder-participation: builder.js runParticipationSync, Beta Builder participation points (switch beta_builder_scorecard).
  // account-hibernation: hibernation.js runHibernation, warn then hibernate inactive accounts (switch account_hibernation).
  // email-retention: emailTracking.js runEmailRetention, email events older than 12 months go (switch email_tracking).
  // signup-photos: frontDoorV2.js runSignupPhotoCleanup, the website sign-up photos left in MEDIA's signup/ folder (no card,
  // or claimed over 30 days ago) go (switch front_door_v2; does nothing while it is off).
  '0 9 * * *': ['daily-upkeep', 'listing-archive', 'chapter-roles', 'chapter-meetups', 'builder-participation', 'account-hibernation', 'email-retention', 'signup-photos', 'email-digest'],
  '37 7 * * *': ['backup-dispatch'],
};
/** DAILY_UPKEEP: 'on' (or 'cloudflare', the scheduler's word) runs the daily job from its cron; anything else is off. */
export const dailyUpkeepOn = (env) => env.DAILY_UPKEEP === 'on' || env.DAILY_UPKEEP === 'cloudflare';

const RUNNERS = {
  'send-emails': (env) => runEmailOutbox(env),
  'send-push': (env) => runPush(env),
  // Unanswered calls' notifications become "Missed call" (messenger_call_push); does nothing while its switch is off.
  'settle-call-pushes': async (env) => json({ missed: await settleCallPushes(env) }),
  'send-newsletter': (env) => runNewsletter(env),
  // Does nothing while the switch is off; answers counts only.
  'notice-emails': async (env, at) => runNoticeEmails(env, at, { room: await noticeRoom(env) }),
  'community-guide': (env) => runGuideJobs(env),
  'daily-upkeep': (env, at) => runDaily(env, at),
  // email_insights' sent copies also go after 12 months, whatever the switches (counts only in the log).
  'email-retention': async (env, at) => {
    const r = await runEmailRetention(env, at);
    const copies = await runSentCopyRetention(env, at);
    if (copies) console.log(`email-sent-copy-retention ${JSON.stringify({ deleted: copies })}`);
    return r;
  },
  // email_insights: the Super Admins' daily digest (EMAILSEND-003); skips while off or when nothing was sent.
  'email-digest': (env, at) => runEmailDigest(env, at, { siteUrl: siteUrl(env) }),
  // The front-site copies, then any card with an invite code not yet counted for its inviter (invite_request_credit).
  'front-site-signups': async (env) => { const r = await syncFrontSiteSignups(env); await recordPendingInviteRequests(env).catch((e) => console.error('invite requests:', e?.message ?? e)); await putFinishedForward(env).catch((e) => console.error('finished sign-ups:', e?.message ?? e)); return r; },
  'listing-archive': (env, at) => runListingArchive(env, at),
  'chapter-roles': (env, at) => runChapterRoles(env, at),
  'chapter-meetups': (env, at) => runChapterMeetups(env, at),
  'backup-dispatch': (env) => dispatchBackup(env),
  'backup-check': (env, at) => checkBackups(env, at),
  'media-backup': (env, at) => runMediaBackup(env, at),
  'media-backup-check': (env, at) => checkMediaBackup(env, at, { queueEmailStatement }),
  // Does nothing while the switch is off; answers counts only.
  'green-rooms': async (env) => json(await runGreenRoomsBackfill(env)),
  // Does nothing while the switch is off; answers counts only.
  'builder-participation': async (env, at) => { const r = await runParticipationSync(env, at); return json(r.body, r.status); },
  // Does nothing while the switch is off; answers counts only.
  'account-hibernation': async (env, at) => { const r = await runHibernation(env, at); return json(r.body, r.status); },
  // Does nothing while the switch is off; timed suspensions whose time is up lift (memberActions.js).
  'member-actions': async (env, at) => { const r = await runMemberActions(env, at); return json(r.body, r.status); },
  // Does nothing while the switch is off; answers counts only.
  'signup-photos': (env, at) => runSignupPhotoCleanup(env, at),
};

/**
 * scheduled(event, env, ctx) for src/index.js: runs the jobs for this cron, one after another; one that fails is logged
 * and the next still runs. A 503 means that job's keys aren't set yet: nothing to do, not an error. Answers
 * [{ job, status }] (status 0 when the job threw).
 */
export async function runScheduled(env, cron, at = new Date()) {
  const out = [];
  for (const job of JOBS[cron] ?? []) {
    if (job === 'daily-upkeep' && !dailyUpkeepOn(env)) continue;
    try {
      const r = await RUNNERS[job](env, at);
      out.push({ job, status: r.status });
      if (r.status >= 400 && r.status !== 503) console.error(`${job} answered ${r.status}: ${JSON.stringify(r.body).slice(0, 500)}`);
    } catch (e) {
      out.push({ job, status: 0 });
      console.error(`${job} failed: ${e?.stack ?? e}`);
    }
  }
  return out;
}

// Routes ----------------------------------------------------------------------------------------------------------------

const answer = (r) => json(r.body, r.status);

/** POST /senders/run { cron }: the Super Admin runs one cron's jobs by hand, as the cron would (DAILY_UPKEEP still counts). */
async function runCronByHand({ env, request }) {
  const { cron = null } = await readJson(request);
  if (typeof cron !== 'string' || !JOBS[cron]) return fail(`Pick one of: ${Object.keys(JOBS).join(', ')}.`);
  return json({ cron, jobs: await runScheduled(env, cron) });
}

// Email senders gauge (Super Admin, read-only) -----------------------------------------------------------------------

/** The plan limits the gauge measures against; a plan change is a setting, not code. */
const limitOf = (env, name, fallback) => {
  const n = Number(String(env?.[name] ?? '').trim());
  return Number.isInteger(n) && n > 0 ? n : fallback;
};
export const EMAIL_LIMITS = (env) => ({
  brevoDay: limitOf(env, 'EMAIL_LIMIT_BREVO_DAY', 300),
  resendDay: limitOf(env, 'EMAIL_LIMIT_RESEND_DAY', 100),
  resendMonth: limitOf(env, 'EMAIL_LIMIT_RESEND_MONTH', 3000),
  cloudflareMonth: limitOf(env, 'EMAIL_LIMIT_CLOUDFLARE_MONTH', 3000),
  // Optional: Cloudflare raises a new sender's daily quota over time, so there's no fixed default.
  cloudflareDay: limitOf(env, 'EMAIL_LIMIT_CLOUDFLARE_DAY', null),
});

/**
 * GET /admin/email-usage: emails sent today and this month (New York days) by each sender, against its limit; how often
 * a fallback sent instead of Brevo; and the attempts no sender could send today. Counts only, never an address.
 * Sources: email_send_counts (every transactional email through src/email.js, kept since migration 0034) and
 * newsletter_daily (the newsletter and its confirm emails, which go through Brevo alone).
 */
export async function emailUsage(env) {
  const day = nyToday();
  const monthStart = `${day.slice(0, 7)}-01`;
  const rows = (await env.DB.prepare(`select provider, outcome,
      sum(case when day = ?1 then n else 0 end) as today, sum(n) as month
    from email_send_counts where day >= ?2 and day <= ?1 group by provider, outcome`).bind(day, monthStart).all()).results;
  const tally = (provider, outcome) => {
    const r = rows.find((x) => x.provider === provider && x.outcome === outcome);
    return { day: Number(r?.today ?? 0), month: Number(r?.month ?? 0) };
  };
  const nl = await env.DB.prepare(`select coalesce(sum(case when day = ?1 then sent + confirms else 0 end), 0) as today,
      coalesce(sum(sent + confirms), 0) as month from newsletter_daily where day >= ?2 and day <= ?1`).bind(day, monthStart).first();
  const since = (await env.DB.prepare('select min(day) as d from email_send_counts').first())?.d ?? null;
  const limits = EMAIL_LIMITS(env);
  const order = senderOrder(env);
  const primary = primaryOf(env);
  const roleOf = (id) => (id === primary ? 'primary' : 'fallback');
  const brevo = tally('brevo', 'sent');
  const resend = tally('resend', 'sent');
  const cloudflare = tally('cloudflare', 'sent');
  const sent = { brevo, resend, cloudflare };
  // Sent by a sender other than the primary: Brevo failed (or its day was full) and another sent instead, or the reverse
  // when Cloudflare is primary. The newsletter's own sends never count here.
  const fallbackSends = Object.entries(sent).filter(([id]) => id !== primary)
    .reduce((acc, [, c]) => ({ day: acc.day + c.day, month: acc.month + c.month }), { day: 0, month: 0 });
  return {
    day, month: day.slice(0, 7), countingSince: since, primary,
    providers: [
      { id: 'brevo', label: 'Brevo', role: roleOf('brevo'), inChain: true, connected: Boolean(brevoKey(env) && senderOf(env)),
        day: { sent: brevo.day + Number(nl?.today ?? 0), limit: limits.brevoDay }, month: { sent: brevo.month + Number(nl?.month ?? 0), limit: null },
        exact: true, note: 'Includes the newsletter and its confirm emails (always Brevo), from the newsletter’s own tally; sign-in codes, notices and invites from the send tally.' },
      { id: 'cloudflare', label: 'Cloudflare Email', role: roleOf('cloudflare'), inChain: order.includes('cloudflare'), connected: providerReady(env, 'cloudflare'),
        day: { sent: cloudflare.day, limit: limits.cloudflareDay }, month: { sent: cloudflare.month, limit: limits.cloudflareMonth },
        exact: false, note: 'Workers Paid includes 3,000 a month, then $0.35 per 1,000. Cloudflare raises a new sender’s daily quota over time, so the daily limit is shown only when EMAIL_LIMIT_CLOUDFLARE_DAY is set. Its month follows the Cloudflare billing cycle.' },
      { id: 'resend', label: 'Resend', role: roleOf('resend'), inChain: order.includes('resend'), connected: providerReady(env, 'resend'),
        day: { sent: resend.day, limit: limits.resendDay }, month: { sent: resend.month, limit: limits.resendMonth },
        exact: false, note: 'Counted by New York day and calendar month; Resend’s day resets at midnight UTC and its month may follow the billing cycle.' },
    ],
    fallbackSends,
    notSent: {
      failed: tally('none', 'failed').day,
      waiting: tally('none', 'retry').day,
      notConfigured: tally('none', 'not_configured').day,
    },
    exactness: [
      'Sent counts are exact from the first counted day on (countingSince); emails sent before then aren’t in them.',
      'Fallback sends: every email a sender other than the primary sent, because the primary failed or its day was full.',
      'Not sent today counts attempts: an outbox email that waits is tried again every minute and counted each time. Refused ("failed") is one per email.',
    ],
  };
}

/**
 * GET/PUT /admin/email-settings (the Super Admin): the name and title in the founder's sign-off at the foot of the
 * branded emails (email_template_v2). PUT { signoffName, signoffTitle }; each change is in the audit log.
 */
async function emailSettings({ env, actor, request }) {
  if (request.method === 'GET') return json(await emailSignature(env));
  const input = await readJson(request);
  const name = btrim(String(input.signoffName ?? ''));
  const title = btrim(String(input.signoffTitle ?? ''));
  const errors = [];
  if (chars(name) < 1 || chars(name) > 80) errors.push('The name in the sign-off is 1 to 80 characters.');
  if (chars(title) > 120) errors.push('The title in the sign-off is at most 120 characters.');
  if (errors.length) return json({ error: 'refused', errors }, 400);
  const before = await emailSignature(env);
  if (before.name === name && before.title === title) return json({ name, title });
  await env.DB.batch([
    env.DB.prepare(`insert into email_settings (id, signoff_name, signoff_title, updated_at, updated_by) values (1, ?1, ?2, ?3, ?4)
      on conflict (id) do update set signoff_name = excluded.signoff_name, signoff_title = excluded.signoff_title, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
      .bind(name, title, nowIso(), actor.id),
    auditStatement(env, actor.id, 'settings', 'Changed the sign-off on the branded emails', { kind: 'email_settings', target: '1', before, after: { name, title } }),
  ]);
  return json({ name, title });
}

export const senderRoutes = [
  ...noticeEmailRoutes(siteUrl),
  { method: 'POST', path: '/senders/emails/run', module: 'senders', allow: superAdmin, handler: async ({ env }) => answer(await runEmailOutbox(env)) },
  { method: 'POST', path: '/senders/newsletter/run', module: 'senders', allow: superAdmin, handler: async ({ env }) => answer(await runNewsletter(env)) },
  { method: 'POST', path: '/senders/push/run', module: 'senders', allow: superAdmin, handler: async ({ env }) => answer(await runPush(env)) },
  { method: 'POST', path: '/senders/daily/run', module: 'senders', allow: superAdmin, handler: async ({ env }) => answer(await runDaily(env)) },
  { method: 'POST', path: '/senders/run', module: 'senders', allow: superAdmin, handler: runCronByHand },
  { method: 'GET', path: '/admin/email-usage', module: 'senders', allow: superAdmin, handler: async ({ env }) => json(await emailUsage(env)) },
  { method: 'GET', path: '/admin/email-settings', module: 'senders', allow: superAdmin, handler: emailSettings },
  { method: 'PUT', path: '/admin/email-settings', module: 'senders', allow: superAdmin, handler: emailSettings },
  { method: 'POST', path: '/admin/onboarding/invite', module: 'onboarding', allow: anyone, handler: onboardingInvite },
  { method: 'POST', path: '/admin/onboarding/link', module: 'onboarding', allow: anyone, handler: onboardingInviteLinkRoute },
  { method: 'POST', path: '/onboarding-signup/checked', module: 'onboarding', allow: anyone, handler: onboardingSignupChecked },
  { method: 'GET', path: '/newsletter/one-click', module: 'newsletter', allow: anyone, handler: oneClickUnsubscribe },
  { method: 'POST', path: '/newsletter/one-click', module: 'newsletter', allow: anyone, handler: oneClickUnsubscribe },
];

// The copied renderers, for tests and anything else that needs the same emails.
export { renderEmail, renderNewsletter, emailWords, newsletterWords };
