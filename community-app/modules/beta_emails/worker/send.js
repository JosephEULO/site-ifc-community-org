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
//   revoked), not deleted, not AI accounts, not suspended, with an email address.
// - Once: the emails go into the site's email outbox with the key "beta:7"; anyone with one waiting or sent is passed
//   by (public.js queueModuleEmails), so a second press sends nothing new.
// - Only when the Super Admin presses Send (not in View as), naming the version and the number of people the page
//   showed. If either changed, nothing is queued and the page shows the new numbers.
// - The outbox sends them a minute at a time inside Brevo's daily allowance; switching beta_email_send or beta_emails
//   off cancels every one still waiting when its turn comes.
//   GET  /m/beta-emails/send?id=7                 where the send stands: the approved version, how many Founding
//                                                   Members it would go to now, and how the emails already queued stand
//   POST /m/beta-emails/send  { id, versionId, people }   queues it for those people. Audited with counts only.
import {
  json, readJson, nowIso, auditStatement, kitModuleOn, emailSignature, signatureAreaOptions,
  queueModuleEmails, moduleEmailCounts, moduleEmailRecipients, isFoundingMember,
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
 * Every Founding Member an email can go to now: { id, email, firstName }. Not deleted, not AI, not suspended, with an
 * address. Before migration 0052 (no hand-set overrides) the join date alone decides; before 0069, nobody is suspended.
 */
export async function foundingAudience(env) {
  const run = (sql) => env.DB.prepare(sql).all();
  const base = `select p.id, p.email, p.display_name, p.created_at, %O as override from profiles p %J
    where p.deleted_at is null and coalesce(p.is_ai, 0) <> 1 and p.email is not null and trim(p.email) <> '' %S order by p.created_at, p.id`;
  const sql = (overrides, suspended) => base
    .replace('%O', overrides ? 'o.status' : 'null')
    .replace('%J', overrides ? 'left join founding_member_overrides o on o.profile_id = p.id' : '')
    .replace('%S', suspended ? "and not exists (select 1 from member_status s where s.profile_id = p.id and s.state = 'suspended')" : '');
  let rows;
  try { rows = (await run(sql(true, true))).results; } catch (e) {
    if (!noTable(e)) throw e;
    try { rows = (await run(sql(true, false))).results; } catch (e2) {
      if (!noTable(e2)) throw e2;
      rows = (await run(sql(false, false))).results;
    }
  }
  return rows.filter((p) => isFoundingMember(p.created_at, p.override ?? null)).map((p) => ({ id: p.id, email: p.email.trim(), firstName: firstNameOf(p.display_name) }));
}

/** What the Send panel shows, and what a press is checked against. */
async function standing(env, deps, m) {
  const approved = await deps.approvedRow(env, m.id);
  const wording = approved ? deps.rowWording(approved) : null;
  const audience = await foundingAudience(env);
  const already = await moduleEmailRecipients(env, onceKey(m.id));
  const waitingFor = audience.filter((p) => !already.has(p.id));
  const problems = wording ? deps.validateBetaWording(m.id, wording.subject, wording.blocks) : [];
  const missingLinks = wording ? deps.betaMissingLinks(wording, deps.betaLinks(env)) : [];
  return {
    approved: approved ? { id: approved.id, version: approved.version, approvedAt: approved.approved_at ?? null, approvedBy: approved.approved_by ?? null } : null,
    wording, foundingMembers: audience.length, people: waitingFor.length, waitingFor,
    counts: await moduleEmailCounts(env, onceKey(m.id)), problems, missingLinks,
    ready: Boolean(approved) && !problems.length && !missingLinks.length && waitingFor.length > 0,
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
    if (!s.people) return changed('nobody_left', 'Every Founding Member already has this email waiting or sent.');
    if (!Number.isInteger(g.body.people) || g.body.people !== s.people) {
      return changed('people_changed', `It would go to ${s.people} people now, not ${g.body.people}. Check and press Send again.`);
    }
    const site = deps.siteOf(env);
    const signature = await emailSignature(env);
    const area = signatureAreaOptions(env);
    const links = deps.betaLinks(env);
    const emails = s.waitingFor.map((p) => {
      const e = deps.renderBetaEmail(m.id, s.wording, { values: { first_name: p.firstName }, siteUrl: site, signature, area, links });
      return { profileId: p.id, subject: e.subject, html: e.html, text: e.text };
    });
    const r = await queueModuleEmails(env, { modules: [SEND_ID, 'beta_emails'], once: onceKey(m.id), tag: `pilot-${m.id}`, emails });
    if (r.off) return json({ error: 'module_off', errors: ['Sending pilot emails is switched off right now.'] }, 404);
    await env.DB.batch([auditStatement(env, actor.id, 'onboarding', `Sent pilot email ${m.id} to ${r.queued.length} Founding Members`,
      { action: 'onboarding.beta_email_send', kind: 'beta_email', target: s.approved.id,
        detail: { email: m.id, version: s.approved.version, queued: r.queued.length, passed_by: r.skipped.length, at: nowIso() } })]);
    return json({ ok: true, id: m.id, queued: r.queued.length, passedBy: r.skipped.length, counts: await moduleEmailCounts(env, onceKey(m.id)) });
  }

  return [
    { method: 'GET', path: '/m/beta-emails/send', module: 'beta_emails', allow: superAdmin, handler: sendStatus },
    { method: 'POST', path: '/m/beta-emails/send', module: 'beta_emails', allow: superAdmin, handler: send },
  ];
}
