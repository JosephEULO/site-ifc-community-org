// email_send_controls (EMAILSEND-001, owner Dec 20, 2026): send, resend and batch-send onboarding emails from the Admin
// sign-up card, and preview the exact email. A feature of admin_card_v2, off to start (migration 0072); every route is the
// Super Admin's alone, answers 404 module_off while the switch is off or its row is missing (read strictly here, as
// moduleGate lets the team through switched-off modules), and is audited (ids and counts only, never an address or body).
//   POST /admin/onboarding/email/send     { signupId, email }    send one email now, or again ("Resend")
//   POST /admin/onboarding/email/batch    { batchId, email, signupIds, includeSent, dryRun }
//        dryRun: the exact count that would go out and who is skipped and why; otherwise the next few sends of the batch
//        (BATCH_CHUNK per call, so the screen shows progress and Brevo is never hit in a burst). Idempotent: each person is
//        claimed in email_send_batch_items (primary key batch + card) before their email goes out, so a double-click or a
//        retry of the same batch id never sends twice to one person.
//   GET  /admin/onboarding/email/preview?signupId=&email=        the email as it would go out, the person's first name in
//        it, every link made inert (the join link is never made for a preview).
// Only an email this service sends can go out from here (SENDABLE: the invite, email 1). The website sends email 0 itself
// (its template lives in the front site's Worker); 2 to 7 and A to C have no template yet. Both are refused.
// An address that unsubscribed or marked an email as spam (email_events) is always skipped.
import { anyone } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';
import { auditStatement } from '../audit.js';
import { adminCardV2On, switchedOff, missingColumn, inviteSendsFor } from './onboardingShared.js';
import { SERIES, emailEventsExist } from './emailTracking.js';
import { RESENDABLE } from './invitationCard.js';
import { inviteCard, inviteSettings, renderInviteEmail, siteUrl } from './senders.js';
import { emailWordingRoutes, LINK_NOT_SET, missingLinks, wordingLinks, wordingVersion } from './emailWording.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isSuperAdmin = (actor) => actor.signedIn && actor.role === 'super_admin';
/** Emails that can go out from the card: those this service sends (today the invite, email 1). */
export const SENDABLE = RESENDABLE;
/** Sends per batch call: small, so progress shows and Brevo's rate limit is respected. */
export const BATCH_CHUNK = 5;
/** The most cards one batch may name (a filter of the whole list). */
export const BATCH_MAX = 500;
const CHUNK = 90;

/** The switch, strictly: its row must exist and say on, and admin_card_v2 (with its own gate, Onboarding) must be on. */
export async function sendControlsOn(env) {
  const row = await env.DB.prepare("select enabled from community_modules where id = 'email_send_controls'").first();
  return row?.enabled === 1 && (await adminCardV2On(env));
}

/** Why an email can't go out from here, or null when it can. */
export function notSendable(series) {
  if (SENDABLE.has(series)) return null;
  if (series === '0') return { code: 'website', error: 'The sign-up confirmation is sent by the website when someone signs up, so it can’t be sent from here.' };
  return { code: 'not_set_up', error: 'That email isn’t set up to send yet.' };
}

async function guard(env, actor, request, { body = true } = {}) {
  if (!actor.signedIn) return { res: json({ error: 'Sign in first.' }, 401) };
  if (!isSuperAdmin(actor)) return { res: json({ error: 'Only the Super Admin can do this.' }, 403) };
  if (!(await sendControlsOn(env))) return { res: switchedOff() };
  if (!body) return { body: {} };
  try { return { body: (await readJson(request, 32 * 1024)) ?? {} }; } catch { return { res: json({ error: 'That request can’t be read.' }, 400) }; }
}

const audit = (env, actorId, action, summary, kind, target, detail) =>
  auditStatement(env, actorId, 'onboarding', summary, { action: `onboarding.${action}`, kind, target, detail });

/** Lower-cased addresses that unsubscribed or marked an email as spam (any email of the series). */
async function optedOut(env, emails) {
  const want = [...new Set(emails.map((e) => String(e ?? '').trim().toLowerCase()).filter(Boolean))];
  const out = new Set();
  if (!want.length || !(await emailEventsExist(env))) return out;
  for (let i = 0; i < want.length; i += CHUNK) {
    const part = want.slice(i, i + CHUNK);
    const { results } = await env.DB.prepare(`select distinct email from email_events where event in ('unsubscribed', 'complained')
      and email in (${part.map((_, j) => '?' + (j + 1)).join(', ')})`).bind(...part).all();
    for (const r of results) out.add(r.email);
  }
  return out;
}

