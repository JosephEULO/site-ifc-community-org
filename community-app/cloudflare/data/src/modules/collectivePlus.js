// Collective+ levels (owner, Dec 2026; migrations/0060_collective_plus.sql; docs/collective-plus/modules/01-collective-plus-levels).
// Membership itself is always free (Community). Collective+ is the set of options on top of it: Emerging, Talent, Creator and
// Talent & Creator (Studio stays as it is). The stored level ids do not change: storyteller is Emerging, filmmaker is Creator.
//
// Switch collective_plus, off to start. While it is off every level check is the ladder it always was (each level includes
// the ones below it). On (owner, Dec 18, 2026: "Separate options"), Talent and Creator are separate: neither includes the
// other. Emerging is the base both build on, and Studio includes everything. Talent & Creator is a member's main level
// (from a grant, a plan or the profile) plus one extra: the other of the two, for a set time or with no end. The Super
// Admin gives and takes away extras here; every change is in the Audit log.
import { superAdmin, member } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';
import { auditStatement } from '../audit.js';

/** The level ladder, lowest first, as every module had it. */
export const LADDER = ['community', 'storyteller', 'talent', 'filmmaker', 'studio'];
const rank = (t) => LADDER.indexOf(t);
/** The two options that can be added to a member's main level as an extra. */
export const EXTRA_TIERS = Object.freeze(['talent', 'filmmaker']);
/** "View as" Talent & Creator (only while collective_plus is on). */
export const TALENT_CREATOR = 'talent_creator';

const refused = (message, status = 400) => json({ error: 'refused', errors: [message] }, status);
const isId = (s) => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);
const isInstant = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}.*)?$/.test(s) && !Number.isNaN(Date.parse(s));

/** One literal read of the switch, so the module-catalog test can see it is read. */
export const collectivePlusOn = async (env) => (await env.DB.prepare("select enabled from community_modules where id = 'collective_plus'").first())?.enabled === 1;

// The rules -------------------------------------------------------------------------------------------------------------

/** The ladder: the member's level is at or above the one needed. */
export const ladderMeets = (tier, needed) => !needed || rank(tier ?? 'community') >= rank(needed);

/** Separate options: whether any level a member holds gives what `needed` asks for. */
export function heldMeets(held, needed) {
  if (!needed || needed === 'community') return true;
  const has = (t) => held.includes(t);
  if (has('studio')) return true;
  if (needed === 'storyteller') return held.some((t) => t !== 'community' && rank(t) > 0);
  if (needed === 'talent') return has('talent');
  if (needed === 'filmmaker') return has('filmmaker');
  return false; // studio, or a level that doesn't exist
}

/** A module_access rule ({ kind: 'min' | 'pick', ... }) for the levels a member holds. */
export function heldAllows(held, rule) {
  if (rule.kind === 'min') return heldMeets(held, rule.tier);
  const picked = Array.isArray(rule.tiers) ? rule.tiers : [];
  return held.some((t) => picked.includes(t));
}

/** What the member is called: community, emerging, talent, creator, talent_creator or studio. */
export function optionOf(held) {
  if (held.includes('studio')) return 'studio';
  const talent = held.includes('talent');
  const creator = held.includes('filmmaker');
  if (talent && creator) return 'talent_creator';
  if (talent) return 'talent';
  if (creator) return 'creator';
  return held.includes('storyteller') ? 'emerging' : 'community';
}

/**
 * Talent, when the member pays for Collective+ Talent & Creator (PLUS-002, Dec 22, 2026): their subscription's plan is
 * talent_creator (its level is Creator) and it is what decides their level right now (no hand-set level in force, and the
 * subscription gives access: billing.js subscriptionGivesAccess, written out here).
 */
