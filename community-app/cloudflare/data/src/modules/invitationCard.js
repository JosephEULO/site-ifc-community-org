// admin_card_v2: the Invitation Management Card's new actions (owner, Dec 18, 2026). Every route is the Super Admin's,
// audited (onboardingShared.js, ids and counts only), and answers 404 module_off while the switch is off or its row is
// missing (moduleGate lets the team through switched-off modules, so the switch is read here, strictly).
//   POST /admin/onboarding/archive     { signupId, archived }  archive or unarchive one card (archived_at, migration 0064)
//   POST /admin/onboarding/resend      { signupId, email }     send one onboarding email again; only an email this service
//                                                              sends (RESENDABLE), at most once per card and email per 10 minutes
//   POST /admin/onboarding/bulk-invite { signupIds }           invite up to 50 cards through the invite path, one at a time
// Real emails go out only on these explicit Super Admin calls.
import { anyone } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';
import { adminCardV2On, switchedOff, missingColumn, onboardingAudit } from './onboardingShared.js';
import { inviteCard, inviteSettings } from './senders.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isSuperAdmin = (actor) => actor.signedIn && actor.role === 'super_admin';
/** Onboarding emails this service sends itself, by series id. 1 is the invite (the website sends 0; 2 to 7 and A to C
 *  have no sender yet, so the card shows them as "Not set up" and offers no resend). */
export const RESENDABLE = new Set(['1']);
export const BULK_MAX = 20;

async function guard(env, actor, request) {
  if (!actor.signedIn) return { res: json({ error: 'Sign in first.' }, 401) };
  if (!isSuperAdmin(actor)) return { res: json({ error: 'Only the Super Admin can do this.' }, 403) };
  if (!(await adminCardV2On(env))) return { res: switchedOff() };
  try { return { body: (await readJson(request)) ?? {} }; } catch { return { res: json({ error: 'That request can’t be read.' }, 400) }; }
}

async function archiveCard({ env, actor, request }) {
  const g = await guard(env, actor, request);
  if (g.res) return g.res;
  const signupId = String(g.body.signupId ?? '');
  if (!UUID.test(signupId)) return json({ error: 'That sign-up can’t be found.' }, 400);
  const archived = g.body.archived !== false;
  let r;
  try {
    [r] = await env.DB.batch([
      env.DB.prepare('update onboarding_signups set archived_at = ?2 where id = ?1').bind(signupId, archived ? nowIso() : null),
      onboardingAudit(env, actor.id, archived ? 'archive' : 'unarchive', signupId),
    ]);
  } catch (e) {
    if (missingColumn(e)) return json({ error: 'Archiving isn’t ready yet (its database update hasn’t run).' }, 409);
    throw e;
  }
  if (!r.meta.changes) return json({ error: 'That sign-up isn’t there any more.' }, 404);
  return json({ ok: true, archived });
}

async function resendEmail({ env, actor, request }) {
  const g = await guard(env, actor, request);
  if (g.res) return g.res;
  const signupId = String(g.body.signupId ?? '');
  const email = String(g.body.email ?? '');
  if (!UUID.test(signupId)) return json({ error: 'That sign-up can’t be found.' }, 400);
  if (!RESENDABLE.has(email)) return json({ error: 'That email isn’t set up to send from here yet.' }, 400);
  // Email 1 is the invite: the same email, the same link (not a fresh one), through the same sender path. Only an invited,
  // unarchived card, and the card's 10-minute send slot is claimed before sending (review M2; senders.js claimSendSlot).
  const r = await inviteCard(env, actor, signupId, false, { audit: 'resend', detail: { series: email }, requireInvited: true });
  return json(r.body, r.status);
}

async function bulkInvite({ env, actor, request }) {
  const g = await guard(env, actor, request);
  if (g.res) return g.res;
  const raw = Array.isArray(g.body.signupIds) ? g.body.signupIds : null;
  if (!raw || !raw.length) return json({ error: 'Pick at least one card.' }, 400);
  const ids = [...new Set(raw.map(String))];
  if (ids.some((id) => !UUID.test(id))) return json({ error: 'One of those sign-ups can’t be found.' }, 400);
  if (ids.length > BULK_MAX) return json({ error: `Pick at most ${BULK_MAX} cards at a time.`, code: 'too_many' }, 400);
  let rows;
  try {
    ({ results: rows } = await env.DB.prepare(`select id, status, archived_at, (select enabled from community_modules where id = 'approve_after_signup') as approve_on from onboarding_signups where id in (${ids.map((_, i) => '?' + (i + 1)).join(', ')})`).bind(...ids).all());
  } catch (e) {
    if (missingColumn(e)) return json({ error: 'Bulk invite isn’t ready yet (its database update hasn’t run).' }, 409);
    throw e;
  }
  const byId = new Map(rows.map((r) => [r.id, r]));
  const sent = [], failed = [], skipped = [];
  let stop = false;
  // Review M1: the settings every invite shares (Brevo's room, the layout and signature, tracking) are read once here.
  const settings = await inviteSettings(env);
  for (const id of ids) {
    const row = byId.get(id);
    if (stop || !row || row.archived_at || !['new', 'invited'].includes(row.status)) { skipped.push(id); continue; }
    // The same rule as one card's "Invite again": an invited card gets a fresh link (cloudflareOnboarding.ts inviteSignup).
    const r = await inviteCard(env, actor, id, row.status === 'invited', { audit: null, settings, answerCard: false, approves: row.approve_on === 1 });
    if (r.status === 200) sent.push(id);
    else if (['rate_limited', 'archived', 'not_invited'].includes(r.body?.code)) skipped.push(id);
    else { failed.push(id); if (r.status === 429 || r.status === 503) stop = true; }
  }
  await onboardingAudit(env, actor.id, 'bulk_invite', null, { asked: ids.length, sent: sent.length, failed: failed.length, skipped: skipped.length, ids: sent }).run();
  return json({ ok: true, asked: ids.length, sent, failed, skipped });
}

export const invitationCardRoutes = [
  // module admin_card_v2: moduleGate.js SEEDED_OFF answers 404 for these while migration 0064 hasn't made the switch row.
  { method: 'POST', path: '/admin/onboarding/archive', module: 'admin_card_v2', allow: anyone, handler: archiveCard },
  { method: 'POST', path: '/admin/onboarding/resend', module: 'admin_card_v2', allow: anyone, handler: resendEmail },
  { method: 'POST', path: '/admin/onboarding/bulk-invite', module: 'admin_card_v2', allow: anyone, handler: bulkInvite },
];
