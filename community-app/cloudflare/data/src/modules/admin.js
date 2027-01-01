// The Super Admin's settings: module switches, Space settings and new Spaces, the roles editor, the audit log, adding a
// member by email invite and changing a member's sign-in email. Piece 5 of moving the app to Cloudflare. Each route
// stands in for the Supabase row rule, trigger, function or Edge Function named next to it (supabaseAdmin.ts and the
// migrations it relies on), with the same refusal words. Everything here but reading the switches is Super Admin only.
// There are no passwords on Cloudflare: members sign in with an emailed code, Google or Facebook, so an invited member
// simply signs in with the address the Super Admin gave, and "send a reset link" is refused plainly.
import { teenSwitchRefusal } from './teen.js';
import { SEEDED_OFF } from '../moduleGate.js';
import { MODULE_CATALOG } from '../moduleCatalog.js';
import { appStartsOff } from '../apps.js';
import { anyone, superAdmin } from '../policies.js';
import { serviceModuleReady } from './services.js';
import { appleSetUp } from './signinMore.js';
import { json, readJson, nowIso } from '../http.js';
import { runGreenRoomsBackfill } from './greenRooms.js';
import { auditStatement } from '../audit.js';
import { demoOn, loadProfileRow } from '../profiles.js';
import { newAccountStatements } from '../auth/accounts.js';
import { Problems, btrim, chars, handleTaken, isReservedHandle } from '../rules/profile.js';
import { cleanRichText, richTextProblems } from '../rules/content.js';
import { spaceRows, byIds } from '../posts.js';
import { ROOM_FEATURE_IDS } from './roomFeatures.js';
import { VIEW_AS_LEVELS, VIEW_AS_PLUS } from '../actor.js';
import { KIT_MODULES } from '../kitModules.generated.js';
import { isV2Category, roleCategoriesV2On, roleRowsStatements, ROLE_CATEGORIES_V2_SWITCH, v2RoleProblems } from '../roleCategoriesV2.js';

const fail = (message, status = 400) => json({ error: 'refused', errors: String(message).split('\n').filter(Boolean) }, status);
const run = async (fn) => {
  try { return await fn(); } catch (e) { if (e instanceof Problems) return fail(e.message); throw e; }
};
const refuse = (message) => { throw new Problems([message]); };
const isId = (s) => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);
const parse = (s) => { if (s == null) return null; try { return JSON.parse(s); } catch { return null; } };
const nameOf = async (env, id) => (await env.DB.prepare('select display_name from profiles where id = ?1').bind(id).first())?.display_name ?? 'a member';
const TIERS = ['community', 'storyteller', 'talent', 'filmmaker', 'studio'];
// The Room features (roomFeatures.js, Nov 29) join the four first switches; for those 8 a missing row means off.
const SPACE_MODULE_IDS = ['activity', 'events', 'members_list', 'discussions', ...ROOM_FEATURE_IDS]; // space_modules_module_id_check
const DENIED = 'Only the Super Admin can change this.';

/** A role row as supabaseAdmin.ts's RoleRow reads it. */
const roleRow = (r) => r && ({
  id: r.id, label: r.label, category_id: r.category_id, department_id: r.department_id ?? null,
  aliases: parse(r.aliases) ?? [], display_labels: parse(r.display_labels) ?? [], portfolio_sections: parse(r.portfolio_sections) ?? [],
  active: r.active === 1, custom: r.custom === 1,
});

/** One Space as the admin screens read it (ADMIN_SPACE_SELECT): every column, moderators, switches and the member count. */
async function adminSpaceRows(env, ids, withCount = true) {
  const rows = await spaceRows(env, ids);
  const counts = withCount
    ? new Map((await byIds(env, 'select space_id, count(*) as n from space_members where space_id in ({ids}) group by space_id', ids)).map((r) => [r.space_id, r.n]))
    : null;
  return ids.map((id) => rows.get(id)).filter(Boolean).map((s) => ({ ...s, ...(counts ? { space_members: [{ count: counts.get(s.id) ?? 0 }] } : {}) }));
}

// Module switches ---------------------------------------------------------------------------------------------------

/** "module switches are public": every row of community_modules (a missing row means on, demo content off). ModuleSync
 *  reads this on Cloudflare so the menu follows what the Super Admin set. */
async function moduleSwitches({ env }) {
  const { results } = await env.DB.prepare('select id, enabled from community_modules order by id').all();
  return json(results.map((r) => ({ id: r.id, enabled: r.enabled === 1 })));
}

/**
 * The module catalog for the Super Admin site (superadmin.theindiefilmcollective.org): every switch with its label,
 * description, group and default, and whether it is on now (its row, or the default when there is none). Generated
 * from the app's definitions (src/moduleCatalog.js, `pnpm gen:modules`), so both Super Admin screens list the same.
 */
async function moduleCatalog({ env }) {
  const { results } = await env.DB.prepare('select id, enabled from community_modules').all();
  const rows = new Map(results.map((r) => [r.id, r.enabled === 1]));
  const on = (id) => (rows.has(id) ? rows.get(id) : MODULE_CATALOG.modules.find((m) => m.id === id)?.defaultOn ?? true);
  // A feature counts only while the switch it folds under (its gate) is on; the data service enforces the same rule
  // (gateOpen in modules.js). Core areas and the menu groups are never gates. Its own row (`on`, `set`) is untouched.
  const effective = (m) => on(m.id) && (!m.gate || on(m.gate));
  return json({
    levels: MODULE_CATALOG.levels, groups: MODULE_CATALOG.groups, core: MODULE_CATALOG.core,
    modules: MODULE_CATALOG.modules.map((m) => ({ ...m, on: on(m.id), set: rows.has(m.id), effective: effective(m), needsSetup: needsSetup(env, m.id) })),
  });
}

/**
 * Admin > Modules, "Recently changed": the last 50 community switch changes (audit area 'module'), newest first, with
 * who made each. Older rows have no structured after, so their "Turned on/off <id>" summary is read instead; rows that
 * aren't a switch change (who can use a module) are skipped.
 */