async function planExtras(env, profileId, at) {
  const paid = await env.DB.prepare(`select 1 from subscriptions s where s.profile_id = ?1 and s.plan = 'talent_creator'
    and not exists (select 1 from tier_grants g where g.profile_id = s.profile_id and (g.ends_at is null or g.ends_at > ?2))
    and (s.status in ('trialing', 'active') or (s.status = 'past_due' and s.grace_until > ?2)
      or (s.status = 'canceled' and s.current_period_end > ?2))`).bind(profileId, at).first();
  return paid ? ['talent'] : [];
}

/** The member's active extras (levels added to their main one): given by the Super Admin, or paid for (Talent & Creator). */
export async function activeExtras(env, profileId, at = nowIso()) {
  if (!profileId) return [];
  const { results } = await env.DB.prepare(`select tier from collective_plus_extras where profile_id = ?1 and revoked_at is null
    and starts_at <= ?2 and (ends_at is null or ends_at > ?2)`).bind(profileId, at).all();
  return [...new Set([...results.map((r) => r.tier), ...(await planExtras(env, profileId, at))])];
}

/**
 * The levels a member holds, or null while collective_plus is off (then the ladder decides). `tier` is the member's main
 * level as the module already worked it out; `extrasOf` is the member's id, or null when no extras apply (a Super Admin
 * viewing the site as a level, or a visitor).
 */
export async function heldTiers(env, extrasOf, tier) {
  if (!(await collectivePlusOn(env))) return null;
  if (tier === TALENT_CREATOR) return ['storyteller', 'talent', 'filmmaker'];
  return [...new Set([tier ?? 'community', ...(await activeExtras(env, extrasOf))])];
}

/** Whether a member meets a level, by whichever rule is in force. */
export async function tierMeets(env, extrasOf, tier, needed) {
  if (!needed) return true;
  const held = await heldTiers(env, extrasOf, tier);
  return held ? heldMeets(held, needed) : ladderMeets(tier, needed);
}

/** Whether a module_access rule lets a member in, by whichever rule is in force. */
export async function ruleAllows(env, extrasOf, tier, rule) {
  const held = await heldTiers(env, extrasOf, tier);
  if (held) return heldAllows(held, rule);
  return rule.kind === 'min' ? ladderMeets(tier, rule.tier) : (Array.isArray(rule.tiers) ? rule.tiers : []).includes(tier);
}

// The member's own view --------------------------------------------------------------------------------------------------

/** The main level, as private.effective_tier has it without paid plans: an active grant, else the profile's level. */
async function mainTier(env, id) {
  const [p, g] = await Promise.all([
    env.DB.prepare('select tier from profiles where id = ?1').bind(id).first(),
    env.DB.prepare('select tier, ends_at from tier_grants where profile_id = ?1').bind(id).first(),
  ]);
  if (g && (!g.ends_at || g.ends_at > nowIso())) return { tier: g.tier, ends_at: g.ends_at ?? null };
  return { tier: p?.tier ?? 'community', ends_at: null };
}

async function mine({ env, actor }) {
  // Members see Collective+ only while it is on. The Super Admin's routes below stay open while it is off, so extras can
  // be set up before launch (they change nothing until the switch is on).
  if (!(await collectivePlusOn(env))) return json({ error: 'module_off', errors: ['Collective+ is switched off right now.'] }, 404);
  const main = await mainTier(env, actor.id);
  const { results } = await env.DB.prepare(`select tier, ends_at from collective_plus_extras where profile_id = ?1 and revoked_at is null
    and starts_at <= ?2 and (ends_at is null or ends_at > ?2) order by tier`).bind(actor.id, nowIso()).all();
  const held = [...new Set([main.tier, ...results.map((r) => r.tier), ...(await planExtras(env, actor.id, nowIso()))])];
  return json({ option: optionOf(held), main: main.tier, main_ends_at: main.ends_at, extras: results });
}

// Super Admin -----------------------------------------------------------------------------------------------------------