/** Lower-cased addresses Brevo reported this email as sent to. */
async function sentTo(env, series, emails) {
  const want = [...new Set(emails.map((e) => String(e ?? '').trim().toLowerCase()).filter(Boolean))];
  const out = new Set();
  if (!want.length || !(await emailEventsExist(env))) return out;
  for (let i = 0; i < want.length; i += CHUNK) {
    const part = want.slice(i, i + CHUNK);
    const { results } = await env.DB.prepare(`select distinct email from email_events where series = ?1 and event = 'sent'
      and email in (${part.map((_, j) => '?' + (j + 2)).join(', ')})`).bind(series, ...part).all();
    for (const r of results) out.add(r.email);
  }
  return out;
}

/** Lower-cased addresses that already have an account, though their card may still say invited (they signed in another way). */
async function withAccount(env, emails) {
  const want = [...new Set(emails.map((e) => String(e ?? '').trim().toLowerCase()).filter(Boolean))];
  const out = new Set();
  for (let i = 0; i < want.length; i += CHUNK) {
    const part = want.slice(i, i + CHUNK);
    const { results } = await env.DB.prepare(`select lower(email) as email from profiles where lower(email) in (${part.map((_, j) => '?' + (j + 1)).join(', ')})`).bind(...part).all();
    for (const r of results) out.add(r.email);
  }
  return out;
}

/** The cards asked for (only the columns this needs). */
async function cardsById(env, ids) {
  const out = new Map();
  for (let i = 0; i < ids.length; i += CHUNK) {
    const part = ids.slice(i, i + CHUNK);
    const { results } = await env.DB.prepare(`select id, email, first_name, status, invited_at, archived_at from onboarding_signups
      where id in (${part.map((_, j) => '?' + (j + 1)).join(', ')})`).bind(...part).all();
    for (const r of results) out.set(r.id, r);
  }
  return out;
}

const addr = (row) => String(row?.email ?? '').trim().toLowerCase();
/**
 * Whether the email already went to this card: Brevo said so, or (the invite) a send was recorded for it
 * (onboardingShared.js inviteSendsFor). invited_at alone is not proof (Dec 20, 2026).
 */
const wentOut = (row, series, sent, recorded) => sent.has(addr(row)) || (series === '1' && recorded.has(row.id));

/** POST /admin/onboarding/email/send */
async function sendOne({ env, actor, request }) {
  const g = await guard(env, actor, request);
  if (g.res) return g.res;
  const signupId = String(g.body.signupId ?? '');
  const series = String(g.body.email ?? '');
  if (!UUID.test(signupId)) return json({ error: 'That sign-up can’t be found.' }, 400);
  if (!SERIES.includes(series)) return json({ error: 'That email doesn’t exist.' }, 400);
  const no = notSendable(series);
  if (no) return json(no, 400);
  let row;
  try { row = (await cardsById(env, [signupId])).get(signupId); } catch (e) {
    if (missingColumn(e)) return json({ error: 'Sending isn’t ready yet (its database update hasn’t run).' }, 409);
    throw e;
  }
  if (!row) return json({ error: 'That sign-up isn’t there any more.' }, 404);
  if (!addr(row)) return json({ error: 'This card has no email address.', code: 'no_email' }, 409);
  if (row.status === 'joined') return json({ error: 'They have already joined.', code: 'joined' }, 409);
  if (row.archived_at) return json({ error: 'That card is archived. Unarchive it first.', code: 'archived' }, 409);
  if ((await optedOut(env, [row.email])).has(addr(row))) return json({ error: 'This person unsubscribed, so no email goes to them.', code: 'unsubscribed' }, 409);
  const resend = wentOut(row, series, await sentTo(env, series, [row.email]), await inviteSendsFor(env, [row.id]));
  // The invite (email 1) through the same path as Invite and Resend: the same join link (not a fresh one), Brevo's room,
  // the series-1 tag while email_tracking is on, and the card's 10-minute send slot.
  const r = await inviteCard(env, actor, signupId, false, { audit: null, requireInvited: row.status === 'invited' });
  if (r.status === 200) {
    if (r.body?.signup) r.body.signup.invite_sent_at = r.body.signup.invite_sent_at ?? new Date().toISOString();
    await audit(env, actor.id, resend ? 'email_resend' : 'email_send', resend ? 'Resent an onboarding email from the card' : 'Sent an onboarding email from the card',
      'onboarding_signup', signupId, { series, resend }).run();
  }
  return json(r.status === 200 ? { ...r.body, resent: resend } : r.body, r.status);
}