async function moduleChanges({ env }) {
  const { results } = await env.DB.prepare(`select id, coalesce(at, created_at) as at, summary, after, actor_id from audit_log
    where area = 'module' order by coalesce(at, created_at) desc, id desc limit 80`).all();
  const known = new Set(MODULE_CATALOG.modules.map((m) => m.id));
  const rows = [];
  for (const r of results) {
    const after = parse(r.after);
    let id = after && typeof after === 'object' ? after.module : null, on = after && typeof after === 'object' ? after.on : null;
    if (typeof id !== 'string' || typeof on !== 'boolean') {
      const m = /^Turned (on|off) ([a-z][a-z0-9_]*)$/.exec(String(r.summary || ''));
      if (!m) continue;
      on = m[1] === 'on'; id = m[2];
    }
    if (!known.has(id)) continue;
    rows.push({ id: r.id, at: r.at, module: id, on, actorId: r.actor_id });
    if (rows.length === 50) break;
  }
  const people = await byIds(env, 'select id, display_name from profiles where id in ({ids})', rows.map((r) => r.actorId).filter(Boolean));
  const names = new Map(people.map((p) => [p.id, p.display_name]));
  return json(rows.map(({ actorId, ...r }) => ({ ...r, actor: actorId ? { id: actorId, name: names.get(actorId) ?? null } : null })));
}

/** A connector whose keys or settings aren't saved in Cloudflare yet (it can't be switched on until they are). */
function needsSetup(env, id) {
  if (SERVICE_MODULE_KEYS[id]) return !serviceModuleReady(env, id);
  if (id === 'signin_apple') return !appleSetUp(env);
  return false;
}

/** private.service_module_keys and the words of private.guard_service_module. */
const SERVICE_MODULE_KEYS = {
  turnstile: ['TURNSTILE_SITE_KEY', 'TURNSTILE_SECRET_KEY'],
  posthog: ['POSTHOG_PROJECT_TOKEN'],
  realtime_video: ['CLOUDFLARE_REALTIME_APP_ID', 'CLOUDFLARE_REALTIME_APP_SECRET'],
  web_analytics: ['CLOUDFLARE_WEB_ANALYTICS_TOKEN'],
  newsletter: ['BREVO_API_KEY', 'BREVO_SENDER_EMAIL', 'BREVO_SENDER_NAME'],
  push_notifications: ['ONESIGNAL_APP_ID', 'ONESIGNAL_API_KEY'],
};
const SERVICE_MODULE_NEEDS = {
  turnstile: 'Save the Turnstile site key and secret key in Admin, API keys first.',
  posthog: 'Save the PostHog project token in Admin, API keys first.',
  web_analytics: 'Save the Cloudflare Web Analytics site token in Admin, API keys first.',
  newsletter: 'Save the Brevo API key, sender email and sender name in Admin, API keys first.',
  push_notifications: 'Save the OneSignal App ID and App API key in Admin, API keys first.',
  realtime_video: 'Save the Cloudflare Realtime app ID and app secret in Admin, API keys first.',
};

// Switches that read columns their own migration adds (0091, FOUNDER-001; 0079, NOTICE-001). Turned on before it, settings saves and handle
// changes would fail, so they wait for their row, which the same migration makes. Off is refused too: it would make the row.
const NEEDS_MIGRATION_FIRST = new Set(['quiet_online_dot', 'chat_icon_setting', 'handle_choice', 'member_notice_emails']);

// Switches that only change how the app looks and start off (the app's MODULES_OFF_BY_DEFAULT), with no migration and no
// routes, so no row until a Super Admin saves one. A missing row reads as off here too, or the first turn-on would look like
// no change and leave no audit line. Not SEEDED_OFF: that list is only for switches a migration seeds.
const OFF_WITHOUT_ROW = new Set(['reel_popup']);

/** setCommunityModule: "super-admin switches modules", with the triggers on community_modules: guard_service_module
 *  (a free service needs its keys saved first), audit_settings ("Turned on/off <id>") and demo_guides_follow_module. */
async function setCommunityModule({ env, actor, params, request }) {
  return run(async () => {
    const { on } = await readJson(request);
    const id = params.id;
    if (!/^[a-z][a-z0-9_]{1,59}$/.test(id)) refuse('Unknown module.');
    const row = await env.DB.prepare('select enabled from community_modules where id = ?1').bind(id).first();
    // A missing row reads as on (private.module_on), except Demo content, which reads as off (private.demo_on), a switch
    // seeded off by a migration (moduleGate.js SEEDED_OFF), whose routes stay closed until its row exists, a switch that
    // only changes the look and starts off (OFF_WITHOUT_ROW), and a satellite app that starts off (apps.js). So turning
    // one of those on with no row is a real change: it is audited, and the teen interlock below sees it.
    const was = row ? row.enabled === 1 : !(id === 'demo_content' || SEEDED_OFF.has(id) || OFF_WITHOUT_ROW.has(id) || appStartsOff(id));
    const next = Boolean(on);
    if (!row && NEEDS_MIGRATION_FIRST.has(id)) refuse('This switch needs its database update first.');
    // guard_service_module: a free service is switched on only with its keys saved (a missing row counts as off here).
    // On Cloudflare the keys are the data service's own secrets, set in the Cloudflare dashboard (services.js).
    if (next && row?.enabled !== 1 && SERVICE_MODULE_KEYS[id] && !serviceModuleReady(env, id)) refuse(SERVICE_MODULE_NEEDS[id]);
    // Teen membership interlock (modules/teen.js): teen_membership stays off until its safety modules and checks exist,
    // and none of them may be turned off while teen accounts exist. Every request to turn teen_membership on is checked,
    // even when it reads as no change (a row already on, or no row), so a save can never skip the check.
    if (next !== was || (next && id === 'teen_membership')) {
      const teenNo = await teenSwitchRefusal(env, id, next);
      if (teenNo) refuse(teenNo);
    }
    // updated_at changes only when the switch actually flips: Account hibernation reads it as the latest turn-on time,
    // so an on→on save (a stale page, an Undo) must not restart its grace and make earlier warnings stop counting.
    const out = [
      env.DB.prepare(`insert into community_modules (id, enabled, updated_at) values (?1, ?2, ?3)
        on conflict (id) do update set enabled = excluded.enabled,
          updated_at = case when community_modules.enabled = excluded.enabled then community_modules.updated_at else excluded.updated_at end`)
        .bind(id, next ? 1 : 0, nowIso()),
    ];
    // ROLES-002: turning role_categories_v2 on adds its categories and roles (insert or ignore; turning it off keeps them).
    if (id === ROLE_CATEGORIES_V2_SWITCH && next) out.push(...roleRowsStatements(env));
    if (next !== was) {
      out.push(auditStatement(env, actor.id, 'module', `${next ? 'Turned on ' : 'Turned off '}${id}`, { before: { module: id, on: was }, after: { module: id, on: next } }));
      if (id === 'demo_content') {
        out.push(env.DB.prepare('update guides set guide_on = ?1, updated_at = ?2 where exists (select 1 from profiles p where p.id = guides.profile_id and p.is_demo = 1)')
          .bind(next ? 1 : 0, nowIso()));
      }
    }
    await env.DB.batch(out);
    // Green Rooms: turning the switch on gives the members invited before theirs at once (the same rules as a new
    // member); the scheduled job 'green-rooms' finishes any left over. Counts only, in the audit line.
    if (id === 'green_rooms' && next && row?.enabled !== 1) {
      const done = await runGreenRoomsBackfill(env);
      await auditStatement(env, actor.id, 'module', `Green Rooms backfill: ${done.rooms} rooms made, ${done.added} members added`,
        { action: 'backfill', after: { rooms: done.rooms, added: done.added, checked: done.checked } }).run();
    }
    return json(true);
  });
}

