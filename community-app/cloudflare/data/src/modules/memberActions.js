// Member actions (MEM-001; owner decisions 2026-12-19; migrations/0069_member_actions.sql). Switch member_actions, off to
// start; a missing row reads as off, and while it is off nothing here changes anything, visibility included.
//
// What the Super Admin can do from Admin › Members, each with a confirm step in the app and an audit line (ids and counts
// only, R-003) on the member's activity record (area 'member_activity', target the member, action one of ACTIVITY):
// - Hibernate: hidden from the community everywhere, data kept. Signing in again, or Wake, brings everything back.
// - Suspend, by level (LEVELS): a reminder (L1, not a sanction), a formal warning (L2), a timed suspension (L3: 7 days, 30
//   on a repeat, lifts by itself) or an immediate hold pending review (L4). L3 and L4 hide the member like hibernation,
//   end every session and refuse sign-in with a suspension notice (its reason, and how to reach support).
// - Delete (L5): removal. Everything the member made goes (posts, comments, uploads in R2, DMs they sent, reactions,
//   follows, Rough Cuts entries, their onboarding card and its photo...). Credits on other people's projects keep the
//   name as plain text, pointing to nothing. Irreversible; the typed name or DELETE confirms it.
//
// "Removed from the community" is one shared rule: profiles.trashed_at, which every listing, feed, search, profile page,
// mention and card already reads. member_actions sets it only when it is empty and records that it did (hid_profile), so
// Wake and Lift clear only what member_actions set. Never page by page.
//
// The always-on AI Moderator (owner's decision): on its own it may give L1, L2 and an immediate 7-day L4 hold. Anything
// else it asks for (an L3 suspension, a longer hold, a removal) is queued as a proposal for a person to confirm. Every AI
// action is recorded with actor "AI Moderator" and its reason. Every sanction, by the AI or a person, notifies every
// moderator, admin and Super Admin in the app (one alert each). A member can appeal a sanction within APPEAL_DAYS; someone other than whoever
// applied it decides, and an AI sanction always goes to a person. Suspending a Super Admin waits for a second Super Admin.
import { superAdmin, moderator, anyone, member } from '../policies.js';
import { kitModuleOn } from '../entitlements.js';
import { removalStatements } from './privacyCare.js';
import { json, readJson, nowIso, HttpError } from '../http.js';
import { auditStatement } from '../audit.js';
import { notifyStatements } from '../notify.js';
import { btrim } from '../rules/profile.js';
import { eraseStatements } from './operations.js';
import { deleteCardPhoto } from './frontDoorV2.js';
import { sendMemberActionEmailNow, siteUrl } from './senders.js';
import { sha256Hex } from '../actor.js';

export const MODULE = 'member_actions';
export const APPEAL_DAYS = 14;
export const AI_HOLD_DAYS = 7;
export const L3_FIRST_DAYS = 7;
export const L3_REPEAT_DAYS = 30;
const DAY = 86400e3;

/** The levels, as the Moderation Guidelines page and the app show them. Stable keys. */
export const LEVELS = [
  { level: 1, key: 'reminder', sanction: false, hides: false },
  { level: 2, key: 'warning', sanction: true, hides: false },
  { level: 3, key: 'timed_suspension', sanction: true, hides: true, days: [L3_FIRST_DAYS, L3_REPEAT_DAYS] },
  { level: 4, key: 'hold', sanction: true, hides: true },
  { level: 5, key: 'removal', sanction: true, hides: true },
];
/** Reason presets (every sanction needs one). L4 is for the four serious ones. Stable keys. */
export const REASONS = ['kindness_code', 'under_review', 'threats', 'sexual_misconduct', 'unsafe_work_pressure', 'hate_speech', 'other'];
export const L4_REASONS = ['threats', 'sexual_misconduct', 'unsafe_work_pressure', 'hate_speech', 'under_review'];

/**
 * The activity types written to audit_log.action (area 'member_activity', target_kind 'member', target_id the member).
 * Keep these values stable: the member activity page filters on them.
 */
export const ACTIVITY = {
  reminder: 'member_reminder',
  warning: 'member_warning',
  suspended: 'member_suspended',
  hold: 'member_hold',
  pendingConfirm: 'member_suspension_pending_confirm',
  proposed: 'member_sanction_proposed',
  proposalConfirmed: 'member_proposal_confirmed',
  proposalRejected: 'member_proposal_rejected',
  lifted: 'member_suspension_lifted',
  expired: 'member_suspension_expired',
  hibernated: 'member_hibernated',
  woken: 'member_woken',
  removed: 'member_removed',
  appealFiled: 'member_appeal_filed',
  appealUpheld: 'member_appeal_upheld',
  appealOverturned: 'member_appeal_overturned',
  emailApproval: 'member_email_approval',
};
export const AREA = 'member_activity';
export const AI_LABEL = 'AI Moderator';
// Everyone on staff (owner, 2026-12-19): moderators, admins and Super Admins. The data service has no separate 'admin'
// platform role today (0001_core.sql allows member, moderator, super_admin), so 'admin' matches nobody until one exists.
export const STAFF_ROLES = ['moderator', 'admin', 'super_admin'];
const STAFF = `(${STAFF_ROLES.map((r) => `'${r}'`).join(', ')})`;
const EMAILS = ['member_hibernated', 'member_suspended', 'member_deleted'];

const refused = (message, status = 400) => json({ error: 'refused', errors: [message] }, status);
const isId = (s) => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);
const after = (ms, from = Date.now()) => new Date(from + ms).toISOString();

/** The switch, strict: on only when its row says so (a missing row, or no table yet, reads as off). */
export async function memberActionsOn(env) {
  try {
    return (await env.DB.prepare("select enabled from community_modules where id = 'member_actions'").first())?.enabled === 1;
  } catch { return false; }
}

