// Member levels for kit modules (KIT-001): requireLevel(env, actor, rule), the data service's one way to ask "may this person
// use this?". It wraps the two rules the site already has, so a module never re-implements them:
//   - the module's switch (community_modules). A kit module's MISSING row reads OFF: every new switch starts off (R-001),
//     unlike the older switches, where a missing row reads on. Its parent switch must be on too.
//   - its member level: the owner's setting in module_access when there is one, else the level in its module.json, read by
//     collectivePlus.js ruleAllows (the ladder while collective_plus is off, the separate options while it is on).
// Nothing here runs for the existing routes: only kit modules' own code calls it.
import { KIT_MODULES } from './kitModules.generated.js';
import { MODULE_CATALOG } from './moduleCatalog.js';
import { ruleAllows, TALENT_CREATOR } from './modules/collectivePlus.js';
import { json, nowIso } from './http.js';

const KIT = new Map(KIT_MODULES.map((m) => [m.id, m]));
const DEFAULT_ON = new Map(MODULE_CATALOG.modules.map((m) => [m.id, m.defaultOn]));
const isTeam = (actor) => Boolean(actor?.signedIn && !actor.viewAs && (actor.role === 'moderator' || actor.role === 'super_admin'));
const parseRule = (s) => { try { return typeof s === 'string' ? JSON.parse(s) : s ?? null; } catch { return null; } };

/**
 * Whether a switch row exists, for SEEDED_OFF (moduleGate.js) and kit modules (no row: closed for everyone, the team too).
 * A row that exists is remembered in this isolate for ROW_TTL_MS, so these
 * modules' requests don't each read it; a missing row is never remembered, so the first request after the migration
 * runs sees the new row at once. (Rows are not deleted; if one were, this isolate would notice within ROW_TTL_MS.)
 */
const ROW_TTL_MS = 60_000;
const rowsSeen = new WeakMap(); // env.DB -> Map(id -> time seen)
export async function switchRowExists(env, id) {
  let seen = rowsSeen.get(env.DB);
  if (!seen) { seen = new Map(); rowsSeen.set(env.DB, seen); }
  const at = seen.get(id);
  if (at !== undefined && Date.now() - at < ROW_TTL_MS) return true;
  const exists = Boolean(await env.DB.prepare('select 1 from community_modules where id = ?1').bind(id).first());
  if (exists) seen.set(id, Date.now()); else seen.delete(id);
  return exists;
}

/** Whether a kit module is one (for tests and the gate). */
export const isKitModule = (id) => KIT.has(id);

/** A switch's own row; a kit switch with no row is off, an older switch reads its catalog default. */
async function switchRow(env, id) {
  const row = await env.DB.prepare('select enabled from community_modules where id = ?1').bind(id).first();
  if (row) return row.enabled === 1;
  return KIT.has(id) ? false : DEFAULT_ON.get(id) !== false;
}

/** A switch's parent: a kit module's from its module.json, an existing switch's from the catalog (hierarchy.ts). */
const CATALOG_PARENT = new Map(MODULE_CATALOG.modules.map((m) => [m.id, m.parent ?? null]));
const parentOf = (id) => (KIT.has(id) ? KIT.get(id).parent ?? null : CATALOG_PARENT.get(id) ?? null);
/** Parents that never turn a child off: core areas (always on) and Grouped menu (groups decide on their own, as in the app). */
const stopsChain = (id) => !id || id.startsWith('core_') || id === 'grouped_menu';

/**
 * Whether a kit module is on: its own switch, and every switch above it, up the whole parent chain (SWITCH-CHAIN-001,
 * Dec 30: before, only one level up was read, so a grandparent switched off didn't hide the pages). Parents may be kit
 * modules or existing switches; a core area is always on. One read per level; a loop in the chain stops at the repeat.
 */
export async function kitModuleOn(env, id) {
  if (!KIT.has(id)) return false;
  const seen = new Set();
  for (let cur = id; !stopsChain(cur) && !seen.has(cur); cur = parentOf(cur)) {
    seen.add(cur);
    if (!(await switchRow(env, cur))) return false;
  }
  return true;
}

/** The rule in force for a kit module: the owner's setting (module_access), else its module.json level. */
export async function kitRule(env, id) {
  const row = await env.DB.prepare('select rule from module_access where module_id = ?1').bind(id).first();
  return parseRule(row?.rule) ?? KIT.get(id)?.rule ?? null;
}

/** The member's main level: View as, else an active grant, else their profile's level. */
async function mainTier(env, actor) {
  if (actor.viewAs) return actor.viewAs;
  if (actor.tier) return actor.tier;
  const [p, g] = await Promise.all([
    env.DB.prepare('select tier from profiles where id = ?1').bind(actor.id).first(),
    env.DB.prepare('select tier, ends_at from tier_grants where profile_id = ?1').bind(actor.id).first(),
  ]);
  if (g && (!g.ends_at || g.ends_at > nowIso())) return g.tier;
  return p?.tier ?? 'community';
}

/**
 * 'full', 'view' or 'locked' under a rule ({ kind: 'min', tier, below } or { kind: 'pick', tiers, below }). The Super
 * Admin has full use unless viewing the site as a level; a visitor counts as Community.
 */
export async function levelAccess(env, actor, rule) {
  if (!rule) return 'full';
  if (actor?.signedIn && !actor.viewAs && actor.role === 'super_admin') return 'full';
  const tier = actor?.signedIn ? await mainTier(env, actor) : 'community';
  // Extras (Collective+) are the member's own; nobody's apply while a Super Admin views the site as a level.
  const extrasOf = actor?.signedIn && !actor.viewAs ? actor.id : null;
  const allowed = await ruleAllows(env, extrasOf, tier === TALENT_CREATOR ? TALENT_CREATOR : tier, rule);
  return allowed ? 'full' : rule.below === 'view' ? 'view' : 'locked';
}

/**
 * The one check a kit module's route makes before doing anything: null to carry on, or the response to send.
 * `rule` is a kit module's id (its switch, then its level) or a rule object (a level only, e.g. one action in a module).
 *   no switch row       404 module_off for everyone, the team too (the module's tables may not exist yet)
 *   switched off        404 module_off (the team still gets through, as on every switch)
 *   signed out          401 sign_in_needed, unless the rule lets Community in
 *   level not enough    403 level_needed ('view' rules answer 403 too: a route either does the thing or it doesn't)
 */
export async function requireLevel(env, actor, rule) {
  let r = rule;
  if (typeof rule === 'string') {
    if (!KIT.has(rule)) throw new Error(`requireLevel: ${rule} is not a kit module`);
    const off = json({ error: 'module_off', errors: ['This feature is switched off right now.'] }, 404);
    // No switch row yet: closed for everyone, the team too (its tables may not exist yet). Then the team passes, as on every switch.
    if (!(await switchRowExists(env, rule))) return off;
    if (!isTeam(actor) && !(await kitModuleOn(env, rule))) return off;
    r = await kitRule(env, rule);
  }
  const access = await levelAccess(env, actor, r);
  if (access === 'full') return null;
  if (!actor?.signedIn) return json({ error: 'sign_in_needed' }, 401);
  return json({ error: 'level_needed', errors: ['Your membership level doesn’t include this yet.'] }, 403);
}