/** setSpaceModule: "super-admin switches Space modules" (an upsert on space_modules). Nothing writes an audit line for
 *  these on Supabase either. */
async function setSpaceModule({ env, params, request }) {
  return run(async () => {
    const { on } = await readJson(request);
    if (!SPACE_MODULE_IDS.includes(params.module) || !isId(params.id)
      || !(await env.DB.prepare('select 1 from spaces where id = ?1').bind(params.id).first())) refuse('Unknown Space or module.');
    await env.DB.prepare(`insert into space_modules (space_id, module_id, enabled) values (?1, ?2, ?3)
      on conflict (space_id, module_id) do update set enabled = excluded.enabled`).bind(params.id, params.module, on ? 1 : 0).run();
    return json(true);
  });
}

// Who can use each module ----------------------------------------------------------------------------------------------

/** The modules with a tier rule (moduleAccess.ts TIERED_MODULES, plus the Resource library's row). */
const TIERED_MODULE_IDS = ['members', 'events', 'projects', 'talent', 'messages', 'jobs', 'rough_cuts', 'screening', 'live', 'resources'];
/** Kit modules (KIT-001) take a level too (PLUS-001); a test-only sample only while KIT_SAMPLES is on. */
const kitAccessModule = (env, id) => KIT_MODULES.some((m) => m.id === id && (!m.sample || env?.KIT_SAMPLES === 'on'));
const TIER_WORDS = { community: 'Everyone', storyteller: 'Collective+ Emerging', talent: 'Collective+ Talent', filmmaker: 'Collective+ Creator', studio: 'Studio' };

/** moduleAccess.ts validRule: a "min" rule names one tier, a "pick" rule lists tiers (none means admins only). */
function cleanRule(rule) {
  if (!rule || typeof rule !== 'object' || (rule.below !== 'locked' && rule.below !== 'view')) return null;
  if (rule.kind === 'min') return TIERS.includes(rule.tier) ? { kind: 'min', tier: rule.tier, below: rule.below } : null;
  if (rule.kind === 'pick' && Array.isArray(rule.tiers) && rule.tiers.every((t) => TIERS.includes(t))) {
    return { kind: 'pick', tiers: TIERS.filter((t) => rule.tiers.includes(t)), below: rule.below };
  }
  return null;
}

/** moduleAccess.ts describeRule, for the audit line. */
function describeRule(rule) {
  if (!rule) return 'the default';
  if (rule.kind === 'min') return rule.tier === 'community' ? 'Everyone' : `${TIER_WORDS[rule.tier]} and up`;
  return rule.tiers.length ? rule.tiers.map((t) => TIER_WORDS[t]).join(', ') : 'Admins only';
}

/** "module tiers are public": every rule in module_access, so the site's menus and Admin, Modules show what is saved. */
async function moduleAccessRules({ env }) {
  const { results } = await env.DB.prepare('select module_id, rule from module_access order by module_id').all();
  return json(results.map((r) => ({ id: r.module_id, rule: parse(r.rule) })).filter((r) => r.rule));
}

/** setModuleAccess: "super-admin sets module tiers" (an upsert on module_access), with audit_settings' line. Any Super
 *  Admin may change it; the rule every module check reads (private.module_access_for) is the saved row. */
async function setModuleAccess({ env, actor, params, request }) {
  return run(async () => {
    const id = params.id;
    if (id === 'lab_applications') refuse('Indie Film Lab is approval-only, so it has no tier setting.');
    const kit = kitAccessModule(env, id);
    if (!TIERED_MODULE_IDS.includes(id) && !kit) refuse('Unknown module.');
    const rule = cleanRule((await readJson(request))?.rule);
    // "Admins only" (a pick of no tiers) is offered for Live alone (moduleAccess.ts ADMINS_ONLY_MODULES).
    if (!rule || (rule.kind === 'pick' && !rule.tiers.length && id !== 'live')) refuse('Choose which tiers can use it.');
    const old = parse((await env.DB.prepare('select rule from module_access where module_id = ?1').bind(id).first())?.rule);
    if (old && JSON.stringify(cleanRule(old)) === JSON.stringify(rule)) return json(rule);
    // module_access.module_id needs its community_modules row. A missing older switch reads as on, so it is made switched
    // on; a missing kit switch reads as off (R-001), so it is made switched off: setting a level never turns a module on.
    await env.DB.batch([
      env.DB.prepare(`insert into community_modules (id, enabled, updated_at) values (?1, ?3, ?2) on conflict (id) do nothing`).bind(id, nowIso(), kit ? 0 : 1),
      env.DB.prepare(`insert into module_access (module_id, rule) values (?1, ?2)
        on conflict (module_id) do update set rule = excluded.rule`).bind(id, JSON.stringify(rule)),
      auditStatement(env, actor.id, 'module', `Changed who can use ${id}`, {
        before: old, after: rule,
        detail: `${describeRule(old)} → ${describeRule(rule)}${rule.below === 'view' ? ' (others can look)' : ''}`,
      }),
    ]);
    return json(rule);
  });
}

// The settings page -------------------------------------------------------------------------------------------------

/** public.role_holder_counts: people only, never deleted, trashed or AI accounts, demo people only while they count. */
async function roleHolderCounts(env) {
  const demoCounts = (await demoOn(env)) && ((await env.DB.prepare('select count_in_stats from demo_settings limit 1').first())?.count_in_stats ?? 0) === 1;
  const { results } = await env.DB.prepare(`select pr.role_id, count(*) as holders from profile_roles pr join profiles p on p.id = pr.profile_id
    where p.deleted_at is null and p.trashed_at is null and p.is_ai = 0 and (p.is_demo = 0 or ?1 = 1) group by pr.role_id`).bind(demoCounts ? 1 : 0).all();
  return results.map((r) => ({ role_id: r.role_id, holders: Number(r.holders) }));
}

/** getAdminSettings: the switches, every Space the Super Admin can see (trashed ones hidden, demo ones only while Demo
 *  content is on) with its switches, moderators and member count, the moderators' profiles, every role and its holders. */