/** Every card of a batch sorted into who gets the email and who is skipped, and why. */
async function planBatch(env, series, ids, includeSent, done) {
  const rows = await cardsById(env, ids);
  const emails = [...rows.values()].map((r) => r.email);
  const [out, sent, recorded, members] = await Promise.all([optedOut(env, emails), sentTo(env, series, emails), inviteSendsFor(env, ids), withAccount(env, emails)]);
  const skipped = { unsubscribed: 0, alreadySent: 0, noEmail: 0, notEligible: 0 };
  const eligible = [];
  for (const id of ids) {
    const row = rows.get(id);
    // Already handled by this batch: neither skipped nor to send again.
    if (done.has(id)) continue;
    if (!row || row.status === 'joined' || row.archived_at || members.has(addr(row))) { skipped.notEligible += 1; continue; }
    if (!addr(row)) { skipped.noEmail += 1; continue; }
    if (out.has(addr(row))) { skipped.unsubscribed += 1; continue; }
    if (!includeSent && wentOut(row, series, sent, recorded)) { skipped.alreadySent += 1; continue; }
    eligible.push(row);
  }
  return { eligible, skipped };
}

async function batchItems(env, batchId) {
  const { results } = await env.DB.prepare('select signup_id, outcome from email_send_batch_items where batch_id = ?1').bind(batchId).all();
  return new Map(results.map((r) => [r.signup_id, r.outcome]));
}

/** POST /admin/onboarding/email/batch */
async function sendBatch({ env, actor, request }) {
  const g = await guard(env, actor, request);
  if (g.res) return g.res;
  const b = g.body;
  const batchId = String(b.batchId ?? '');
  const series = String(b.email ?? '');
  const includeSent = b.includeSent === true;
  if (!UUID.test(batchId)) return json({ error: 'That batch can’t be read.' }, 400);
  if (!SERIES.includes(series)) return json({ error: 'That email doesn’t exist.' }, 400);
  const no = notSendable(series);
  if (no) return json(no, 400);
  const raw = Array.isArray(b.signupIds) ? b.signupIds : null;
  if (!raw || !raw.length) return json({ error: 'Pick at least one card.' }, 400);
  const ids = [...new Set(raw.map(String))];
  if (ids.some((id) => !UUID.test(id))) return json({ error: 'One of those sign-ups can’t be found.' }, 400);
  if (ids.length > BATCH_MAX) return json({ error: `A batch can name at most ${BATCH_MAX} cards.`, code: 'too_many' }, 400);
  let items;
  try { items = await batchItems(env, batchId); } catch (e) {
    if (/no such table/i.test(String(e?.message ?? e))) return json({ error: 'Batch send isn’t ready yet (its database update hasn’t run).' }, 409);
    throw e;
  }
  let plan;
  try { plan = await planBatch(env, series, ids, includeSent, items); } catch (e) {
    if (missingColumn(e)) return json({ error: 'Batch send isn’t ready yet (its database update hasn’t run).' }, 409);
    throw e;
  }
  // Words that use a link whose address isn't set stop the whole batch here, dry run too, before anyone is claimed.
  const settings = plan.eligible.length ? await inviteSettings(env) : null;
  if (settings && missingLinks(settings.wording, settings.links).length) return json(LINK_NOT_SET, 409);
  const count = () => ({ sent: [...items.values()].filter((o) => o === 'sent').length, failed: [...items.values()].filter((o) => o === 'failed').length });
  if (b.dryRun === true) return json({ ok: true, toSend: plan.eligible.length, skipped: plan.skipped, ...count() });

  let stopped = null; let sentNow = 0; let failedNow = 0;
  for (const row of plan.eligible.slice(0, BATCH_CHUNK)) {
    // The claim: only the first call to reach this person for this batch sends.
    const claim = await env.DB.prepare(`insert into email_send_batch_items (batch_id, signup_id, series, outcome, created_by, created_at)
      values (?1, ?2, ?3, 'sending', ?4, ?5) on conflict (batch_id, signup_id) do nothing`).bind(batchId, row.id, series, actor.id, nowIso()).run();
    if (!claim.meta.changes) continue;
    const r = await inviteCard(env, actor, row.id, false, { audit: null, settings, answerCard: false, requireInvited: row.status === 'invited' });
    if (r.status === 200) {
      sentNow += 1;
      await env.DB.prepare("update email_send_batch_items set outcome = 'sent', finished_at = ?3 where batch_id = ?1 and signup_id = ?2").bind(batchId, row.id, nowIso()).run();
      items.set(row.id, 'sent');
    } else if (r.status === 429 || r.status === 503) {
      // Nothing went out (Brevo's day used up, or not connected): give the person back to the batch and stop; a retry picks up here.
      await env.DB.prepare("delete from email_send_batch_items where batch_id = ?1 and signup_id = ?2 and outcome = 'sending'").bind(batchId, row.id).run();
      if (r.body?.code !== 'rate_limited') { stopped = r.status === 429 ? 'daily_limit' : 'email_service'; break; }
      // The card's own 10-minute slot (an email just went to them): a skip, recorded so the batch moves on.
      await env.DB.prepare(`insert into email_send_batch_items (batch_id, signup_id, series, outcome, created_by, created_at, finished_at)
        values (?1, ?2, ?3, 'failed', ?4, ?5, ?5) on conflict (batch_id, signup_id) do nothing`).bind(batchId, row.id, series, actor.id, nowIso()).run();
      failedNow += 1; items.set(row.id, 'failed');
    } else {
      failedNow += 1;
      await env.DB.prepare("update email_send_batch_items set outcome = 'failed', finished_at = ?3 where batch_id = ?1 and signup_id = ?2").bind(batchId, row.id, nowIso()).run();
      items.set(row.id, 'failed');
    }
  }
  const remaining = plan.eligible.filter((r) => !items.has(r.id)).length;
  const totals = count();
  await audit(env, actor.id, 'email_batch', includeSent ? 'Batch sent an onboarding email (including resends)' : 'Batch sent an onboarding email', 'email_batch', batchId,
    { series, includeSent, asked: ids.length, sentNow, failedNow, sent: totals.sent, failed: totals.failed, remaining, skipped: plan.skipped, stopped }).run();
  return json({ ok: true, done: remaining === 0 || Boolean(stopped), stopped, remaining, sentNow, failedNow, ...totals, skipped: plan.skipped });
}