/** The error sign-in gives a suspended member: the app shows the suspension notice from its code and reason. */
export class SuspendedError extends HttpError {
  constructor(reason, until) { super(403, 'account_suspended'); this.reason = reason ?? null; this.until = until ?? null; }
}
/** The address fragment a redirecting sign-in adds for the notice (#ifc_error=account_suspended&ifc_reason=...). */
export const suspendedFragment = (e) => 'ifc_error=account_suspended' + (e?.reason ? '&ifc_reason=' + encodeURIComponent(e.reason) : '')
  + (e?.until ? '&ifc_until=' + encodeURIComponent(e.until) : '');

// Visibility ----------------------------------------------------------------------------------------------------------

/** Statements that hide a member (the shared trashed_at rule) and end every session. wasHidden: trashed_at was already set. */
const hideStatements = (env, id, by, at) => [
  env.DB.prepare('update profiles set trashed_at = ?2, trashed_by = ?3 where id = ?1 and trashed_at is null').bind(id, at, by ?? null),
  env.DB.prepare('delete from sessions where profile_id = ?1').bind(id),
];
/** Statements that undo what member_actions set: trashed_at only when it set it, then its status row. */
const unhideStatements = (env, id) => [
  env.DB.prepare('update profiles set trashed_at = null, trashed_by = null where id = ?1 and exists (select 1 from member_status s where s.profile_id = ?1 and s.hid_profile = 1)').bind(id),
  env.DB.prepare('delete from member_status where profile_id = ?1').bind(id),
];
const statusStatement = (env, id, state, sanctionId, hid, by, ai, at) => env.DB.prepare(`insert into member_status (profile_id, state, sanction_id, hid_profile, acted_by, acted_by_ai, acted_at)
  values (?1, ?2, ?3, ?4, ?5, ?6, ?7) on conflict (profile_id) do update set state = excluded.state, sanction_id = excluded.sanction_id,
  hid_profile = max(member_status.hid_profile, excluded.hid_profile), acted_by = excluded.acted_by, acted_by_ai = excluded.acted_by_ai, acted_at = excluded.acted_at`)
  .bind(id, state, sanctionId ?? null, hid ? 1 : 0, by ?? null, ai ? 1 : 0, at);

const activity = (env, actorId, action, target, detail) =>
  auditStatement(env, actorId ?? null, AREA, action.replace(/_/g, ' '), { kind: 'member', target, action, detail });

/** In-app notifications to everyone on staff (moderators, admins, Super Admins), one each, never email. */
async function staffNotices(env, kind, actorId, target, detail) {
  const { results } = await env.DB.prepare(`select distinct id from profiles where platform_role in ${STAFF} and deleted_at is null and trashed_at is null and is_ai = 0 and is_demo = 0`).all();
  // One alert per person, whatever roles they hold; notifyStatement never notifies the actor themselves.
  const ids = [...new Set(results.map((r) => r.id))];
  return ids.flatMap((id) => notifyStatements(env, id, kind, actorId ?? null, { detail, link: `/admin?tab=members&member=${target}` }));
}

/** Whether a template's email text is approved by the owner (no table yet: not approved). */
async function emailApproved(env, template) {
  try { return (await env.DB.prepare('select approved from member_action_emails where template = ?1').bind(template).first())?.approved === 1; } catch { return false; }
}
const queueEmail = (env, template, recipient, data) => env.DB.prepare(`insert into email_outbox (template, profile_id, application_id, data, created_at)
  select ?1, p.id, null, json_patch(json_object('firstName', coalesce(nullif(trim(substr(trim(p.display_name), 1, instr(trim(p.display_name) || ' ', ' ') - 1)), ''), 'there')), ?3), ?4
  from profiles p where p.id = ?2 and p.deleted_at is null and p.is_ai = 0`).bind(template, recipient, JSON.stringify(data ?? {}), nowIso());

/**
 * The appeal link a suspended member gets by email: they can't sign in, so the link itself proves who they are. A random
 * token is made when the email is sent (senders.js prepareEmail); only its SHA-256 is stored, on that one sanction, so it
 * works for that member and sanction only, until appeal_until (APPEAL_DAYS after the sanction), and once: filing the
 * appeal clears it (and a sanction takes one appeal). Answers the link, or null when the sanction can't be appealed.
 */
export async function issueAppealLink(env, sanctionId, site) {
  if (!isId(sanctionId)) return null;
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  const token = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  const r = await env.DB.prepare(`update member_sanctions set appeal_token_hash = ?2 where id = ?1 and level >= 2
      and status in ('active', 'lifted', 'expired') and appeal_until > ?3 and not exists (select 1 from sanction_appeals a where a.sanction_id = member_sanctions.id)`)
    .bind(sanctionId, await sha256Hex('sanction-appeal:' + token), nowIso()).run();
  return r.meta.changes === 1 ? `${trimSlash(site)}/appeal?s=${encodeURIComponent(sanctionId)}&t=${token}` : null;
}
const trimSlash = (u) => {
  // Linear scan rather than a regex: no backtracking on long runs of '/'.
  const s = String(u ?? '');
  let end = s.length;
  while (end > 0 && s.charCodeAt(end - 1) === 47) end -= 1;
  return s.slice(0, end);
};

// Sign-in -------------------------------------------------------------------------------------------------------------

/**
 * Called by every sign-in path before it lets a member in. While the switch is on: a suspended member is refused with
 * the suspension notice (a timed suspension that has run out lifts here first); a member member_actions hibernated wakes.
 * Never throws for any other reason: before the migration (no tables) it does nothing.
 */
export async function signInGate(env, profileId) {
  let row;
  try {
    row = await env.DB.prepare(`select s.state, s.sanction_id, m.reason_key, m.ends_at from member_status s left join member_sanctions m on m.id = s.sanction_id
      where s.profile_id = ?1`).bind(profileId).first();
  } catch { return; }
  if (!row || !(await memberActionsOn(env))) return;
  const at = nowIso();
  if (row.state === 'suspended') {
    if (row.ends_at && row.ends_at <= at) { await expire(env, profileId, row.sanction_id, at); return; }
    throw new SuspendedError(row.reason_key, row.ends_at);
  }
  if (row.state === 'hibernated') {
    await env.DB.batch([
      ...unhideStatements(env, profileId),
      env.DB.prepare('update member_activity set hibernated_at = null, warned_at = null, last_active_at = ?2, updated_at = ?2 where profile_id = ?1').bind(profileId, at),
      activity(env, profileId, ACTIVITY.woken, profileId, { by: 'sign_in' }),
    ]);
  }
}