async function adminSettings({ env, actor }) {
  const demo = await demoOn(env);
  const [mods, spaces, roles, holders] = await Promise.all([
    env.DB.prepare('select id, enabled from community_modules').all(),
    env.DB.prepare('select id from spaces where trashed_at is null and (is_demo = 0 or ?1 = 1) order by name').bind(demo ? 1 : 0).all(),
    env.DB.prepare('select * from roles order by label').all(),
    roleHolderCounts(env),
  ]);
  const spaceList = await adminSpaceRows(env, spaces.results.map((s) => s.id));
  const moderatorIds = [...new Set(spaceList.flatMap((s) => s.space_moderators.map((m) => m.profile_id)))];
  const people = [];
  for (const id of moderatorIds) {
    const p = await loadProfileRow(env, actor, id);
    if (p) people.push(p);
  }
  return json({
    modules: mods.results.map((m) => ({ id: m.id, enabled: m.enabled === 1 })),
    spaces: spaceList, people, roles: roles.results.map(roleRow), holders,
  });
}

// Space settings ----------------------------------------------------------------------------------------------------

/** private.audit_diff for the columns the settings page changes. */
function diff(before, after) {
  const b = {}; const a = {};
  for (const k of Object.keys(after)) if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) { b[k] = before[k]; a[k] = after[k]; }
  return { before: b, after: a, changed: Object.keys(a) };
}

/** updateSpaceSettings: "super-admin, Space moderators and moderators edit Spaces" (the Super Admin here), "trashed
 *  Spaces can't be edited", guard_space, the lab_is_application_only and lounge_is_public rules, check_rich_text on the
 *  description, audit_space with note_audit_change (the first line carries before and after), then the moderators
 *  ("super-admin picks Space moderators", refuse_ai_space_role). One atomic step, where Supabase took several. */
async function updateSpaceSettings({ env, actor, params, request }) {
  return run(async () => {
    const patch = await readJson(request, 32 * 1024);
    const s = isId(params.id) ? await env.DB.prepare('select * from spaces where id = ?1 and trashed_at is null').bind(params.id).first() : null;
    if (!s) refuse(DENIED);
    const next = { name: s.name, tagline: s.tagline, description: s.description, visibility: s.visibility };
    if (patch.name !== undefined) next.name = String(patch.name ?? '').trim();
    if (patch.tagline !== undefined) next.tagline = String(patch.tagline ?? '').trim();
    if (patch.description !== undefined) next.description = cleanRichText(patch.description);
    if (patch.visibility !== undefined) next.visibility = patch.visibility;
    if (patch.visibility !== undefined && patch.visibility !== s.visibility) {
      if (!['public', 'members', 'private', 'application'].includes(patch.visibility)) refuse('Choose who can join.');
      if (s.kind === 'lab') refuse('Indie Film Lab always stays application only.');
      if (patch.visibility === 'application') refuse('Only Indie Film Lab uses applications.');
      if (s.kind === 'lounge' && patch.visibility !== 'public') refuse('The Lounge always stays public.');
    }
    if (chars(next.name) < 1 || chars(next.name) > 80) refuse('Space names need 1 to 80 characters.');
    if (chars(next.tagline) > 160) refuse('Taglines can be up to 160 characters.');
    if (next.description !== s.description) {
      const problems = richTextProblems(next.description, 600, 'Descriptions');
      if (chars(next.description) > 4000) problems.push('Descriptions can be up to 600 characters.');
      if (problems.length) throw new Problems(problems);
    }
    let gone = []; let added = [];
    if (patch.moderatorIds !== undefined) {
      const ids = [...new Set(Array.isArray(patch.moderatorIds) ? patch.moderatorIds.map(String) : [])];
      if (ids.length > 10) refuse('A Space can have up to 10 moderators.');
      const current = new Set((await env.DB.prepare('select profile_id from space_moderators where space_id = ?1').bind(s.id).all()).results.map((r) => r.profile_id));
      gone = [...current].filter((id) => !ids.includes(id));
      added = ids.filter((id) => !current.has(id));
      const found = new Map((await byIds(env, 'select id, is_ai from profiles where id in ({ids})', added)).map((p) => [p.id, p]));
      if (added.some((id) => !found.has(id))) refuse('Choose moderators from the member list.');
      if (added.some((id) => found.get(id).is_ai === 1)) refuse('AI accounts don\'t join or moderate Spaces.');
    }
    const d = diff({ name: s.name, tagline: s.tagline, description: s.description, visibility: s.visibility }, next);
    const out = [];
    if (d.changed.length) {
      out.push(env.DB.prepare('update spaces set name = ?2, tagline = ?3, description = ?4, visibility = ?5 where id = ?1')
        .bind(s.id, next.name, next.tagline, next.description, next.visibility));
      // audit_space: About first, then the rest of the Space's details; only the first line carries the change.
      const lines = [];
      if (d.changed.includes('description')) lines.push([`Edited About for ${next.name}`, null]);
      if (d.changed.some((k) => k !== 'description')) {
        lines.push([`Edited the Space ${next.name}`, next.visibility !== s.visibility ? `Who can join: ${s.visibility} to ${next.visibility}` : null]);
      }
      lines.forEach(([summary, detail], i) => out.push(auditStatement(env, actor.id, 'space', summary,
        i === 0 ? { detail, kind: 'space', target: s.id, before: d.before, after: d.after } : { detail })));
    }
    if (gone.length) out.push(...gone.map((id) => env.DB.prepare('delete from space_moderators where space_id = ?1 and profile_id = ?2').bind(s.id, id)));
    if (added.length) out.push(...added.map((id) => env.DB.prepare('insert or ignore into space_moderators (space_id, profile_id) values (?1, ?2)').bind(s.id, id)));
    if (out.length) await env.DB.batch(out);
    return json((await adminSpaceRows(env, [s.id], false))[0]);
  });
}

/** private.new_space_slug */
async function newSlug(env, name) {
  let base = String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 36).replace(/^-+|-+$/g, '');
  if (!base) base = 'space';
  let candidate = base; let n = 1;
  while (['lab', 'lounge', 'new', 'invites', 'requests'].includes(candidate)
    || (await env.DB.prepare('select 1 from spaces where slug = ?1 collate nocase').bind(candidate).first())) {
    n += 1; candidate = `${base}-${n}`;
  }
  return candidate;
}

/** public.create_space with private.make_space, the audit_space line for the new row and write_audit_about's line, the
 *  moderators as members (refuse_ai_space_role), and the Space switches the form turned off, in one atomic step. */
