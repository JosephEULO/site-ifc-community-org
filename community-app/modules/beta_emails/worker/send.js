// Sending Founding email 7, "The pilot begins" (owner Dec 30, 2026: "Build sending for it"). Behind its own switch,
// beta_email_send (off to start), and Pilot emails (beta_emails) must be on too. The routes are Pilot emails' (a kit
// module's routes name the module they live in), so the site's switch check covers beta_emails, and the handlers read
// beta_email_send (and beta_emails again) strictly: off, they answer 404 to everyone, the Super Admin too.
//
// What a send may do, and nothing else:
// - Only email 7 (SENDABLE). Every other pilot email stays a draft.
// - Only its APPROVED words: the latest approved version, which the press must name. Never the proposed words, never a
//   draft. The words are checked again and drawn exactly as the preview draws them, with each person's first name.
// - Only Founding Members (isFoundingMember: joined before midnight in New York on Jan 1, 2027, or granted by hand, not
//   revoked), not deleted, AI, demo or trashed accounts, not suspended or hibernated (by the Super Admin, or for
//   inactivity), with an email address, and not an
//   address that unsubscribed or marked one of our emails as spam. Checked at the press, and again by the outbox when
//   each email's turn comes (public.js stillWanted).
// - Once: the emails go into the site's email outbox with the key "beta:7"; anyone with one waiting or sent is passed
//   by (public.js queueModuleEmails), so a second press sends nothing new.
// - Each email has an unsubscribe line and a one-click List-Unsubscribe header (RFC 8058) to GET/POST
//   /m/beta-emails/unsubscribe?t=<signed token>: the page asks first, a mail app's POST acts at once. It records the
//   unsubscribe in email_events (series 7), which every later send of ours skips. It is tagged series-7, so Brevo's
//   webhook records spam reports for it too (while email_tracking is on).
// - Only when the Super Admin presses Send (not in View as), naming the version and the number of people the page
//   showed. If either changed, nothing is queued and the page shows the new numbers.
// - The outbox sends them a minute at a time inside Brevo's daily allowance; switching beta_email_send or beta_emails
//   off cancels every one still waiting when its turn comes.
//   GET  /m/beta-emails/send?id=7                 where the send stands: the approved version, how many Founding
//                                                   Members it would go to now, and how the emails already queued stand
//   POST /m/beta-emails/send  { id, versionId, people }   queues it for those people. Audited with counts only.
//   GET|POST /m/beta-emails/unsubscribe?t=      (anyone with the link) the unsubscribe page / the unsubscribe itself
import {
  json, nowIso, auditStatement, kitModuleOn, emailSignature, signatureAreaOptions, anyone,
  queueModuleEmails, moduleEmailCounts, moduleEmailRecipients, isFoundingMember, stillWanted, optedOutAddresses, recordUnsubscribe,
} from '../../../cloudflare/data/src/public.js';

export const SEND_ID = 'beta_email_send';
/** The pilot emails that may be sent. Only the pilot's first day for now. */
export const SENDABLE = ['7'];
export const onceKey = (id) => `beta:${id}`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const noTable = (e) => /no such table/i.test(String(e?.message ?? e));
export const firstNameOf = (displayName) => String(displayName ?? '').trim().split(/\s+/)[0] || 'there';

/** Both switches on (each also needs Onboarding, its parent). */
export async function sendOn(env) {
  return (await kitModuleOn(env, SEND_ID)) && (await kitModuleOn(env, 'beta_emails'));
}

/**
 * Every Founding Member with an address who isn't deleted or an AI account: { id, email, firstName }. Before migration
 * 0052 (no hand-set overrides) the join date alone decides. Who of them may get the email now is foundingAudience's.
 */