/** A timed suspension or AI hold that has run out: lifted, logged as expired. */
async function expire(env, id, sanctionId, at) {
  await env.DB.batch([
    ...unhideStatements(env, id),
    env.DB.prepare("update member_sanctions set status = 'expired', closed_at = ?2 where id = ?1 and status = 'active'").bind(sanctionId, at),
    activity(env, null, ACTIVITY.expired, id, { sanction_id: sanctionId }),
  ]);
}

/** The scheduled sweep: every suspension whose time is up lifts by itself. Nothing while the switch is off. */
export async function runMemberActions(env, at = new Date()) {
  if (!(await memberActionsOn(env))) return { status: 200, body: { on: false, expired: 0 } };
  const now = at.toISOString();
  const { results } = await env.DB.prepare(`select s.profile_id, s.sanction_id from member_status s join member_sanctions m on m.id = s.sanction_id
    where s.state = 'suspended' and m.status = 'active' and m.ends_at is not null and m.ends_at <= ?1 limit 200`).bind(now).all();
  for (const r of results) await expire(env, r.profile_id, r.sanction_id, now);
  return { status: 200, body: { on: true, expired: results.length } };
}

/** Whether an email address belongs to a suspended member (invites and the front door refuse them). */
export async function suspendedEmail(env, email) {
  if (typeof email !== 'string' || !email.includes('@')) return false;
  try {
    // One read: the switch (a missing row reads off) and the member's state together.
    return Boolean(await env.DB.prepare(`select 1 from community_modules m, profiles p join member_status s on s.profile_id = p.id
      where m.id = 'member_actions' and m.enabled = 1 and lower(p.email) = lower(?1) and s.state = 'suspended'`)
      .bind(email.trim()).first());
  } catch { return false; }
}

// Applying sanctions --------------------------------------------------------------------------------------------------

async function memberRow(env, id) {
  return isId(id) ? env.DB.prepare('select id, display_name, platform_role, is_ai, is_demo, deleted_at, trashed_at from profiles where id = ?1').bind(id).first() : null;
}

/** Days for an L3: 7 the first time, 30 when the member had an L3 before. */
async function l3Days(env, id) {
  const before = await env.DB.prepare("select count(*) as n from member_sanctions where profile_id = ?1 and level = 3 and status in ('active', 'lifted', 'expired')").bind(id).first();
  return (before?.n ?? 0) > 0 ? L3_REPEAT_DAYS : L3_FIRST_DAYS;
}

function readReason(b) {
  const reason = typeof b.reason === 'string' ? b.reason : '';
  if (!REASONS.includes(reason)) return { error: 'Choose a reason.' };
  const note = btrim(typeof b.note === 'string' ? b.note : '').slice(0, 500) || null;
  if (reason === 'other' && !note) return { error: 'Say why.' };
  return { reason, note };
}

/**
 * Applies a sanction now (status 'active'), or records a reminder. by is the person's id, or null for the AI Moderator.
 * Answers the sanction's id and what happened.
 */
async function apply(env, { target, level, reason, note, by, ai, days, existingId = null }) {
  const at = nowIso();
  const id = existingId ?? crypto.randomUUID();
  const by_ = ai ? { by: 'ai_moderator', actor: AI_LABEL } : { by: 'staff' };
  if (level === 1) {
    await env.DB.batch([
      env.DB.prepare(`insert into member_sanctions (id, profile_id, level, reason_key, note, status, applied_by, applied_by_ai, created_at, starts_at, closed_at)
        values (?1, ?2, 1, ?3, ?4, 'lifted', ?5, ?6, ?7, ?7, ?7)`).bind(id, target.id, reason, note, by, ai ? 1 : 0, at),
      ...notifyStatements(env, target.id, 'moderation_reminder', null, { detail: reason, link: '/guidelines' }),
      activity(env, by, ACTIVITY.reminder, target.id, { level: 1, reason, sanction_id: id, ...by_ }),
    ]);
    return { id, level: 1, status: 'reminded' };
  }
  const hides = level >= 3;
  const ends = days ? after(days * DAY) : null;
  const wasHidden = Boolean(target.trashed_at);
  const action = level === 2 ? ACTIVITY.warning : level === 3 ? ACTIVITY.suspended : ACTIVITY.hold;
  const statements = [existingId
    // A confirmed proposal (or a Super Admin's suspension confirmed by a second one) becomes the active record, applied by
    // the person who confirmed it; applied_by_ai keeps where it came from.
    ? env.DB.prepare(`update member_sanctions set status = 'active', applied_by = ?2, days = ?3, starts_at = ?4, ends_at = ?5, appeal_until = ?6 where id = ?1`)
      .bind(id, by, days ?? null, at, ends, after(APPEAL_DAYS * DAY))
    : env.DB.prepare(`insert into member_sanctions (id, profile_id, level, reason_key, note, status, applied_by, applied_by_ai, days, created_at, starts_at, ends_at, appeal_until)
      values (?1, ?2, ?3, ?4, ?5, 'active', ?6, ?7, ?8, ?9, ?9, ?10, ?11)`)
      .bind(id, target.id, level, reason, note, by, ai ? 1 : 0, days ?? null, at, ends, after(APPEAL_DAYS * DAY))];
  if (hides) {
    // A suspension replaces an earlier one (it stays on the record, closed).
    statements.push(env.DB.prepare("update member_sanctions set status = 'lifted', closed_at = ?3 where profile_id = ?1 and id <> ?2 and status = 'active' and level >= 3").bind(target.id, id, at));
    statements.push(...hideStatements(env, target.id, by, at), statusStatement(env, target.id, 'suspended', id, !wasHidden, by, ai, at));
  } else {
    statements.push(...notifyStatements(env, target.id, 'moderation_warning', null, { detail: reason, link: '/me/sanctions' }));
  }
  statements.push(activity(env, by, action, target.id, { level, reason, sanction_id: id, days: days ?? null, ...by_ }));
  statements.push(...(await staffNotices(env, 'member_sanctioned', by, target.id, `L${level}:${reason}`)));
  // The suspension email (L3 and L4), only once the owner has approved its text.
  if (hides && (await emailApproved(env, 'member_suspended'))) statements.push(queueEmail(env, 'member_suspended', target.id, { reason, until: ends, level, sanctionId: id }));
  await env.DB.batch(statements);
  return { id, level, status: 'active', ends_at: ends };
}