async function createSpace({ env, actor, request }) {
  return run(async () => {
    const d = await readJson(request, 32 * 1024);
    const name = btrim(d.name ?? '');
    const tagline = btrim(d.tagline ?? '');
    if (chars(name) < 3 || chars(name) > 60) refuse('Space names need 3 to 60 characters.');
    if (chars(tagline) < 5 || chars(tagline) > 120) refuse('Taglines need 5 to 120 characters.');
    if (chars(btrim(d.description ?? '')) < 10 || chars(btrim(d.description ?? '')) > 1800) refuse('Descriptions need 10 to 600 characters.');
    const moderators = [...new Set(Array.isArray(d.moderatorIds) ? d.moderatorIds.map(String) : [])];
    const people = new Map((await byIds(env, 'select id, is_ai from profiles where id in ({ids}) and deleted_at is null and trashed_at is null', moderators)).map((p) => [p.id, p]));
    if (moderators.some((id) => !people.has(id))) refuse('Choose moderators from the member list.');
    if (!['public', 'members', 'private'].includes(d.visibility)) refuse('Choose who can join.');
    if (await env.DB.prepare('select 1 from spaces where lower(name) = lower(?1) and trashed_at is null').bind(name).first()) refuse('A Space with that name already exists.');
    const description = cleanRichText(btrim(d.description ?? ''));
    const problems = richTextProblems(description, 600, 'Descriptions');
    if (problems.length) throw new Problems(problems);
    if (moderators.some((id) => people.get(id).is_ai === 1)) refuse('AI accounts don\'t join or moderate Spaces.');
    const id = crypto.randomUUID();
    const slug = await newSlug(env, name);
    const now = nowIso();
    const off = Object.entries(d.modules && typeof d.modules === 'object' ? d.modules : {}).filter(([m, on]) => SPACE_MODULE_IDS.includes(m) && on === false).map(([m]) => m);
    await env.DB.batch([
      env.DB.prepare("insert into spaces (id, slug, name, tagline, description, visibility, kind, topics, created_by, created_at) values (?1, ?2, ?3, ?4, ?5, ?6, 'group', '[]', ?7, ?8)")
        .bind(id, slug, name, tagline, description, d.visibility, actor.id, now),
      auditStatement(env, actor.id, 'space', `Created the Space ${name}`),
      ...moderators.flatMap((who) => [
        env.DB.prepare('insert or ignore into space_members (space_id, profile_id, joined_at) values (?1, ?2, ?3)').bind(id, who, now),
        env.DB.prepare('insert or ignore into space_moderators (space_id, profile_id) values (?1, ?2)').bind(id, who),
      ]),
      auditStatement(env, actor.id, 'space', 'Created a Space', { kind: 'space', target: id, after: { name } }),
      ...off.map((m) => env.DB.prepare('insert into space_modules (space_id, module_id, enabled) values (?1, ?2, 0) on conflict (space_id, module_id) do update set enabled = 0').bind(id, m)),
    ]);
    return json((await adminSpaceRows(env, [id]))[0]);
  });
}

// The audit log -----------------------------------------------------------------------------------------------------

/** getAuditLog: "super-admin reads the audit log", the newest 300 lines with who did each (a hidden person, trashed or a
 *  demo person while Demo content is off, comes back with no actor, as the profiles join did). The data service's own
 *  sign-in records (no summary) aren't Admin lines and are left out. */
async function auditLog({ env }) {
  const demo = await demoOn(env);
  const { results } = await env.DB.prepare(`select id, coalesce(at, created_at) as at, area, summary, detail, before, after, actor_id from audit_log
    where summary is not null order by coalesce(at, created_at) desc, id desc limit 300`).all();
  const people = await byIds(env, 'select id, handle, display_name, avatar, platform_role, is_demo, trashed_at from profiles where id in ({ids})', results.map((r) => r.actor_id));
  const visible = people.filter((p) => !p.trashed_at && (p.is_demo !== 1 || demo));
  const roles = await byIds(env, 'select profile_id, role_id, rank, display_label from profile_roles where profile_id in ({ids}) order by rank', visible.map((p) => p.id));
  const cards = new Map(visible.map((p) => [p.id, {
    id: p.id, handle: p.handle, display_name: p.display_name, avatar: parse(p.avatar), platform_role: p.platform_role,
    profile_roles: roles.filter((r) => r.profile_id === p.id).map(({ profile_id: _x, ...r }) => r),
  }]));
  return json(results.map((r) => {
    const detail = parse(r.detail);
    return { id: r.id, at: r.at, area: r.area, summary: r.summary, detail: typeof detail === 'string' && detail ? detail : null,
      before: parse(r.before), after: parse(r.after), actor: cards.get(r.actor_id) ?? null };
  }));
}

// The roles editor ----------------------------------------------------------------------------------------------------

const roleId = (label) => label.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const categoryExists = async (env, id) => Boolean(id && (await env.DB.prepare('select 1 from role_categories where id = ?1').bind(id).first()));
const departmentExists = async (env, id) => Boolean(await env.DB.prepare('select 1 from departments where id = ?1').bind(id).first());

/** addRole: "super-admin adds roles", the roles checks (an id in letters and dashes, a name up to 60 characters, a real
 *  category and department) and audit_settings ("Added the role <label>"). */
async function addRole({ env, actor, request }) {
  return run(async () => {
    const d = await readJson(request);
    const label = String(d.label ?? '').trim();
    if (label.length < 2 || label.length > 60) refuse('Role names need 2 to 60 characters.');
    const id = roleId(label);
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) refuse('Use letters or numbers in the role name.');
    if (!(await categoryExists(env, d.categoryId))) refuse('Choose a category from the list.');
    if (isV2Category(d.categoryId) && !(await roleCategoriesV2On(env))) refuse('Choose a category from the list.');
    const department = d.department ? String(d.department) : null;
    if (department && !(await departmentExists(env, department))) refuse('Choose a department from the list, or none.');
    if (await env.DB.prepare('select 1 from roles where id = ?1').bind(id).first()) refuse('There’s already a role with that name.');
    const aliases = (Array.isArray(d.aliases) ? d.aliases.map(String) : String(d.aliases ?? '').split(',')).map((a) => a.trim()).filter(Boolean).slice(0, 10);
    const sections = Array.isArray(d.portfolioSections) ? d.portfolioSections.map(String) : [];
    await env.DB.batch([
      env.DB.prepare(`insert into roles (id, label, category_id, department_id, aliases, portfolio_sections, custom, created_at) values (?1, ?2, ?3, ?4, ?5, ?6, 1, ?7)`)
        .bind(id, label, d.categoryId, department, JSON.stringify(aliases), JSON.stringify(sections), nowIso()),
      auditStatement(env, actor.id, 'role', `Added the role ${label}`),
    ]);
    return json(roleRow(await env.DB.prepare('select * from roles where id = ?1').bind(id).first()));
  });
}