export async function foundingMembers(env) {
  const run = (sql) => env.DB.prepare(sql).all();
  const base = `select p.id, p.email, p.display_name, p.created_at, %O as override from profiles p %J
    where p.deleted_at is null and coalesce(p.is_ai, 0) <> 1 and p.email is not null and trim(p.email) <> '' order by p.created_at, p.id`;
  const sql = (overrides) => base
    .replace('%O', overrides ? 'o.status' : 'null')
    .replace('%J', overrides ? 'left join founding_member_overrides o on o.profile_id = p.id' : '');
  let rows;
  try { rows = (await run(sql(true))).results; } catch (e) {
    if (!noTable(e)) throw e;
    rows = (await run(sql(false))).results;
  }
  return rows.filter((p) => isFoundingMember(p.created_at, p.override ?? null)).map((p) => ({ id: p.id, email: p.email.trim(), firstName: firstNameOf(p.display_name) }));
}

/**
 * Who of the Founding Members may get it now (not demo or trashed, not suspended or hibernated, not unsubscribed or a
 * spam report: stillWanted), and how many are left out: { audience, members, optedOut, leftOut }.
 */
export async function foundingAudience(env) {
  const members = await foundingMembers(env);
  const ok = await stillWanted(env, members);
  const out = await optedOutAddresses(env, members.map((p) => p.email));
  const audience = members.filter((p) => ok.has(p.id));
  return { audience, members: members.length, optedOut: members.filter((p) => out.has(p.email.toLowerCase())).length, leftOut: members.length - audience.length };
}

// The unsubscribe link: the member's id and a signature with AUTH_SECRET, so it can't be made for someone else.
const enc = new TextEncoder();
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function sign(env, profileId) {
  const secret = String(env.AUTH_SECRET ?? '');
  if (secret.length < 16) return null;
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64url(await crypto.subtle.sign('HMAC', key, enc.encode(`pilot-email-unsubscribe:${profileId}`)));
}
export async function unsubscribeToken(env, profileId) {
  const sig = await sign(env, profileId);
  return sig ? `${profileId}.${sig}` : null;
}
async function profileOfToken(env, token) {
  const m = /^([0-9a-f-]{36})\.([A-Za-z0-9_-]{20,})$/i.exec(String(token ?? ''));
  if (!m) return null;
  const want = await sign(env, m[1]);
  if (!want || want.length !== m[2].length) return null;
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ m[2].charCodeAt(i);
  return diff === 0 ? m[1] : null;
}
/** Whether an unsubscribe link can be made: this service's address is known and AUTH_SECRET can sign it. */
export const unsubscribeReady = (env) => Boolean(apiOf(env)) && String(env.AUTH_SECRET ?? '').length >= 16;
/** This data service's own address, for the unsubscribe link (PUBLIC_URL, else AUTH_CALLBACK_URL's origin), or null. */
export function apiOf(env) {
  for (const v of [env.PUBLIC_URL, env.AUTH_CALLBACK_URL]) {
    try { const u = new URL(String(v ?? '').trim()); if (u.protocol === 'https:') return v === env.PUBLIC_URL ? String(v).trim().replace(/\/+$/, '') : u.origin; } catch { /* not set */ }
  }
  return null;
}

/** What the Send panel shows, and what a press is checked against. */
async function standing(env, deps, m) {
  const approved = await deps.approvedRow(env, m.id);
  const wording = approved ? deps.rowWording(approved) : null;
  const { audience, members, optedOut, leftOut } = await foundingAudience(env);
  const already = await moduleEmailRecipients(env, onceKey(m.id));
  const waitingFor = audience.filter((p) => !already.has(p.id));
  const problems = wording ? deps.validateBetaWording(m.id, wording.subject, wording.blocks) : [];
  const missingLinks = wording ? deps.betaMissingLinks(wording, deps.betaLinks(env)) : [];
  return {
    approved: approved ? { id: approved.id, version: approved.version, approvedAt: approved.approved_at ?? null, approvedBy: approved.approved_by ?? null } : null,
    wording, foundingMembers: members, optedOut, otherLeftOut: leftOut - optedOut, people: waitingFor.length, waitingFor,
    unsubscribeReady: unsubscribeReady(env),
    counts: await moduleEmailCounts(env, onceKey(m.id)), problems, missingLinks,
    ready: Boolean(approved) && !problems.length && !missingLinks.length && waitingFor.length > 0 && unsubscribeReady(env),
  };
}