/** A sanction a person must confirm: the AI's proposals, and any suspension of a Super Admin (a second Super Admin). */
async function queue(env, { target, level, reason, note, by, ai, days, status }) {
  const id = crypto.randomUUID();
  const at = nowIso();
  await env.DB.batch([
    env.DB.prepare(`insert into member_sanctions (id, profile_id, level, reason_key, note, status, applied_by, applied_by_ai, days, created_at)
      values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`).bind(id, target.id, level, reason, note, status, by, ai ? 1 : 0, days ?? null, at),
    activity(env, by, status === 'proposed' ? ACTIVITY.proposed : ACTIVITY.pendingConfirm, target.id,
      { level, reason, sanction_id: id, days: days ?? null, ...(ai ? { by: 'ai_moderator', actor: AI_LABEL } : { by: 'staff' }) }),
    ...(await staffNotices(env, status === 'proposed' ? 'sanction_proposed' : 'sanction_needs_confirm', by, target.id, `L${level}:${reason}`)),
  ]);
  return { id, level, status };
}

const NOT_FOR = (actor, p) => {
  if (!p || p.deleted_at) return ['Choose a member.', 404];
  if (p.is_ai === 1) return ['That account can’t be changed here.', 400];
  if (actor && p.id === actor.id) return ['You can’t do that to your own account.', 400];
  return null;
};

/** POST /admin/members/:id/suspend { level 1-4, reason, note } (Super Admin). */
async function suspend({ env, actor, request, params }) {
  if (actor.viewAs) return refused('Exit View as first.', 403);
  const b = await readJson(request);
  const level = Number(b.level);
  if (![1, 2, 3, 4].includes(level)) return refused('Choose a level.');
  const r = readReason(b);
  if (r.error) return refused(r.error);
  if (level === 4 && !L4_REASONS.includes(r.reason)) return refused('An immediate hold is for threats, sexual misconduct, unsafe-work pressure, hate speech, or a review.');
  const p = await memberRow(env, params.id);
  const no = NOT_FOR(actor, p);
  if (no) return refused(...no);
  const days = level === 3 ? await l3Days(env, p.id) : null;
  if (p.platform_role === 'super_admin' && level >= 2) {
    return json(await queue(env, { target: p, level, reason: r.reason, note: r.note, by: actor.id, ai: false, days, status: 'pending_confirm' }), 202);
  }
  return json(await apply(env, { target: p, level, reason: r.reason, note: r.note, by: actor.id, ai: false, days }));
}

/** POST /admin/sanctions/:id/confirm { confirm_text? } (Super Admin): applies a proposal, or a Super Admin's suspension (a second Super Admin). */
async function confirmSanction({ env, actor, request, params }) {
  if (actor.viewAs) return refused('Exit View as first.', 403);
  const s = isId(params.id) ? await env.DB.prepare('select * from member_sanctions where id = ?1').bind(params.id).first() : null;
  if (!s || !['proposed', 'pending_confirm'].includes(s.status)) return refused('Nothing to confirm.', 404);
  if (s.status === 'pending_confirm' && s.applied_by === actor.id) return refused('A second Super Admin has to confirm this.', 403);
  const p = await memberRow(env, s.profile_id);
  const no = NOT_FOR(actor, p);
  if (no) return refused(...no);
  if (s.level === 5) {
    if (p.platform_role === 'super_admin') return refused('A Super Admin can’t be deleted. Change their role first.');
    const b = await readJson(request);
    const typed = btrim(typeof b.confirm_text === 'string' ? b.confirm_text : '');
    if (!(typed === 'DELETE' || (typed && typed.toLowerCase() === btrim(p.display_name ?? '').toLowerCase()))) return refused('Type the member’s name, or DELETE, to confirm.');
    await activity(env, actor.id, ACTIVITY.proposalConfirmed, p.id, { sanction_id: s.id, level: 5 }).run();
    return removeMember(env, actor, p, typed, s.reason_key);
  }
  await activity(env, actor.id, ACTIVITY.proposalConfirmed, p.id, { sanction_id: s.id, level: s.level }).run();
  if (s.level === 1) {
    await env.DB.prepare('delete from member_sanctions where id = ?1').bind(s.id).run();
    return json(await apply(env, { target: p, level: 1, reason: s.reason_key, note: s.note, by: actor.id, ai: s.applied_by_ai === 1 }));
  }
  const days = s.level === 3 ? await l3Days(env, p.id) : s.days;
  return json(await apply(env, { target: p, level: s.level, reason: s.reason_key, note: s.note, by: actor.id, ai: false, days, existingId: s.id }));
}

/** POST /admin/sanctions/:id/reject (Super Admin): a proposal or pending confirm goes, nothing applied. */
async function rejectSanction({ env, actor, params }) {
  if (actor.viewAs) return refused('Exit View as first.', 403);
  const s = isId(params.id) ? await env.DB.prepare('select id, profile_id, level, status from member_sanctions where id = ?1').bind(params.id).first() : null;
  if (!s || !['proposed', 'pending_confirm'].includes(s.status)) return refused('Nothing to reject.', 404);
  await env.DB.batch([
    env.DB.prepare("update member_sanctions set status = 'rejected', closed_at = ?2, closed_by = ?3 where id = ?1").bind(s.id, nowIso(), actor.id),
    activity(env, actor.id, ACTIVITY.proposalRejected, s.profile_id, { sanction_id: s.id, level: s.level }),
  ]);
  return json({ id: s.id, status: 'rejected' });
}

