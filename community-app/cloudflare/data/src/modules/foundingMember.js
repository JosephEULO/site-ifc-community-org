// Founding Member badge (switch founding_member_badge; migrations/0052_founding_member_badge.sql). A member is a Founding
// Member when their account was created before 2027-01-01T05:00:00Z, midnight in New York on Jan 1, 2027. That is worked
// out from profiles.created_at each time: no flag is stored. The Super Admin can grant it to anyone or take it from anyone
// by hand (founding_member_overrides; every grant, revoke and reset is in the audit log), and can reset a member back to
// what their join date says. The switch starts off; a missing row also reads as off. While it's off nobody is a Founding
// Member as far as anyone can read: the profile and the member cards leave the field out. AI accounts never are.
// Studio-level benefits for Founding Members are not part of this (deferred by the owner, Dec 2026).
import { superAdmin } from '../policies.js';
import { json, readJson } from '../http.js';
import { auditStatement } from '../audit.js';
import { gateOpen } from '../modules.js';

/** Midnight in New York on Jan 1, 2027 (EST, UTC-5). Accounts created before this instant are Founding Members. */
export const FOUNDING_CUTOFF = '2027-01-01T05:00:00.000Z';
const CUTOFF_MS = Date.parse(FOUNDING_CUTOFF);
const STATUSES = new Set(['granted', 'revoked', 'auto']);
const isUuid = (s) => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);

/**
 * The rule, for one member: a hand-set grant or revoke wins; otherwise the join date decides. An unreadable or missing
 * join date is not before the cutoff, so it isn't a Founding Member.
 */
export function isFoundingMember(createdAt, override = null) {
  if (override === 'granted') return true;
  if (override === 'revoked') return false;
  const t = Date.parse(typeof createdAt === 'string' ? createdAt : '');
  return Number.isFinite(t) && t < CUTOFF_MS;
}

/**
 * The pilot stage a member is in (docs/beta/BETA-PROGRAM.md, Stages): 'founding' for Founding Members (joined before the
 * cutoff, or granted by hand), 'pilot' for everyone who joins from Jan 1, 2027. Read whether or not the badge is
 * switched on: the badge switch only decides whether it is shown. Null for someone who isn't here.
 */
export async function pilotStageOf(env, profileId) {
  const p = await env.DB.prepare(`select p.created_at, p.is_ai, o.status from profiles p left join founding_member_overrides o on o.profile_id = p.id
    where p.id = ?1`).bind(profileId).first();
  if (!p) return null;
  return p.is_ai !== 1 && isFoundingMember(p.created_at, p.status ?? null) ? 'founding' : 'pilot';
}

/** The switch: on only when its row says so (it starts off; a missing row reads as off). */
export async function foundingMemberBadgeOn(env) {
  const row = await env.DB.prepare("select enabled from community_modules where id = 'founding_member_badge'").first();
  return row?.enabled === 1 && (await gateOpen(env, 'founding_member_badge'));
}

/**
 * Which of these profile rows are Founding Members right now. Each row needs id and created_at (is_ai and deleted_at are
 * read when present). An empty set while the switch is off, so callers can add the field only for members in the set.
 */
export async function foundingMembersAmong(env, people) {
  const out = new Set();
  if (!people.length || !(await foundingMemberBadgeOn(env))) return out;
  const overrides = new Map();
  const ids = people.map((p) => p.id);
  for (let i = 0; i < ids.length; i += 90) {
    const chunk = ids.slice(i, i + 90);
    const { results } = await env.DB.prepare(`select profile_id, status from founding_member_overrides where profile_id in (${chunk.map((_, k) => '?' + (k + 1)).join(',')})`)
      .bind(...chunk).all();
    for (const r of results) overrides.set(r.profile_id, r.status);
  }
  // Who joined after the cutoff but signed up on the website before it (owner, Dec 23, 2026: everyone who signed up before
  // January 1 gets the badge): the date on the sign-up card they joined with counts as well.
  const later = people.filter((p) => !overrides.has(p.id) && !isFoundingMember(p.created_at)).map((p) => p.id);
  const early = new Set();
  for (let i = 0; i < later.length; i += 90) {
    const chunk = later.slice(i, i + 90);
    const { results } = await env.DB.prepare(`select profile_id, created_at from onboarding_signups where status = 'joined' and profile_id in (${chunk.map((_, k) => '?' + (k + 1)).join(',')})`)
      .bind(...chunk).all();
    for (const r of results) if (isFoundingMember(r.created_at)) early.add(r.profile_id);
  }
  for (const p of people) {
    if (p.is_ai === 1 || p.is_ai === true || p.deleted_at) continue;
    if (isFoundingMember(p.created_at, overrides.get(p.id) ?? null) || early.has(p.id)) out.add(p.id);
  }
  return out;
}

/** The same, for one profile row: true or false. */
export async function isFoundingMemberRow(env, p) {
  return p ? (await foundingMembersAmong(env, [p])).has(p.id) : false;
}

/**
 * POST /admin/founding-member { member, status } (Super Admin only): 'granted' makes them a Founding Member whatever their
 * join date, 'revoked' takes it away whatever their join date, 'auto' goes back to the join date. Works while the switch is
 * off too, so the list can be ready before it goes on; nothing shows until then. Every change is audited with what it was
 * before and after. Answers { status, founding } (founding: what the rule now says, whether or not the switch is on).
 */
async function setFoundingMember({ env, actor, request }) {
  const b = await readJson(request);
  if (actor.viewAs) return json({ error: 'refused', errors: ['Exit View as first.'] }, 403);
  if (!isUuid(b.member) || !STATUSES.has(b.status)) return json({ error: 'refused', errors: ['Choose a member and granted, revoked or auto.'] }, 400);
  const who = await env.DB.prepare('select id, display_name, created_at, is_ai from profiles where id = ?1 and deleted_at is null').bind(b.member).first();
  if (!who || who.is_ai === 1) return json({ error: 'refused', errors: ['That member isn’t here.'] }, 404);
  const old = (await env.DB.prepare('select status from founding_member_overrides where profile_id = ?1').bind(who.id).first())?.status ?? 'auto';
  const write = b.status === 'auto'
    ? env.DB.prepare('delete from founding_member_overrides where profile_id = ?1').bind(who.id)
    : env.DB.prepare(`insert into founding_member_overrides (profile_id, status, set_by, set_at) values (?1, ?2, ?3, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
        on conflict (profile_id) do update set status = excluded.status, set_by = excluded.set_by, set_at = excluded.set_at`).bind(who.id, b.status, actor.id);
  const verb = { granted: 'Made', revoked: 'Removed', auto: 'Reset' }[b.status];
  const summary = b.status === 'granted' ? `${verb} ${who.display_name} a Founding Member`
    : b.status === 'revoked' ? `${verb} the Founding Member badge from ${who.display_name}`
      : `${verb} ${who.display_name}’s Founding Member badge to their join date`;
  await env.DB.batch([
    write,
    auditStatement(env, actor.id, 'member', summary, { kind: 'member', target: who.id, action: `founding_member_${b.status === 'auto' ? 'reset' : b.status === 'granted' ? 'grant' : 'revoke'}`,
      before: { status: old }, after: { status: b.status } }),
  ]);
  return json({ status: b.status, founding: isFoundingMember(who.created_at, b.status === 'auto' ? null : b.status) });
}

export const foundingMemberRoutes = [
  { method: 'POST', path: '/admin/founding-member', module: 'founding_member_badge', allow: superAdmin, handler: setFoundingMember },
];