/** guard_role: a category always keeps one role on offer. */
async function lastInCategory(env, role) {
  return !(await env.DB.prepare('select 1 from roles where category_id = ?1 and active = 1 and id <> ?2').bind(role.category_id, role.id).first());
}

/** setRoleRetired: "super-admin edits roles", guard_role and audit_settings ("Retired/Restored the role <label>"). */
async function setRoleRetired({ env, actor, params, request }) {
  return run(async () => {
    const { retired } = await readJson(request);
    const r = await env.DB.prepare('select * from roles where id = ?1').bind(params.id).first();
    if (!r) refuse('Role not found.');
    const active = !retired;
    if ((r.active === 1) === active) return json(true);
    if (r.active === 1 && !active && (await lastInCategory(env, r))) refuse('Each category needs at least one role on offer.');
    await env.DB.batch([
      env.DB.prepare('update roles set active = ?2 where id = ?1').bind(r.id, active ? 1 : 0),
      auditStatement(env, actor.id, 'role', `${active ? 'Restored the role ' : 'Retired the role '}${r.label}`),
    ]);
    return json(true);
  });
}

/** editRole: "super-admin edits roles", guard_role and audit_settings ("Changed the role <old label>", each change). */
async function editRole({ env, actor, params, request }) {
  return run(async () => {
    const d = await readJson(request);
    const r = await env.DB.prepare('select * from roles where id = ?1').bind(params.id).first();
    if (!r) refuse('Role not found.');
    const label = String(d.label ?? '').trim();
    if (label.length < 2 || label.length > 60) refuse('Role names need 2 to 60 characters.');
    if (!(await categoryExists(env, d.categoryId))) refuse('Choose a category from the list.');
    // ROLES-002: while role_categories_v2 is off no role moves into one of its categories (staying in one is fine).
    if (d.categoryId !== r.category_id && isV2Category(d.categoryId) && !(await roleCategoriesV2On(env))) refuse('Choose a category from the list.');
    const department = d.department ? String(d.department) : null;
    if (department && !(await departmentExists(env, department))) refuse('Choose a department from the list, or none.');
    if (r.active === 1 && d.categoryId !== r.category_id && (await lastInCategory(env, r))) refuse('Each category needs at least one role on offer.');
    const changes = [];
    if (label !== r.label) changes.push(`Name: ${r.label} → ${label}`);
    if (d.categoryId !== r.category_id) changes.push(`Category: ${r.category_id} → ${d.categoryId}`);
    if (department !== (r.department_id ?? null)) changes.push(`Department: ${r.department_id ?? 'none'} → ${department ?? 'none'}`);
    if (changes.length) {
      await env.DB.batch([
        env.DB.prepare('update roles set label = ?2, category_id = ?3, department_id = ?4 where id = ?1').bind(r.id, label, d.categoryId, department),
        auditStatement(env, actor.id, 'role', `Changed the role ${r.label}`, { detail: `${changes.join('. ')}. Members who hold it keep it.` }),
      ]);
    }
    return json(roleRow(await env.DB.prepare('select * from roles where id = ?1').bind(r.id).first()));
  });
}

/** renameRoleGroup: "super-admin edits departments/categories" and audit_settings ("Renamed the <kind> <old>"). */
async function renameRoleGroup({ env, actor, params, request }) {
  return run(async () => {
    const { name } = await readJson(request);
    const kind = params.kind;
    if (kind !== 'department' && kind !== 'category') refuse('Choose a department or a category.');
    const table = kind === 'department' ? 'departments' : 'role_categories';
    const label = String(name ?? '').trim();
    if (label.length < 2 || label.length > 40) refuse('Names need 2 to 40 characters.');
    const row = await env.DB.prepare(`select id, label from ${table} where id = ?1`).bind(params.id).first();
    if (!row) refuse(`That ${kind} wasn't found.`);
    if (row.label !== label) {
      await env.DB.batch([
        env.DB.prepare(`update ${table} set label = ?2 where id = ?1`).bind(row.id, label),
        auditStatement(env, actor.id, 'role', `Renamed the ${kind} ${row.label}`, { detail: `${row.label} → ${label}` }),
      ]);
    }
    return json(true);
  });
}

// Members: adding by email invite and changing a sign-in email ------------------------------------------------------