/** POST /admin/members/:id/lift (Super Admin): the member's suspension ends now. */
async function lift({ env, actor, params }) {
  if (actor.viewAs) return refused('Exit View as first.', 403);
  const p = await memberRow(env, params.id);
  if (!p || p.deleted_at) return refused('Choose a member.', 404);
  const st = await env.DB.prepare("select sanction_id from member_status where profile_id = ?1 and state = 'suspended'").bind(p.id).first();
  if (!st) return refused('That member isn’t suspended.');
  const at = nowIso();
  await env.DB.batch([
    ...unhideStatements(env, p.id),
    env.DB.prepare("update member_sanctions set status = 'lifted', closed_at = ?2, closed_by = ?3 where id = ?1 and status = 'active'").bind(st.sanction_id, at, actor.id),
    activity(env, actor.id, ACTIVITY.lifted, p.id, { sanction_id: st.sanction_id }),
  ]);
  return json({ id: p.id, suspended: false });
}

// AI Moderator --------------------------------------------------------------------------------------------------------

/** Constant-time comparison of two strings of the same length. */
function sameText(a, b) {
  let d = 0;
  for (let i = 0; i < a.length; i += 1) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/** Constant-time comparison of the AI Moderator's key. */
function sameKey(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length || a.length < 32) return false;
  let d = 0;
  for (let i = 0; i < a.length; i += 1) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/**
 * POST /moderation/ai/actions { member_id, level, reason, note?, days? } with X-AI-Moderator-Key: the always-on AI
 * Moderator. It applies L1, L2 and a 7-day L4 hold itself (an L4 is always 7 days when the AI applies it); anything else
 * is queued as a proposal for a person to confirm. 404 while the key isn't configured.
 */
async function aiAction({ env, request }) {
  if (!env.AI_MODERATOR_KEY) return json({ error: 'not_set_up' }, 404);
  if (!sameKey(request.headers.get('X-AI-Moderator-Key') ?? '', env.AI_MODERATOR_KEY)) return json({ error: 'forbidden' }, 403);
  const b = await readJson(request);
  const level = Number(b.level);
  if (![1, 2, 3, 4, 5].includes(level)) return refused('Choose a level.');
  const r = readReason(b);
  if (r.error) return refused(r.error);
  const p = await memberRow(env, b.member_id);
  const no = NOT_FOR(null, p);
  if (no) return refused(...no);
  if (p.platform_role !== 'member') {
    return json(await queue(env, { target: p, level, reason: r.reason, note: r.note, by: null, ai: true, days: null, status: 'proposed' }), 202);
  }
  if (level === 1 || level === 2) return json(await apply(env, { target: p, level, reason: r.reason, note: r.note, by: null, ai: true }));
  if (level === 4 && L4_REASONS.includes(r.reason) && (b.days === undefined || Number(b.days) <= AI_HOLD_DAYS)) {
    return json(await apply(env, { target: p, level: 4, reason: r.reason, note: r.note, by: null, ai: true, days: AI_HOLD_DAYS }));
  }
  const days = level === 3 ? await l3Days(env, p.id) : null;
  return json(await queue(env, { target: p, level, reason: r.reason, note: r.note, by: null, ai: true, days, status: 'proposed' }), 202);
}

// Appeals -------------------------------------------------------------------------------------------------------------

async function file(env, s, message, filedBy) {
  const id = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare('insert into sanction_appeals (id, sanction_id, profile_id, message, filed_by, created_at) values (?1, ?2, ?3, ?4, ?5, ?6)')
      .bind(id, s.id, s.profile_id, message, filedBy, nowIso()),
    // The emailed link is single-use: once an appeal is filed (by any route) it no longer works.
    env.DB.prepare('update member_sanctions set appeal_token_hash = null where id = ?1').bind(s.id),
    activity(env, filedBy, ACTIVITY.appealFiled, s.profile_id, { sanction_id: s.id, appeal_id: id }),
    ...(await staffNotices(env, 'sanction_appeal', filedBy, s.profile_id, `L${s.level}`)),
  ]);
  return { id, sanction_id: s.id };
}
async function appealable(env, sanctionId) {
  const s = isId(sanctionId) ? await env.DB.prepare('select * from member_sanctions where id = ?1').bind(sanctionId).first() : null;
  if (!s || s.level < 2 || !['active', 'lifted', 'expired'].includes(s.status) || !s.appeal_until) return [null, 'Nothing to appeal.'];
  if (s.appeal_until < nowIso()) return [null, `Appeals close ${APPEAL_DAYS} days after a sanction.`];
  if (await env.DB.prepare('select 1 from sanction_appeals where sanction_id = ?1').bind(s.id).first()) return [null, 'This was already appealed.'];
  return [s, null];
}
const readMessage = (b) => btrim(typeof b.message === 'string' ? b.message : '').slice(0, 2000);

/** POST /me/sanctions/:id/appeal { message } (the member): within APPEAL_DAYS. */
async function appealMine({ env, actor, request, params }) {
  if (!(await memberActionsOn(env))) return json({ error: 'module_off' }, 404);
  const [s, why] = await appealable(env, params.id);
  if (!s || s.profile_id !== actor.id) return refused(why ?? 'Nothing to appeal.', 404);
  const message = readMessage(await readJson(request));
  if (!message) return refused('Say why.');
  return json(await file(env, s, message, actor.id));
}

/** GET /me/sanctions (the member): their own warnings and suspensions, and whether each can still be appealed. */
async function mySanctions({ env, actor }) {
  if (!(await memberActionsOn(env))) return json({ on: false, sanctions: [] });
  const { results } = await env.DB.prepare(`select m.id, m.level, m.reason_key, m.status, m.created_at, m.ends_at, m.appeal_until,
      (select 1 from sanction_appeals a where a.sanction_id = m.id) as appealed from member_sanctions m
    where m.profile_id = ?1 and m.level >= 2 and m.status in ('active', 'lifted', 'expired', 'overturned') order by m.created_at desc`).bind(actor.id).all();
  return json({ on: true, sanctions: results.map((r) => ({ ...r, appealed: r.appealed === 1, can_appeal: !r.appealed && r.appeal_until >= nowIso() })) });
}