async function listExtras({ env }) {
  const { results } = await env.DB.prepare(`select e.id, e.profile_id, p.handle, p.display_name, e.tier, e.starts_at, e.ends_at, e.source, e.note,
    e.granted_by, e.granted_at, e.revoked_at from collective_plus_extras e join profiles p on p.id = e.profile_id
    order by e.revoked_at is not null, e.granted_at desc limit 500`).all();
  return json({ extras: results });
}

async function addExtra({ env, actor, request }) {
  const b = (await readJson(request)) ?? {};
  if (!isId(b.profile_id)) return refused('Choose a member.');
  if (!EXTRA_TIERS.includes(b.tier)) return refused('Choose Talent or Creator.');
  const now = nowIso();
  const starts = b.starts_at == null || b.starts_at === '' ? now : b.starts_at;
  const ends = b.ends_at == null || b.ends_at === '' ? null : b.ends_at;
  if (!isInstant(starts) || (ends !== null && !isInstant(ends))) return refused('Give the dates as YYYY-MM-DD.');
  if (ends !== null && Date.parse(ends) <= Date.parse(starts)) return refused('The end has to come after the start.');
  const note = typeof b.note === 'string' ? b.note.trim().slice(0, 300) || null : null;
  const source = ['reward', 'plan', 'staff'].includes(b.source) ? b.source : 'staff';
  const who = await env.DB.prepare('select id, deleted_at from profiles where id = ?1').bind(b.profile_id).first();
  if (!who || who.deleted_at) return refused('That member was not found.', 404);
  const open = await env.DB.prepare(`select 1 from collective_plus_extras where profile_id = ?1 and tier = ?2 and revoked_at is null
    and (ends_at is null or ends_at > ?3)`).bind(b.profile_id, b.tier, now).first();
  if (open) return refused('That member already has this extra. Take the old one away first.');
  const id = crypto.randomUUID();
  const after = { tier: b.tier, starts_at: starts, ends_at: ends, source, note };
  await env.DB.batch([
    env.DB.prepare(`insert into collective_plus_extras (id, profile_id, tier, starts_at, ends_at, source, note, granted_by, granted_at)
      values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)`).bind(id, b.profile_id, b.tier, starts, ends, source, note, actor.id, now),
    auditStatement(env, actor.id, 'member', `Gave a Collective+ extra (${b.tier === 'talent' ? 'Talent' : 'Creator'})`,
      { kind: 'member', target: b.profile_id, action: 'collective_plus_extra_add', after }),
  ]);
  return json({ id, ...after }, 201);
}

async function revokeExtra({ env, actor, params }) {
  if (!isId(params.id)) return refused('That extra was not found.', 404);
  const row = await env.DB.prepare('select * from collective_plus_extras where id = ?1').bind(params.id).first();
  if (!row) return refused('That extra was not found.', 404);
  if (row.revoked_at) return refused('That extra was already taken away.');
  const now = nowIso();
  await env.DB.batch([
    env.DB.prepare('update collective_plus_extras set revoked_at = ?2, revoked_by = ?3 where id = ?1').bind(row.id, now, actor.id),
    auditStatement(env, actor.id, 'member', `Took away a Collective+ extra (${row.tier === 'talent' ? 'Talent' : 'Creator'})`,
      { kind: 'member', target: row.profile_id, action: 'collective_plus_extra_revoke', before: { tier: row.tier, ends_at: row.ends_at } }),
  ]);
  return json({ ok: true });
}

export const collectivePlusRoutes = [
  { method: 'GET', path: '/collective-plus/me', module: 'collective_plus', allow: member, handler: mine },
  { method: 'GET', path: '/admin/collective-plus/extras', module: 'collective_plus', allow: superAdmin, handler: listExtras },
  { method: 'POST', path: '/admin/collective-plus/extras', module: 'collective_plus', allow: superAdmin, handler: addExtra },
  { method: 'POST', path: '/admin/collective-plus/extras/:id/revoke', module: 'collective_plus', allow: superAdmin, handler: revokeExtra },
];