const view = (s) => {
  const { wording, waitingFor, ...rest } = s; // the words are on the preview; the people are never listed here
  return rest;
};

/**
 * Makes the two send routes. deps: what routes.js already has (guard, betaEmail, approvedRow, rowWording,
 * validateBetaWording, betaLinks, betaMissingLinks, renderBetaEmail, siteOf), so the send uses the same checks and
 * drawing as the editor and the preview.
 */
export function sendRoutes(superAdmin, deps) {
  async function guardSend(env, actor, request, opts) {
    const g = await deps.guard(env, actor, request, opts);
    if (g.res) return g;
    if (!(await sendOn(env))) return { res: json({ error: 'module_off', errors: ['Sending pilot emails is switched off right now.'] }, 404) };
    return g;
  }
  const sendable = (q) => {
    const m = deps.betaEmail(q);
    return m && SENDABLE.includes(m.id) ? m : null;
  };

  async function sendStatus({ env, actor, request }) {
    const g = await guardSend(env, actor, request, { body: false });
    if (g.res) return g.res;
    const m = sendable(new URL(request.url).searchParams.get('id'));
    if (!m) return json({ error: 'Only email 7 can be sent.', errors: ['Only email 7 can be sent.'], code: 'not_sendable' }, 400);
    try { return json({ ok: true, id: m.id, ...view(await standing(env, deps, m)) }); } catch (e) {
      if (noTable(e)) return json({ error: 'Pilot emails aren’t ready yet (the wording database update hasn’t run).', code: 'not_ready' }, 409);
      throw e;
    }
  }

  async function send({ env, actor, request }) {
    const g = await guardSend(env, actor, request);
    if (g.res) return g.res;
    const m = sendable(g.body.id);
    if (!m) return json({ error: 'Only email 7 can be sent.', errors: ['Only email 7 can be sent.'], code: 'not_sendable' }, 400);
    let s;
    try { s = await standing(env, deps, m); } catch (e) {
      if (noTable(e)) return json({ error: 'Pilot emails aren’t ready yet (the wording database update hasn’t run).', code: 'not_ready' }, 409);
      throw e;
    }
    const changed = (code, error) => json({ error, errors: [error], code, ...view(s) }, 409);
    if (!s.approved) return changed('not_approved', 'This email has no approved words yet. Approve them first.');
    if (!UUID.test(String(g.body.versionId ?? '')) || g.body.versionId !== s.approved.id) {
      return changed('version_changed', `The approved words are now version ${s.approved.version}. Check the preview and press Send again.`);
    }
    if (s.problems.length) return changed('words_not_ready', 'The approved words don’t pass the checks any more. Save and approve them again.');
    if (s.missingLinks.length) return changed('link_not_set', 'A link these words use isn’t set yet.');
    if (!s.unsubscribeReady) return changed('unsubscribe_not_set', 'The unsubscribe link can’t be made: this service’s address (PUBLIC_URL) or its signing secret (AUTH_SECRET) isn’t set.');
    if (!s.people) return changed('nobody_left', 'Every Founding Member already has this email waiting or sent.');
    if (!Number.isInteger(g.body.people) || g.body.people !== s.people) {
      return changed('people_changed', `It would go to ${s.people} people now, not ${g.body.people}. Check and press Send again.`);
    }
    const site = deps.siteOf(env);
    const signature = await emailSignature(env);
    const area = signatureAreaOptions(env);
    const links = deps.betaLinks(env);
    const api = apiOf(env);
    const emails = [];
    for (const p of s.waitingFor) {
      const token = api ? await unsubscribeToken(env, p.id) : null;
      if (!token) return changed('unsubscribe_not_set', 'The unsubscribe link can’t be made, so nothing was sent.');
      const unsubscribeUrl = `${api}/m/beta-emails/unsubscribe?t=${encodeURIComponent(token)}`;
      const e = deps.renderBetaEmail(m.id, s.wording, { values: { first_name: p.firstName }, siteUrl: site, signature, area, links, unsubscribeUrl });
      emails.push({ profileId: p.id, subject: e.subject, html: e.html, text: e.text,
        headers: { 'List-Unsubscribe': `<${unsubscribeUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } });
    }
    const r = await queueModuleEmails(env, { modules: [SEND_ID, 'beta_emails'], once: onceKey(m.id), tag: `series-${m.id.toLowerCase()}`, emails });
    if (r.off) return json({ error: 'module_off', errors: ['Sending pilot emails is switched off right now.'] }, 404);
    await env.DB.batch([auditStatement(env, actor.id, 'onboarding', `Sent pilot email ${m.id} to ${r.queued.length} Founding Members`,
      { action: 'onboarding.beta_email_send', kind: 'beta_email', target: s.approved.id,
        detail: { email: m.id, version: s.approved.version, queued: r.queued.length, passed_by: r.skipped.length, at: nowIso() } })]);
    return json({ ok: true, id: m.id, queued: r.queued.length, passedBy: r.skipped.length, counts: await moduleEmailCounts(env, onceKey(m.id)) });
  }

  // The unsubscribe page and the unsubscribe itself: anyone holding the link (it names one member and is signed). The
  // page asks first, so a link scanner opening it changes nothing; a POST (the page's button, or a mail app's one-click)
  // records it. Answers the same small page whatever the token, so it says nothing about who is a member.
  const page = (title, body, form = '') => new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title>
<style>body{margin:0;background:#0b0b0d;color:#f2f1ee;font-family:Inter,Helvetica,Arial,sans-serif}main{max-width:520px;margin:12vh auto;padding:24px}
h1{font-family:Georgia,serif;font-size:26px}p{line-height:1.5}button{min-height:44px;padding:0 20px;border-radius:999px;border:0;background:#fcc01a;color:#0b0b0d;font-weight:600;font-size:16px;cursor:pointer}</style>
</head><body><main><h1>${title}</h1><p>${body}</p>${form}</main></body></html>`, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
  const tokenOf = (request) => new URL(request.url).searchParams.get('t') ?? '';
  // Off (Pilot emails off, or Onboarding), these answer 404 like every route of the module: keep Pilot emails on while
  // emails that carry the link are out.
  const off = () => json({ error: 'module_off', errors: ['This page isn’t available right now.'] }, 404);
  async function unsubscribePage({ env, request }) {
    if (!(await kitModuleOn(env, 'beta_emails'))) return off();
    const t = tokenOf(request).replace(/[^A-Za-z0-9_.-]/g, '');
    return page('Stop pilot emails?', 'You’ll stop getting the pilot program’s emails from The Indie Film Collective. Emails about your account, like sign-in codes, still come.',
      `<form method="post" action="?t=${t}"><button type="submit">Stop pilot emails</button></form>`);
  }
  async function unsubscribe({ env, request }) {
    if (!(await kitModuleOn(env, 'beta_emails'))) return off();
    const id = await profileOfToken(env, tokenOf(request));
    if (id) {
      const p = await env.DB.prepare('select email from profiles where id = ?1').bind(id).first();
      if (p?.email && !(await recordUnsubscribe(env, p.email, '7', 'pilot-email-unsubscribe'))) {
        return page('Please try again later', 'We couldn’t record that just now. Reply to the email and we’ll take you off.');
      }
    }
    return page('You won’t get pilot emails any more', 'You can still read the pilot’s news in Pilot HQ whenever you like.');
  }

  return [
    { method: 'GET', path: '/m/beta-emails/unsubscribe', module: 'beta_emails', allow: anyone, handler: unsubscribePage },
    { method: 'POST', path: '/m/beta-emails/unsubscribe', module: 'beta_emails', allow: anyone, handler: unsubscribe },
    { method: 'GET', path: '/m/beta-emails/send', module: 'beta_emails', allow: superAdmin, handler: sendStatus },
    { method: 'POST', path: '/m/beta-emails/send', module: 'beta_emails', allow: superAdmin, handler: send },
  ];
}