/** POST /sanctions/:id/appeal-by-link { token, message } (anyone holding the emailed link): a suspended member's appeal. */
async function appealByLink({ env, request, params }) {
  const b = await readJson(request);
  const token = typeof b.token === 'string' && /^[0-9a-f]{48}$/.test(b.token) ? b.token : null;
  const stored = isId(params.id) ? await env.DB.prepare('select appeal_token_hash from member_sanctions where id = ?1').bind(params.id).first() : null;
  const given = token ? await sha256Hex('sanction-appeal:' + token) : '';
  if (!stored?.appeal_token_hash || !token || !sameText(given, stored.appeal_token_hash)) return refused('This appeal link isn’t valid.', 403);
  const [s, why] = await appealable(env, params.id);
  if (!s) return refused(why, 404);
  const message = readMessage(b);
  if (!message) return refused('Say why.');
  return json(await file(env, s, message, null));
}

/** POST /admin/sanctions/:id/appeal { message } (moderators, Super Admin): an appeal a suspended member sent support. */
async function appealOnBehalf({ env, actor, request, params }) {
  const [s, why] = await appealable(env, params.id);
  if (!s) return refused(why, 404);
  const message = readMessage(await readJson(request));
  if (!message) return refused('Say why.');
  return json(await file(env, s, message, actor.id));
}

/** POST /admin/appeals/:id/decide { outcome: upheld | overturned } (moderators, Super Admin): never whoever applied it. */
async function decideAppeal({ env, actor, request, params }) {
  if (actor.viewAs) return refused('Exit View as first.', 403);
  const a = isId(params.id) ? await env.DB.prepare(`select a.id, a.sanction_id, a.profile_id, a.outcome, m.applied_by, m.applied_by_ai, m.status
      from sanction_appeals a join member_sanctions m on m.id = a.sanction_id where a.id = ?1`).bind(params.id).first() : null;
  if (!a || a.outcome) return refused('Nothing to decide.', 404);
  if (a.applied_by === actor.id) return refused('Someone other than whoever applied it decides the appeal.', 403);
  if (a.profile_id === actor.id) return refused('You can’t decide your own appeal.', 403);
  const b = await readJson(request);
  if (!['upheld', 'overturned'].includes(b.outcome)) return refused('Choose upheld or overturned.');
  const at = nowIso();
  const statements = [
    env.DB.prepare('update sanction_appeals set outcome = ?2, decided_by = ?3, decided_at = ?4 where id = ?1').bind(a.id, b.outcome, actor.id, at),
    activity(env, actor.id, b.outcome === 'upheld' ? ACTIVITY.appealUpheld : ACTIVITY.appealOverturned, a.profile_id,
      { sanction_id: a.sanction_id, appeal_id: a.id, ai_sanction: a.applied_by_ai === 1 }),
  ];
  if (b.outcome === 'overturned') {
    statements.push(env.DB.prepare("update member_sanctions set status = 'overturned', closed_at = ?2, closed_by = ?3 where id = ?1").bind(a.sanction_id, at, actor.id));
    const st = await env.DB.prepare("select 1 from member_status where profile_id = ?1 and sanction_id = ?2 and state = 'suspended'").bind(a.profile_id, a.sanction_id).first();
    if (st) statements.push(...unhideStatements(env, a.profile_id));
  }
  await env.DB.batch(statements);
  return json({ id: a.id, outcome: b.outcome });
}

// Hibernate -----------------------------------------------------------------------------------------------------------

/** POST /admin/members/:id/hibernate (Super Admin): hidden everywhere, data kept; signing in again or Wake brings it back. */
async function hibernate({ env, actor, params }) {
  if (actor.viewAs) return refused('Exit View as first.', 403);
  const p = await memberRow(env, params.id);
  const no = NOT_FOR(actor, p);
  if (no) return refused(...no);
  if (p.platform_role === 'super_admin') return refused('A Super Admin can’t be hibernated. Change their role first.');
  if (await env.DB.prepare('select 1 from member_status where profile_id = ?1').bind(p.id).first()) return refused('That member is already hibernated or suspended.');
  const at = nowIso();
  await env.DB.batch([
    ...hideStatements(env, p.id, actor.id, at),
    env.DB.prepare(`insert into member_activity (profile_id, last_active_at, hibernated_at, updated_at) values (?1, ?2, ?2, ?2)
      on conflict (profile_id) do update set hibernated_at = excluded.hibernated_at, updated_at = excluded.updated_at`).bind(p.id, at),
    statusStatement(env, p.id, 'hibernated', null, !p.trashed_at, actor.id, false, at),
    activity(env, actor.id, ACTIVITY.hibernated, p.id, { by: 'staff' }),
    ...((await emailApproved(env, 'member_hibernated')) ? [queueEmail(env, 'member_hibernated', p.id, {})] : []),
  ]);
  return json({ id: p.id, status: 'hibernated' });
}

/** POST /admin/members/:id/wake (Super Admin). */
async function wake({ env, actor, params }) {
  if (actor.viewAs) return refused('Exit View as first.', 403);
  const p = await memberRow(env, params.id);
  if (!p || p.deleted_at) return refused('Choose a member.', 404);
  if (!(await env.DB.prepare("select 1 from member_status where profile_id = ?1 and state = 'hibernated'").bind(p.id).first())) return refused('That member isn’t hibernated.');
  await env.DB.batch([
    ...unhideStatements(env, p.id),
    env.DB.prepare('update member_activity set hibernated_at = null, warned_at = null, updated_at = ?2 where profile_id = ?1').bind(p.id, nowIso()),
    activity(env, actor.id, ACTIVITY.woken, p.id, { by: 'staff' }),
  ]);
  return json({ id: p.id, status: 'active' });
}

// Delete (L5) ---------------------------------------------------------------------------------------------------------