// invite-member and manage-sign-in's rule, and the sign-in form's own rule, so an added address can always sign in.
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/i;
const SIGN_IN_EMAIL = /^[a-z0-9._%+'-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/;
const goodEmail = (email) => email.length <= 254 && EMAIL.test(email) && SIGN_IN_EMAIL.test(email) && !email.endsWith('.invalid');

/** Who already signs in with an address: a member's own email, or an emailed-code sign-in linked to it. */
async function emailInUse(env, email, except = null) {
  return Boolean(await env.DB.prepare('select 1 from profiles where email = ?1 collate nocase and id is not ?2').bind(email, except).first())
    || Boolean(await env.DB.prepare("select 1 from auth_identities where provider = 'email' and subject = ?1 collate nocase and profile_id is not ?2").bind(email, except).first());
}

/** private.new_member_problems (with a plain word for a tier that isn't one). */
async function newMemberProblems(env, { displayName, handle, roleIds, tier, spaceIds }) {
  const problems = [];
  if (chars(btrim(displayName)) < 1 || chars(btrim(displayName)) > 80) problems.push('Add their name (up to 80 characters).');
  if (handle !== '') {
    if (!/^[a-z0-9][a-z0-9_-]{2,29}$/.test(handle)) problems.push('A handle is 3 to 30 letters, numbers, dashes or underscores.');
    else if ((await handleTaken(env, handle)) || isReservedHandle(handle)) problems.push('That handle is taken.');
  }
  if (roleIds.length < 1 || roleIds.length > 3) problems.push('Choose a primary role, and up to two more.');
  else if ((await byIds(env, 'select id from roles where active = 1 and id in ({ids})', roleIds)).length !== new Set(roleIds).size) problems.push('One of those roles isn\'t on offer.');
  // ROLES-002: roles in the role_categories_v2 categories aren't on offer while that switch is off.
  else if ((await v2RoleProblems(env, await byIds(env, 'select id, label, category_id from roles where id in ({ids})', roleIds))).length) problems.push('One of those roles isn\'t on offer.');
  else if (new Set(roleIds).size !== roleIds.length) problems.push('Each role can be chosen once.');
  const spaces = await byIds(env, 'select id, kind, trashed_at from spaces where id in ({ids})', spaceIds);
  if (spaces.some((s) => s.kind === 'lab')) problems.push('Indie Film Lab can\'t be chosen here. Lab access only comes from an approved application.');
  else if (spaceIds.some((id) => !spaces.some((s) => s.id === id && !s.trashed_at))) problems.push('One of those Spaces doesn\'t exist.');
  if (!TIERS.includes(tier)) problems.push('Choose a tier.');
  return problems;
}

/** private.queue_email: one email waiting in the outbox, to a member who isn't deleted or an AI account. */
const queueEmail = (env, template, recipient, data) => env.DB.prepare(`insert into email_outbox (template, profile_id, application_id, data, created_at)
  select ?1, p.id, null, json_patch(json_object('firstName', coalesce(nullif(trim(substr(trim(p.display_name), 1, instr(trim(p.display_name) || ' ', ' ') - 1)), ''), 'there')), ?3), ?4
  from profiles p where p.id = ?2 and p.deleted_at is null and p.is_ai = 0`).bind(template, recipient, JSON.stringify(data ?? {}), nowIso());

/** addMember: the invite-member Edge Function, public.check_new_member and public.prepare_invited_member, in one atomic
 *  step. The profile is made the way a first sign-in makes one (private.handle_new_user: settings and the Lounge), then
 *  filled in: name, handle, location, roles, a tier grant, group Spaces, the invite record, the invite email in the
 *  outbox and the audit line. No sign-in account or link is made: the member signs in with an emailed code to this
 *  address (or Google or Facebook on the same verified address). */
async function addMember({ env, actor, request }) {
  return run(async () => {
    const body = await readJson(request);
    const email = String(body.email ?? '').trim().toLowerCase();
    if (!goodEmail(email)) refuse('Add a valid email address.');
    const form = {
      displayName: String(body.displayName ?? '').trim(),
      handle: String(body.handle ?? '').trim().replace(/^@/, '').trim().toLowerCase(),
      roleIds: Array.isArray(body.roleIds) ? body.roleIds.map(String).filter(Boolean).slice(0, 3) : [],
      tier: String(body.tier ?? 'community'),
      spaceIds: Array.isArray(body.spaceIds) ? [...new Set(body.spaceIds.map(String))] : [],
    };
    const problems = await newMemberProblems(env, form);
    if (problems.length) throw new Problems(problems);
    if (await emailInUse(env, email)) return fail('Someone already has an account with that email address.', 409);

    const id = crypto.randomUUID();
    const now = nowIso();
    const name = btrim(form.displayName);
    const inviter = await nameOf(env, actor.id);
    const groups = (await byIds(env, "select id from spaces where kind = 'group' and id in ({ids})", form.spaceIds)).map((s) => s.id);
    const out = [
      ...(await newAccountStatements(env, id, email, name)),
      env.DB.prepare('update profiles set display_name = ?2, location = ?3 where id = ?1').bind(id, name, [...btrim(String(body.location ?? ''))].slice(0, 120).join('')),
    ];
    if (form.handle) out.push(env.DB.prepare('update profiles set handle = ?2 where id = ?1').bind(id, form.handle));
    out.push(...form.roleIds.map((r, i) => env.DB.prepare('insert into profile_roles (profile_id, role_id, rank) values (?1, ?2, ?3)').bind(id, r, i + 1)));
    if (form.tier !== 'community') {
      // The grant, and private.sync_tier's line for the tier it gives.
      out.push(
        env.DB.prepare('insert into tier_grants (profile_id, tier, granted_by, granted_at) values (?1, ?2, ?3, ?4)').bind(id, form.tier, actor.id, now),
        env.DB.prepare('update profiles set tier = ?2 where id = ?1').bind(id, form.tier),
        auditStatement(env, actor.id, 'billing', `Tier for ${name} is now ${form.tier}`, { detail: 'Was community.' }),
      );
    }
    out.push(...groups.map((s) => env.DB.prepare('insert or ignore into space_members (space_id, profile_id, joined_at) values (?1, ?2, ?3)').bind(s, id, now)));
    out.push(
      env.DB.prepare('insert into member_invites (profile_id, invited_by, created_at, expires_at) values (?1, ?2, ?3, ?4)')
        .bind(id, actor.id, now, new Date(Date.now() + 7 * 86400e3).toISOString()),
      // No link in this email: the member signs in with a code sent to this address.
      queueEmail(env, 'member_invite', id, { inviterName: inviter, signInWith: 'email_code' }),
      env.DB.prepare(`insert into audit_log (actor_id, area, action, detail, created_at, at, summary, target_kind, target_id, after)
        select ?1, 'member', 'edit', '{}', ?2, ?2, ?3, 'member', ?4, json_object('handle', p.handle, 'tier', ?5, 'roles', json(?6)) from profiles p where p.id = ?4`)
        .bind(actor.id, now, `Added ${name} and sent an email invite`, id, form.tier, JSON.stringify(form.roleIds)),
    );
    await env.DB.batch(out);
    return json({ member: await loadProfileRow(env, actor, id) });
  });
}

const NO_RESET_LINK = 'Members sign in with a code we email them, so there’s no password to reset. To help someone sign in, change their sign-in email instead.';

/** changeMemberSignIn: the manage-sign-in Edge Function with public.check_sign_in_change and public.note_sign_in_change.
 *  A new sign-in email takes effect at once (the Super Admin vouches for it): the member's emailed-code sign-in moves to
 *  it and the old address stops working. Stricter than Supabase, so the change can lock out whoever took over the
 *  account: every session of the member ends and their Google and Facebook sign-ins are unlinked (they link again by
 *  signing in with Google or Facebook on the new address). Demo people (like AI guides) are refused, and so is another
 *  Super Admin's sign-in. No email goes to the old address.
 *  Audit M4: logged in the "access" area as action sign_in_takeover, with the member as the target. */
async function changeMemberSignIn({ env, actor, params, request }) {
  return run(async () => {
    const body = await readJson(request);
    const member = params.id;
    if (!isId(member)) refuse('Profile not found.');
    if (body.kind !== 'email' && body.kind !== 'reset_link') refuse('Choose a new sign-in email or a reset link.');
    if (member === actor.id) refuse('Change your own sign-in in Settings.');
    const p = await env.DB.prepare('select id, email, display_name, platform_role from profiles where id = ?1 and deleted_at is null and is_ai = 0 and is_demo = 0').bind(member).first();
    if (!p) refuse('Profile not found.');
    if (p.platform_role === 'super_admin') refuse('Another Super Admin changes their own sign-in in Settings.');
    if (body.kind === 'reset_link') refuse(NO_RESET_LINK);
    const email = String(body.email ?? '').trim().toLowerCase();
    if (!goodEmail(email)) refuse('Add a valid email address.');
    const old = String(p.email ?? '').toLowerCase();
    if (email === old) refuse('That is already their sign-in email.');
    if (await emailInUse(env, email, member)) return fail('Someone else already signs in with that email address.', 409);
    await env.DB.batch([
      env.DB.prepare('update profiles set email = ?2 where id = ?1').bind(member, email),
      env.DB.prepare('delete from auth_identities where profile_id = ?1').bind(member),
      env.DB.prepare('delete from sessions where profile_id = ?1').bind(member),
      env.DB.prepare('delete from auth_handoffs where profile_id = ?1').bind(member),
      auditStatement(env, actor.id, 'access', `Changed ${p.display_name}'s sign-in email`, {
        kind: 'member', target: member, before: { email: old }, after: { email }, action: 'sign_in_takeover',
        detail: 'Signed them out everywhere and unlinked Google and Facebook. No email was sent to the old address.',
      }),
    ]);
    return json({ ok: true });
  });
}

// View as, in the audit log (audit M4) ------------------------------------------------------------------------------------
// "View as" lets a Super Admin see the site as a level (Visitor or a member tier), not as one person. The site reports
// each start and end here, so the audit log shows who viewed as which level, when, and when it ended. The log is
// append-only: the end is its own line that points at the start line.

// The level names the site shows (core.json Tiers).
const VIEW_AS_LABELS = { visitor: 'Visitor', community: 'Community', storyteller: 'Collective+ Emerging', talent: 'Collective+ Talent',
  filmmaker: 'Collective+ Creator', studio: 'Studio', talent_creator: 'Collective+ Talent & Creator',
  moderator: 'Moderator', sponsor: 'Sponsor', space_admin: 'Space Admin' };
// Talent & Creator can be viewed as only while collective_plus is on (actor.js applyViewAs).
const viewAsLevelOk = async (env, level) => VIEW_AS_LEVELS.includes(level)
  || (level === VIEW_AS_PLUS && (await env.DB.prepare("select enabled from community_modules where id = 'collective_plus'").first())?.enabled === 1);

/** POST /admin/view-as/start { level }: answers { id } (the audit line), to be sent back on the end. */
async function viewAsStart({ env, actor, request }) {
  return run(async () => {
    const body = await readJson(request);
    const level = String(body.level ?? '');
    if (!(await viewAsLevelOk(env, level))) refuse('Choose a level to view the site as.');
    const at = nowIso();
    const row = await auditStatement(env, actor.id, 'access', `Started View as: ${VIEW_AS_LABELS[level]}`, {
      kind: 'view_as', target: level, after: { level, started_at: at }, action: 'view_as_start',
    }).run();
    return json({ id: row.meta?.last_row_id ?? null, startedAt: at });
  });
}

/** POST /admin/view-as/end { id }: the end of the view the start line id opened (once; only the Super Admin who began it). */
async function viewAsEnd({ env, actor, request }) {
  return run(async () => {
    const body = await readJson(request);
    const id = Number(body.id);
    if (!Number.isInteger(id) || id <= 0) refuse('That View as session was not found.');
    const start = await env.DB.prepare("select id, actor_id, target_id, after from audit_log where id = ?1 and action = 'view_as_start'").bind(id).first();
    if (!start || start.actor_id !== actor.id) refuse('That View as session was not found.');
    if (await env.DB.prepare("select 1 from audit_log where action = 'view_as_end' and target_kind = 'view_as_start' and target_id = ?1").bind(String(id)).first()) {
      return json({ ok: true, already: true });
    }
    let startedAt = null; try { startedAt = JSON.parse(start.after ?? '{}').started_at ?? null; } catch { /* keep null */ }
    const level = VIEW_AS_LEVELS.includes(start.target_id) || start.target_id === VIEW_AS_PLUS ? start.target_id : 'visitor';
    const endedAt = nowIso();
    const minutes = startedAt ? Math.max(0, Math.round((Date.parse(endedAt) - Date.parse(startedAt)) / 60000)) : null;
    await auditStatement(env, actor.id, 'access', `Ended View as: ${VIEW_AS_LABELS[level]}${minutes === null ? '' : ` (after ${minutes} min)`}`, {
      kind: 'view_as_start', target: String(id), before: { level, started_at: startedAt }, after: { ended_at: endedAt }, action: 'view_as_end',
    }).run();
    return json({ ok: true });
  });
}

// Routes ---------------------------------------------------------------------------------------------------------------

export const adminRoutes = [
  { method: 'GET', path: '/modules', module: 'admin', allow: anyone, handler: moduleSwitches },
  { method: 'GET', path: '/admin/modules/catalog', module: 'admin', allow: superAdmin, handler: moduleCatalog },
  { method: 'GET', path: '/admin/modules/changes', module: 'admin', allow: superAdmin, handler: moduleChanges },
  { method: 'GET', path: '/admin/settings', module: 'admin', allow: superAdmin, handler: adminSettings },
  { method: 'POST', path: '/admin/modules/:id', module: 'admin', allow: superAdmin, handler: setCommunityModule },
  { method: 'GET', path: '/module-access', module: 'admin', allow: anyone, handler: moduleAccessRules },
  { method: 'POST', path: '/admin/module-access/:id', module: 'admin', allow: superAdmin, handler: setModuleAccess },
  { method: 'POST', path: '/admin/spaces', module: 'admin', allow: superAdmin, handler: createSpace },
  { method: 'POST', path: '/admin/spaces/:id/settings', module: 'admin', allow: superAdmin, handler: updateSpaceSettings },
  { method: 'POST', path: '/admin/spaces/:id/modules/:module', module: 'admin', allow: superAdmin, handler: setSpaceModule },
  { method: 'GET', path: '/admin/audit', module: 'admin', allow: superAdmin, handler: auditLog },
  { method: 'POST', path: '/admin/view-as/start', module: 'admin', allow: superAdmin, handler: viewAsStart },
  { method: 'POST', path: '/admin/view-as/end', module: 'admin', allow: superAdmin, handler: viewAsEnd },
  { method: 'POST', path: '/admin/roles', module: 'admin', allow: superAdmin, handler: addRole },
  { method: 'POST', path: '/admin/roles/:id', module: 'admin', allow: superAdmin, handler: editRole },
  { method: 'POST', path: '/admin/roles/:id/retired', module: 'admin', allow: superAdmin, handler: setRoleRetired },
  { method: 'POST', path: '/admin/role-groups/:kind/:id', module: 'admin', allow: superAdmin, handler: renameRoleGroup },
  { method: 'POST', path: '/admin/members', module: 'admin', allow: superAdmin, handler: addMember },
  { method: 'POST', path: '/admin/members/:id/sign-in', module: 'admin', allow: superAdmin, handler: changeMemberSignIn },
];