/** Every link in the preview made inert: it goes nowhere, and no token, unsubscribe or settings address is in it. */
export function inertLinks(html) {
  return String(html).replace(/<a\b([^>]*?)\shref\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '<a$1 href="#" aria-disabled="true" data-preview-inert="true"');
}

/** GET /admin/onboarding/email/preview?signupId=&email=[&version=] (version: a wording version id, or 'built-in'; left out: the live words) */
async function preview({ env, actor, request }) {
  const g = await guard(env, actor, request, { body: false });
  if (g.res) return g.res;
  const q = new URL(request.url).searchParams;
  const signupId = String(q.get('signupId') ?? '');
  const series = String(q.get('email') ?? '');
  if (!UUID.test(signupId)) return json({ error: 'That sign-up can’t be found.' }, 400);
  if (!SERIES.includes(series)) return json({ error: 'That email doesn’t exist.' }, 400);
  const no = notSendable(series);
  if (no) return json(no, 400);
  const row = await env.DB.prepare('select first_name from onboarding_signups where id = ?1').bind(signupId).first();
  if (!row) return json({ error: 'That sign-up isn’t there any more.' }, 404);
  const s = await inviteSettings(env);
  // The words: the live (approved) version a send would use now, or, for the wording editor's before-and-after, the version
  // asked for (a draft, an older version, or the built-in words).
  let wording = s.wording;
  const asked = q.get('version');
  if (asked) {
    wording = await wordingVersion(env, series, asked);
    if (wording === undefined) return json({ error: 'That version can’t be found.' }, 404);
  }
  // The same renderer, layout and signature as the real send; the join link is a placeholder, never a live token.
  const e = renderInviteEmail(String(row.first_name ?? ''), 'https://preview.invalid/join', { v2: s.v2, siteUrl: siteUrl(env), signature: s.signature, wording: wording?.id ? wording : null, links: wordingLinks(env) });
  const text = String(e.text).replace(/https?:\/\/[^\s)]+/g, '[link turned off in the preview]');
  return json({ ok: true, email: series, subject: e.subject, html: inertLinks(e.html), text, wording: { id: wording?.id ?? null, version: wording?.version ?? 0 } });
}

export const emailSendControlRoutes = [
  // module email_send_controls: moduleGate.js SEEDED_OFF answers 404 for these while migration 0072 hasn't made the switch row.
  { method: 'POST', path: '/admin/onboarding/email/send', module: 'email_send_controls', allow: anyone, handler: sendOne },
  { method: 'POST', path: '/admin/onboarding/email/batch', module: 'email_send_controls', allow: anyone, handler: sendBatch },
  { method: 'GET', path: '/admin/onboarding/email/preview', module: 'email_send_controls', allow: anyone, handler: preview },
  // The wording editor (EMAILSEND-002): the same switch and the same gate.
  ...emailWordingRoutes,
];