/** The R2 prefixes that hold a member's uploads (the media Worker's layout), and each originals/ copy. */
export function mediaPrefixes(id, projectIds = []) {
  const own = [`pictures/profile/${id}/`, `post-images/${id}/`, `portfolio/${id}/`, `project-files/${id}/`, `feedback-files/${id}/`,
    ...projectIds.map((p) => `pictures/project/${p}/`)];
  return [...own, ...own.map((p) => `originals/${p}`)];
}
async function deletePrefix(bucket, prefix) {
  let n = 0;
  let cursor;
  do {
    const page = await bucket.list({ prefix, cursor, limit: 1000 });
    const keys = page.objects.map((o) => o.key);
    if (keys.length) { await bucket.delete(keys); n += keys.length; }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return n;
}

/**
 * The extra statements Delete runs beside the shared erase (operations.js eraseStatements), so everything the member made
 * goes, and credits on other people's projects keep only the name, as plain text.
 */
async function removalExtras(env, id, name) {
  const del = (sql) => env.DB.prepare(sql).bind(id);
  const optional = async (table, sql) => ((await env.DB.prepare("select 1 from sqlite_master where type = 'table' and name = ?1").bind(table).first()) ? [del(sql)] : []);
  return [
    // Credits on other people's projects keep the name: eraseStatements (operations.js) copies them first.
    // Projects they own (their team and pictures go with them).
    del('delete from project_follows where project_id in (select id from projects where owner_id = ?1)'),
    del('delete from projects where owner_id = ?1'),
    del('delete from direct_messages where sender_id = ?1'),
    del('delete from comment_reactions where profile_id = ?1'),
    del('delete from direct_message_reactions where profile_id = ?1'),
    del('delete from poll_votes where profile_id = ?1'),
    del('delete from project_follows where profile_id = ?1'),
    del('delete from connections where requester_id = ?1 or addressee_id = ?1'),
    del('delete from rough_cut_event_entries where member_id = ?1'),
    del('delete from member_badges where profile_id = ?1'),
    del('delete from notifications where profile_id = ?1 or actor_id = ?1'),
    del("delete from email_outbox where profile_id = ?1 and status = 'queued'"),
    del('delete from sanction_appeals where profile_id = ?1'),
    del('delete from member_sanctions where profile_id = ?1'),
    del('delete from member_status where profile_id = ?1'),
    ...(await optional('member_activity', 'delete from member_activity where profile_id = ?1')),
    ...(await optional('passkeys', 'delete from passkeys where profile_id = ?1')),
  ];
}

async function removeMember(env, actor, p, confirmText, reason = null) {
  const typed = btrim(typeof confirmText === 'string' ? confirmText : '');
  if (!(typed === 'DELETE' || (typed && typed.toLowerCase() === btrim(p.display_name ?? '').toLowerCase()))) {
    return refused('Type the member’s name, or DELETE, to confirm.');
  }
  const id = p.id;
  const address = (await env.DB.prepare('select email from profiles where id = ?1').bind(id).first())?.email;
  const name = btrim(p.display_name ?? '') || 'Member';
  const owned = (await env.DB.prepare('select id from projects where owner_id = ?1').bind(id).all()).results.map((r) => r.id);
  // erase_everywhere (PRIV-001): a card tied to another member's account is theirs, even with this address on it.
  const ownOnly = (await kitModuleOn(env, 'erase_everywhere')) ? ' and (profile_id is null or profile_id = ?1)' : '';
  const cards = (await env.DB.prepare(`select photo_key from onboarding_signups where (profile_id = ?1 or lower(email) = (select lower(email) from profiles where id = ?1))${ownOnly}`).bind(id).all()).results;
  const counts = {
    posts: (await env.DB.prepare('select count(*) as n from posts where author_id = ?1').bind(id).first()).n,
    comments: (await env.DB.prepare('select count(*) as n from comments where author_id = ?1').bind(id).first()).n,
    messages: (await env.DB.prepare('select count(*) as n from direct_messages where sender_id = ?1').bind(id).first()).n,
    projects: owned.length,
    credits_kept: (await env.DB.prepare('select count(*) as n from project_members m join projects p on p.id = m.project_id where m.profile_id = ?1 and p.owner_id <> ?1').bind(id).first()).n,
    cards: cards.length,
  };
  // The goodbye email (only once the owner approved its text) goes before the address is erased.
  if (await emailApproved(env, 'member_deleted')) await sendMemberActionEmailNow(env, 'member_deleted', id, {}).catch((e) => console.error('member_deleted email:', e?.message ?? e));
  const extras = await removalExtras(env, id, name);
  const erase = await eraseStatements(env, id);
  const prefixes = mediaPrefixes(id, owned);
  // The erase and its audit line in one batch (R-003): a crash after it can't leave a Delete unrecorded. The uploads go
  // after, best effort; their counts are in the answer.
  await env.DB.batch([
    // removal_record (PRIV-001): the address scrambled, the reason and the date, for two years. Never blocks a new sign-up.
    ...(await removalStatements(env, address, reason)),
    ...extras,
    env.DB.prepare(`delete from onboarding_signups where lower(email) = (select lower(email) from profiles where id = ?1)${ownOnly}`).bind(id),
    ...erase,
    activity(env, actor.id, ACTIVITY.removed, id, { level: 5, by: 'staff', ...counts, media_folders: prefixes.length, card_photos: cards.filter((c) => c.photo_key).length }),
  ]);
  let files = 0;
  if (env.MEDIA) for (const prefix of prefixes) files += await deletePrefix(env.MEDIA, prefix).catch((e) => { console.error('member_removed media:', e?.message ?? e); return 0; });
  let photos = 0;
  for (const c of cards) if (c.photo_key && (await deleteCardPhoto(env, c.photo_key))) photos += 1;
  return json({ id, status: 'deleted', counts: { ...counts, files, card_photos: photos } });
}

/** POST /admin/members/:id/delete { confirm_text } (Super Admin): irreversible. */
async function remove({ env, actor, request, params }) {
  if (actor.viewAs) return refused('Exit View as first.', 403);
  const b = await readJson(request);
  const p = await memberRow(env, params.id);
  const no = NOT_FOR(actor, p);
  if (no) return refused(...no);
  if (p.platform_role === 'super_admin') return refused('A Super Admin can’t be deleted. Change their role first.');
  return removeMember(env, actor, p, b.confirm_text, REASONS.includes(b.reason) ? b.reason : null);
}

// Super Admin board ---------------------------------------------------------------------------------------------------

/** GET /admin/member-actions (Super Admin): statuses, proposals, pending confirms, open appeals, emails and the levels. */
async function board({ env }) {
  const all = async (sql) => (await env.DB.prepare(sql).all()).results;
  return json({
    on: await memberActionsOn(env),
    levels: LEVELS, reasons: REASONS, l4_reasons: L4_REASONS, appeal_days: APPEAL_DAYS, ai_hold_days: AI_HOLD_DAYS,
    statuses: await all(`select s.profile_id, s.state, s.acted_at, s.acted_by_ai, m.level, m.reason_key, m.ends_at from member_status s
      left join member_sanctions m on m.id = s.sanction_id`),
    queued: await all(`select m.id, m.profile_id, p.display_name as name, m.level, m.reason_key, m.status, m.applied_by_ai, m.created_at from member_sanctions m
      join profiles p on p.id = m.profile_id where m.status in ('proposed', 'pending_confirm') order by m.created_at`),
    appeals: await all(`select a.id, a.sanction_id, a.profile_id, p.display_name as name, a.created_at, m.level, m.applied_by_ai from sanction_appeals a
      join member_sanctions m on m.id = a.sanction_id join profiles p on p.id = a.profile_id where a.outcome is null order by a.created_at`),
    emails: await all('select template, approved, approved_at from member_action_emails order by template'),
  });
}

/**
 * POST /admin/member-action-emails/:template/test (Super Admin): a sample of the email, sent only to the Super Admin who
 * asks (the owner), never to a member, approved or not. Audited.
 */
async function testEmail({ env, actor, params }) {
  if (!EMAILS.includes(params.template)) return refused('Choose an email.', 404);
  const sample = params.template === 'member_suspended'
    ? { reason: 'kindness_code', until: after(L3_FIRST_DAYS * DAY), level: 3, appealUrl: `${siteUrl(env)}/appeal` } : {};
  const r = await sendMemberActionEmailNow(env, params.template, actor.id, sample);
  await auditStatement(env, actor.id, AREA, 'member email test', { kind: 'email_template', target: params.template, action: 'member_email_test', detail: { outcome: r?.outcome ?? 'skipped' } }).run();
  return json({ template: params.template, outcome: r?.outcome ?? 'skipped' });
}

/** POST /admin/member-action-emails/:template { approved } (Super Admin): the owner's approval of an email's text. */
async function approveEmail({ env, actor, request, params }) {
  if (!EMAILS.includes(params.template)) return refused('Choose an email.', 404);
  const b = await readJson(request);
  if (typeof b.approved !== 'boolean') return refused('Say whether the text is approved.');
  await env.DB.batch([
    env.DB.prepare('update member_action_emails set approved = ?2, approved_by = ?3, approved_at = ?4 where template = ?1')
      .bind(params.template, b.approved ? 1 : 0, b.approved ? actor.id : null, b.approved ? nowIso() : null),
    auditStatement(env, actor.id, AREA, 'member email approval', { kind: 'email_template', target: params.template, action: ACTIVITY.emailApproval, detail: { approved: b.approved } }),
  ]);
  return json({ template: params.template, approved: b.approved });
}

/** While the switch is off (row present but 0) every action answers 404 module_off: nothing changes (R-001). */
const whenOn = (handler) => async (ctx) => ((await memberActionsOn(ctx.env)) ? handler(ctx) : json({ error: 'module_off', errors: ['This feature is switched off right now.'] }, 404));

export const memberActionRoutes = [
  { method: 'GET', path: '/admin/member-actions', module: MODULE, allow: superAdmin, handler: board },
  { method: 'POST', path: '/admin/member-action-emails/:template', module: MODULE, allow: superAdmin, handler: whenOn(approveEmail) },
  { method: 'POST', path: '/admin/member-action-emails/:template/test', module: MODULE, allow: superAdmin, handler: whenOn(testEmail) },
  { method: 'POST', path: '/admin/members/:id/hibernate', module: MODULE, allow: superAdmin, handler: whenOn(hibernate) },
  { method: 'POST', path: '/admin/members/:id/wake', module: MODULE, allow: superAdmin, handler: whenOn(wake) },
  { method: 'POST', path: '/admin/members/:id/suspend', module: MODULE, allow: superAdmin, handler: whenOn(suspend) },
  { method: 'POST', path: '/admin/members/:id/lift', module: MODULE, allow: superAdmin, handler: whenOn(lift) },
  { method: 'POST', path: '/admin/members/:id/delete', module: MODULE, allow: superAdmin, handler: whenOn(remove) },
  { method: 'POST', path: '/admin/sanctions/:id/confirm', module: MODULE, allow: superAdmin, handler: whenOn(confirmSanction) },
  { method: 'POST', path: '/admin/sanctions/:id/reject', module: MODULE, allow: superAdmin, handler: whenOn(rejectSanction) },
  { method: 'POST', path: '/admin/sanctions/:id/appeal', module: MODULE, allow: moderator, handler: whenOn(appealOnBehalf) },
  { method: 'POST', path: '/admin/appeals/:id/decide', module: MODULE, allow: moderator, handler: whenOn(decideAppeal) },
  { method: 'GET', path: '/me/sanctions', module: MODULE, allow: member, handler: whenOn(mySanctions) },
  { method: 'POST', path: '/me/sanctions/:id/appeal', module: MODULE, allow: member, handler: whenOn(appealMine) },
  { method: 'POST', path: '/sanctions/:id/appeal-by-link', module: MODULE, allow: anyone, handler: whenOn(appealByLink) },
  { method: 'POST', path: '/moderation/ai/actions', module: MODULE, allow: anyone, handler: whenOn(aiAction) },
];
