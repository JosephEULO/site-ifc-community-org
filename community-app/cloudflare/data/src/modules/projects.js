// Projects: the Projects page extras (stages, Interested follows, saved projects, Featured picks, Create a Project,
// member projects and project reports), the team and asking to join, and a project page's About: piece 6 of moving the
// app to Cloudflare. Each route stands in for the Supabase function or row rule named next to it
// (20261113130000_community_features_two.sql, 20261117010000_projects_directory.sql, 20261117700000_member_projects.sql,
// 20261117152000_module_switches.sql and the triggers on projects), with the same refusal words. The tier and module
// rules here (effectiveTier, moduleAccessFor, moduleOpen) are shared with ./listings.js.
import { anyone } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';
import { auditStatement, othersContentAudit } from '../audit.js';
import { notifyStatements } from '../notify.js';
import { Problems, btrim, chars, raiseProblems } from '../rules/profile.js';
import { cleanRichText, richTextProblems, detectLang, REASON_LABELS } from '../rules/content.js';
import { viewerOf, byIds } from '../posts.js';
import { moduleOn } from '../modules.js';
import { memberCard, rolesOf } from '../profiles.js';
import { detailsToSave, detailsStatement } from './projectDetails.js';
import { tierMeets, ruleAllows } from './collectivePlus.js';

export const fail = (message, status = 400) => json({ error: 'refused', errors: String(message).split('\n').filter(Boolean) }, status);
export const run = async (fn) => {
  try { return await fn(); } catch (e) { if (e instanceof Problems) return fail(e.message); throw e; }
};
export const refuse = (message) => { throw new Problems([message]); };
export const isId = (s) => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);
export const parse = (s) => { if (s == null) return null; if (typeof s !== 'string') return s; try { return JSON.parse(s); } catch { return null; } };
const ago = (ms) => new Date(Date.now() - ms).toISOString();
const DAY = 86400e3;
/** Postgres left(text, n): the first n characters. */
export const left = (s, n) => [...String(s ?? '')].slice(0, n).join('');

// Tiers and module rules (shared with ./listings.js) ---------------------------------------------------------------

export const TIERS = ['community', 'storyteller', 'talent', 'filmmaker', 'studio'];
const rank = (t) => TIERS.indexOf(t);

/** private.subscription_gives_access */
function subscriptionGivesAccess(s, now) {
  if (!s) return false;
  if (s.status === 'trialing' || s.status === 'active') return true;
  if (s.status === 'past_due') return Boolean(s.grace_until && s.grace_until > now);
  if (s.status === 'canceled') return Boolean(s.current_period_end && s.current_period_end > now);
  return false;
}

/** private.effective_tier: an active grant, else a paid plan that still gives access, else the profile's tier (only
 *  when the member has neither a grant nor a plan row); a deleted account is 'community'. */
export async function effectiveTier(env, who) {
  if (!who) return 'community';
  const [p, g, s] = await Promise.all([
    env.DB.prepare('select tier, deleted_at from profiles where id = ?1').bind(who).first(),
    env.DB.prepare('select tier, ends_at from tier_grants where profile_id = ?1').bind(who).first(),
    env.DB.prepare('select tier, status, grace_until, current_period_end from subscriptions where profile_id = ?1').bind(who).first(),
  ]);
  if (!p || p.deleted_at) return 'community';
  if (!g && !s) return p.tier;
  const now = nowIso();
  if (g && (!g.ends_at || g.ends_at > now)) return g.tier;
  if (subscriptionGivesAccess(s, now)) return s.tier;
  return 'community';
}

/** private.meets_tier */
export async function meetsTier(env, v, needed) {
  if (!needed || v.superAdmin) return true;
  return tierMeets(env, v.viewAs ? null : v.id, v.viewAs ?? (await effectiveTier(env, v.id)), needed);
}

/** private.module_access_for: 'full', 'view' or 'locked', by the rule in module_access. */
export async function moduleAccessFor(env, v, module) {
  if (v.signedIn && v.superAdmin) return 'full';
  const rule = parse((await env.DB.prepare('select rule from module_access where module_id = ?1').bind(module).first())?.rule);
  if (!rule) return 'full';
  const tier = v.viewAs ?? (await effectiveTier(env, v.id));
  const allowed = await ruleAllows(env, v.viewAs ? null : v.id, tier, rule);
  if (allowed) return 'full';
  return rule.below === 'view' ? 'view' : 'locked';
}

/** private.module_open: the switch is on, or the person is a moderator. */
export const moduleOpen = async (env, v, id) => v.staff || (await moduleOn(env, id));

const MODULE_OFF = {
  projects: 'Projects are switched off right now.', casting: 'Casting calls are switched off right now.', jobs: 'The job board is switched off right now.',
};
/** private.module_insert_guard on projects, project_members, project_requests, project_follows, project_bookmarks,
 *  project_features, casting_calls, jobs and applications: the switch's words when it's off for this person. */
export async function guardModule(env, v, module) {
  if (!(await moduleOpen(env, v, module))) refuse(MODULE_OFF[module] ?? 'This part of the site is switched off right now.');
}

/** What the projects row rules need, worked out once per request. */
export async function projectCtx(env, v) {
  return { locked: (await moduleAccessFor(env, v, 'projects')) === 'locked', open: await moduleOpen(env, v, 'projects') };
}

/**
 * The read rules on projects as SQL over alias `a` (?1 is the reader's id): "see projects you may know about" (the
 * Projects tier rule and the Space), "trashed projects are hidden", "demo rows only while demo content is on",
 * "reported and hidden projects wait for a moderator" and the Projects switch ("module switch").
 */
export function projectSql(v, ctx, a = 'p') {
  if (ctx.locked) return '0';
  const staff = v.staff ? 1 : 0;
  return `(${a}.trashed_at is null
    and (${a}.space_id is null or not exists (select 1 from spaces s where s.id = ${a}.space_id and (s.trashed_at is not null
      or (s.visibility = 'private' and ${v.superAdmin ? 1 : 0} = 0 and not exists (select 1 from space_members sm where sm.space_id = s.id and sm.profile_id = ?1)))))
    and (${a}.is_demo = 0 or ${v.demo ? 1 : 0} = 1)
    and ((${a}.hidden_at is null and not exists (select 1 from project_reports r where r.project_id = ${a}.id and r.status = 'open')) or ${a}.owner_id = ?1 or ${staff} = 1)
    and (${a}.kind <> 'project' or ${ctx.open ? 1 : 0} = 1))`;
}

/** The profile read rules for a card: trashed members hidden (but yourself), demo people only while Demo content is on. */
export const visibleProfileSql = (v, a = 'pr') => `(${a}.trashed_at is null or ${a}.id = ?1) and (${a}.is_demo = 0 or ${v.demo ? 1 : 0} = 1)`;

/** What a card says about an AI account, so its "AI" label shows beside the name; nothing for anyone else (GUIDES-002). */
export const aiFlags = (p) => (p.is_ai === 1 ? { is_ai: true, ai_tag: p.ai_tag === 1, is_demo: p.is_demo === 1 } : {});

/** Cards as supabaseCollab.ts CARD reads them (id, handle, display_name, avatar), keyed by id; hidden people left out. */
export async function cards(env, v, ids) {
  const rows = await byIds(env, 'select id, handle, display_name, avatar, trashed_at, is_ai, ai_tag, is_demo from profiles where id in ({ids})', ids);
  return new Map(rows.filter((r) => (!r.trashed_at || r.id === v.id) && (r.is_demo !== 1 || v.demo))
    .map((r) => [r.id, { id: r.id, handle: r.handle, display_name: r.display_name, avatar: parse(r.avatar), ...aiFlags(r) }]));
}

const nameOf = async (env, id) => (id ? (await env.DB.prepare('select display_name from profiles where id = ?1').bind(id).first())?.display_name : null) ?? 'a member';

/** private.is_active_member for the person asking. */
const activeAccount = async (env, id) => Boolean(id && (await env.DB.prepare('select 1 from profiles where id = ?1 and deleted_at is null and trashed_at is null').bind(id).first()));

// The Projects page: inputs -----------------------------------------------------------------------------------------

const STAGES = ['development', 'pre_production', 'production', 'post_production', 'completed'];
const FORMATS = ['', 'Short', 'Feature', 'Series', 'Anthology', 'Documentary', 'Music Video', 'Web Series', 'Other'];
const NEEDS = ['crew', 'cast', 'collaborators', 'locations', 'writers'];
const str = (x) => (x == null ? '' : typeof x === 'string' ? x : typeof x === 'object' ? JSON.stringify(x) : String(x));

/** private.stage_label */
const stageLabel = (k) => ({ pre_production: 'Pre-Production', production: 'In Production', post_production: 'Post-Production', completed: 'Completed' })[k] ?? 'In Development';

/** private.json_texts: each item trimmed and cut to 60 characters, empty ones left out. */
const jsonTexts = (a) => (Array.isArray(a) ? a : []).filter((x) => x != null).map((x) => left(btrim(str(x)), 60)).filter((x) => btrim(x) !== '');

/** private.clean_needs: known need tags, lower case, once each, in order. */
const cleanNeeds = (n) => [...new Set(n.map((x) => btrim(x).toLowerCase()))].filter((x) => NEEDS.includes(x)).sort();

/** private.check_project_input (one problem at a time, as it raised them). */
function checkProjectInput(d) {
  const t = chars(btrim(str(d.title)));
  if (t < 3 || t > 100) refuse('Project titles need 3 to 100 characters.');
  const s = chars(btrim(str(d.summary)));
  if (s < 10 || s > 300) refuse('Describe the project in 10 to 300 characters.');
  if (!STAGES.includes(d.stageKey ?? 'development')) refuse('Choose a stage.');
  if (!FORMATS.includes(d.format ?? '')) refuse('Choose a format.');
  if (chars(btrim(str(d.genre))) > 40) refuse('Keep the genre to 40 characters.');
  if (chars(btrim(str(d.location))) > 80) refuse('Keep the place to 80 characters.');
  const lf = d.lookingFor ?? [];
  if (!Array.isArray(lf) || lf.length > 8) refuse("List up to 8 roles you're looking for.");
}

/** The columns create_project and save_project write. */
function projectFields(d) {
  const k = d.stageKey ?? 'development';
  const summary = btrim(str(d.summary));
  return {
    title: btrim(str(d.title)), summary, stage_key: k, stage: stageLabel(k), looking_for: JSON.stringify(jsonTexts(d.lookingFor)),
    genre: btrim(str(d.genre)), format: str(d.format), location: btrim(str(d.location)), needs: JSON.stringify(cleanNeeds(jsonTexts(d.needs))),
    lang: detectLang(summary), // set_lang (private.set_content_lang) reads the summary
  };
}

// Who may create, and how many ------------------------------------------------------------------------------------

/** private.can_create_project */
async function canCreateProject(env, v) {
  if (!v.signedIn || !(await activeAccount(env, v.id))) return false;
  return v.staff || (await meetsTier(env, v, 'filmmaker')) || (await moduleOn(env, 'member_projects'));
}

/** private.project_daily_limit: null for the team (no limit). */
const dailyLimit = (v) => (v.staff ? null : 3);

/** The member's newest projects within a day, up to the limit (create_project and my_project_allowance). */
async function madeToday(env, v, cap) {
  const { results } = await env.DB.prepare(`select created_at from projects where owner_id = ?1 and kind = 'project' and created_at > ?2
    order by created_at desc limit ?3`).bind(v.id, ago(DAY), cap).all();
  const oldest = results.length ? results[results.length - 1].created_at : null;
  return { made: results.length, nextAt: oldest ? new Date(Date.parse(oldest) + DAY).toISOString() : null };
}

/** public.can_i_create_projects */
async function canICreate({ env, actor }) {
  return json(await canCreateProject(env, await viewerOf(env, actor)));
}

/** public.my_project_allowance */
async function myAllowance({ env, actor }) {
  const v = await viewerOf(env, actor);
  const cap = dailyLimit(v);
  if (!(await canCreateProject(env, v))) return json({ canCreate: false, limit: cap, left: 0, nextAt: null });
  if (cap === null) return json({ canCreate: true, limit: null, left: null, nextAt: null });
  const { made, nextAt } = await madeToday(env, v, cap);
  return json({ canCreate: made < cap, limit: cap, left: Math.max(cap - made, 0), nextAt: made >= cap ? nextAt : null });
}

// The directory -----------------------------------------------------------------------------------------------------

/** public.project_directory (security invoker, so the projects, project_members and profiles row rules apply). */
async function projectDirectory({ env, actor }) {
  const v = await viewerOf(env, actor);
  const ctx = await projectCtx(env, v);
  const { results } = await env.DB.prepare(`select p.id, p.stage_key, p.genre, p.format, p.location, p.needs, p.created_at, f.rank,
      (select count(*) from project_follows x where x.project_id = p.id) as interested,
      exists (select 1 from project_follows x where x.project_id = p.id and x.profile_id = ?1) as mine,
      exists (select 1 from project_bookmarks x where x.project_id = p.id and x.profile_id = ?1) as saved,
      (select count(*) from project_members m where m.project_id = p.id) as team
    from projects p left join project_features f on f.project_id = p.id
    where p.kind = 'project' and ${projectSql(v, ctx)}
    order by p.created_at desc`).bind(v.id).all();
  const faces = await byIds(env, `select m.project_id, pr.id, pr.handle, pr.display_name, pr.avatar from project_members m join profiles pr on pr.id = m.profile_id
    where m.project_id in ({ids}) and pr.deleted_at is null and ${visibleProfileSql(v)} order by m.joined_at`, results.map((r) => r.id), [v.id]);
  return json(results.map((p) => ({
    id: p.id, stageKey: p.stage_key, genre: p.genre, format: p.format, location: p.location, needs: parse(p.needs) ?? [],
    featuredRank: p.rank ?? null, createdAt: p.created_at, interested: Number(p.interested), iAmInterested: p.mine === 1, saved: p.saved === 1,
    teamSize: Number(p.team),
    faces: faces.filter((f) => f.project_id === p.id).slice(0, 3).map((f) => ({ id: f.id, handle: f.handle, display_name: f.display_name, avatar: parse(f.avatar) })),
  })));
}

// Creating and editing ----------------------------------------------------------------------------------------------

/** public.create_project (with refuse_deleted_account, set_lang and the Projects switch on the insert): the new id. */
async function createProject({ env, actor, request }) {
  const v = await viewerOf(env, actor);
  const { d = {} } = await readJson(request);
  if (!v.signedIn) refuse('Sign in to create a project.');
  if (!(await canCreateProject(env, v))) refuse('Creating projects comes with Collective+ Creator and up.');
  const cap = dailyLimit(v);
  if (cap !== null) {
    const { made, nextAt } = await madeToday(env, v, cap);
    if (made >= cap) {
      const wait = Date.parse(nextAt) - Date.now();
      refuse(`You’ve started ${cap} projects today, which is the daily limit. You can start another `
        + (wait < 3600e3 ? 'in under an hour.' : `in about ${Math.ceil(wait / 3600e3)}${wait <= 3600e3 ? ' hour.' : ' hours.'}`));
    }
  }
  const input = d && typeof d === 'object' ? d : {};
  checkProjectInput(input);
  await guardModule(env, v, 'projects');
  const details = await detailsToSave(env, v, input, null); // image, banner, video and the rest, while project_details is on
  const f = projectFields(input);
  const id = crypto.randomUUID();
  const now = nowIso();
  await env.DB.batch([
    env.DB.prepare(`insert into projects (id, title, kind, stage, stage_key, summary, looking_for, genre, format, location, needs, owner_id, lang, created_at, updated_at)
      values (?1, ?2, 'project', ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?13)`)
      .bind(id, f.title, f.stage, f.stage_key, f.summary, f.looking_for, f.genre, f.format, f.location, f.needs, v.id, f.lang, now),
    env.DB.prepare("insert or ignore into project_members (project_id, profile_id, role, joined_at) values (?1, ?2, 'Creator', ?3)").bind(id, v.id, now),
    ...(details ? [detailsStatement(env, id, details)] : []),
  ]);
  return json(id);
}

/** public.save_project (and clear_translations_on_edit when the summary or its language changed). */
async function saveProject({ env, actor, params, request }) {
  const v = await viewerOf(env, actor);
  const { d = {} } = await readJson(request);
  const p = isId(params.id) ? await env.DB.prepare('select * from projects where id = ?1 and trashed_at is null').bind(params.id).first() : null;
  if (!p) refuse("That project isn't here.");
  if (!(v.staff || (v.signedIn && p.owner_id === v.id))) refuse("Only the project's owner or the team can edit it.");
  const input = d && typeof d === 'object' ? d : {};
  checkProjectInput(input);
  const details = await detailsToSave(env, v, input, p.id);
  const f = projectFields(input);
  const out = [env.DB.prepare(`update projects set title = ?2, summary = ?3, stage_key = ?4, stage = ?5, looking_for = ?6, genre = ?7, format = ?8,
      location = ?9, needs = ?10, lang = ?11, updated_at = ?12 where id = ?1`)
    .bind(p.id, f.title, f.summary, f.stage_key, p.kind === 'project' ? f.stage : p.stage, f.looking_for, f.genre, f.format, f.location, f.needs, f.lang, nowIso())];
  if (f.summary !== p.summary || f.lang !== p.lang) out.push(env.DB.prepare("delete from content_translations where kind = 'project' and item_id = ?1").bind(p.id));
  if (details) out.push(detailsStatement(env, p.id, details));
  // SA-001: the team (the Super Admin included) editing someone else's project leaves an audit line.
  const fields = ['title', 'summary', 'stage_key', 'looking_for', 'genre', 'format', 'location', 'needs', 'lang'];
  const changed = fields.filter((k) => JSON.stringify(f[k] ?? null) !== JSON.stringify(p[k] ?? null));
  if (changed.length || details) {
    out.push(othersContentAudit(env, v.id, p.owner_id, 'project', `Edited ${await nameOf(env, p.owner_id)}'s project ${left(f.title ?? p.title, 60)}`,
      { kind: 'project', target: p.id, before: Object.fromEntries(changed.map((k) => [k, p[k] ?? null])), after: Object.fromEntries(changed.map((k) => [k, f[k] ?? null])),
        detail: changed.length ? `Changed the ${changed.join(', ')}` : 'Changed the details' }));
  }
  await env.DB.batch(out.filter(Boolean));
  return json(true);
}

/** public.toggle_project_interest and public.toggle_project_bookmark: true when now on. */
function toggle(table, signInWords) {
  return async ({ env, actor, params }) => {
    const v = await viewerOf(env, actor);
    if (!v.signedIn) refuse(signInWords);
    const p = isId(params.id) ? await env.DB.prepare('select id, kind from projects where id = ?1 and trashed_at is null').bind(params.id).first() : null;
    if (!p) refuse("That project isn't here.");
    const gone = await env.DB.prepare(`delete from ${table} where project_id = ?1 and profile_id = ?2`).bind(p.id, v.id).run();
    if (gone.meta.changes > 0) return json(false);
    if (p.kind === 'project') await guardModule(env, v, 'projects');
    await env.DB.prepare(`insert into ${table} (project_id, profile_id, created_at) values (?1, ?2, ?3)`).bind(p.id, v.id, nowIso()).run();
    return json(true);
  };
}

/** public.save_featured_projects */
async function saveFeatured({ env, actor, request }) {
  const v = await viewerOf(env, actor);
  const { projects } = await readJson(request);
  const picked = [...new Set((Array.isArray(projects) ? projects : []).filter((x) => x != null).map(String))];
  if (!v.staff) refuse('Only the team can pick featured projects.');
  if (picked.length > 8) refuse('Feature up to 8 projects.');
  const real = picked.length ? await byIds(env, "select id from projects where kind = 'project' and trashed_at is null and id in ({ids})", picked) : [];
  if (real.length !== picked.length) refuse('Only projects can be featured.');
  const now = nowIso();
  await env.DB.batch([
    env.DB.prepare('delete from project_features'),
    ...picked.map((id, i) => env.DB.prepare('insert into project_features (project_id, rank, picked_by, picked_at) values (?1, ?2, ?3, ?4)').bind(id, i + 1, v.id, now)),
    auditStatement(env, v.id, 'project', 'Changed featured projects', { detail: `${picked.length} featured` }),
  ]);
  return json(true);
}

// Reports and moderation ----------------------------------------------------------------------------------------------

const REASONS = Object.keys(REASON_LABELS);
const underReview = async (env, id) => Boolean(await env.DB.prepare("select 1 from project_reports where project_id = ?1 and status = 'open'").bind(id).first());

/** public.report_project: the report's id. */
async function reportProject({ env, actor, params, request }) {
  const v = await viewerOf(env, actor);
  const { reason = null, note = '' } = await readJson(request);
  const clean = btrim(str(note));
  if (!v.signedIn) refuse('Join the Collective to report something.');
  if (await env.DB.prepare('select 1 from profiles where id = ?1 and deleted_at is not null').bind(v.id).first()) refuse('This account was deleted.');
  const p = isId(params.id) ? await env.DB.prepare("select * from projects where id = ?1 and trashed_at is null and kind = 'project'").bind(params.id).first() : null;
  // private.project_visible
  if (!p || !((p.hidden_at === null && !(await underReview(env, p.id))) || p.owner_id === v.id || v.staff)) refuse("That project isn't here.");
  if (p.owner_id === v.id) refuse("You can't report your own project.");
  if (!REASONS.includes(reason)) refuse('Pick a reason.');
  if (chars(clean) > 500) refuse('Keep the note under 500 characters.');
  if (reason === 'other' && clean === '') refuse("Say what's wrong, so a moderator knows what to look for.");
  if (await env.DB.prepare("select 1 from project_reports where project_id = ?1 and reporter_id = ?2 and status = 'open'").bind(p.id, v.id).first()) {
    refuse("You've already reported this project. A moderator will look at it.");
  }
  const today = await env.DB.prepare('select count(*) as n from project_reports where reporter_id = ?1 and created_at > ?2').bind(v.id, ago(DAY)).first();
  if (today.n >= 10) refuse("You've reported 10 projects today. If something else needs a look, tell a moderator.");
  const id = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare('insert into project_reports (id, project_id, reporter_id, reason, note, created_at) values (?1, ?2, ?3, ?4, ?5, ?6)').bind(id, p.id, v.id, reason, clean, nowIso()),
    auditStatement(env, v.id, 'project', `Reported ${await nameOf(env, p.owner_id)}'s project ${left(p.title, 60)}`,
      { detail: `${REASON_LABELS[reason]}. Hidden until a moderator looks at it.` }),
  ]);
  return json(id);
}

/** public.project_report_queue: null for anyone but moderators. */
async function reportQueue({ env, actor }) {
  const v = await viewerOf(env, actor);
  if (!v.signedIn || !v.staff) return json(null);
  const { results } = await env.DB.prepare(`select r.id, r.reason, r.note, r.created_at, p.id as project_id, p.title, p.summary, p.owner_id, p.hidden_at, p.created_at as project_created
    from project_reports r join projects p on p.id = r.project_id and p.trashed_at is null where r.status = 'open' order by r.created_at`).all();
  const groups = new Map();
  for (const r of results) {
    if (!groups.has(r.project_id)) groups.set(r.project_id, []);
    groups.get(r.project_id).push(r);
  }
  const owners = [...new Set(results.map((r) => r.owner_id).filter(Boolean))];
  const people = new Map((await byIds(env, 'select * from profiles where id in ({ids})', owners)).map((p) => [p.id, p]));
  const roles = await rolesOf(env, [...people.keys()]);
  const items = [];
  for (const rs of groups.values()) {
    const p = rs[0];
    const o = people.get(p.owner_id);
    // private.member_card of a missing owner reads as an empty card.
    const owner = o ? await memberCard(env, actor, o, roles.get(o.id) ?? []) : { id: null, handle: null, display_name: null, avatar: null };
    items.push({
      projectId: p.project_id, title: p.title, summary: p.summary, owner, hidden: p.hidden_at !== null, createdAt: p.project_created,
      firstReportedAt: rs[0].created_at, reports: rs.map((r) => ({ id: r.id, reason: r.reason, note: r.note, createdAt: r.created_at })),
    });
  }
  return json(items.sort((a, b) => (a.firstReportedAt < b.firstReportedAt ? -1 : a.firstReportedAt > b.firstReportedAt ? 1 : 0)));
}

/** public.resolve_project_report: how many reports were closed. */
async function resolveReport({ env, actor, params, request }) {
  const v = await viewerOf(env, actor);
  const { action = null, note = '' } = await readJson(request);
  const clean = btrim(str(note)) || null;
  if (!v.staff) refuse('Only moderators handle reports.');
  if (action !== 'dismiss' && action !== 'hide') refuse('Choose Leave it up or Hide.');
  if (chars(clean ?? '') > 500) refuse('Keep the note under 500 characters.');
  const p = isId(params.id) ? await env.DB.prepare('select * from projects where id = ?1').bind(params.id).first() : null;
  if (!p) refuse("That project isn't here.");
  const { results: open } = await env.DB.prepare("select id, reporter_id from project_reports where project_id = ?1 and status = 'open'").bind(p.id).all();
  if (!open.length) refuse('These reports were already handled.');
  const now = nowIso();
  const link = `/projects/${p.id}`;
  const out = [];
  if (action === 'hide') {
    out.push(
      env.DB.prepare('update projects set hidden_at = coalesce(hidden_at, ?2), hidden_by = coalesce(hidden_by, ?3) where id = ?1').bind(p.id, now, v.id),
      ...notifyStatements(env, p.owner_id, 'report_outcome', null, { link, detail: 'project_hidden' }),
    );
  }
  out.push(env.DB.prepare(`update project_reports set status = ?2, resolved_at = ?3, resolved_by = ?4, resolution_note = ?5 where project_id = ?1 and status = 'open'`)
    .bind(p.id, action === 'hide' ? 'actioned' : 'dismissed', now, v.id, clean));
  for (const r of open) out.push(...notifyStatements(env, r.reporter_id, 'report_outcome', null, { link, detail: action === 'hide' ? 'hidden' : 'dismissed' }));
  const n = open.length;
  const owner = await nameOf(env, p.owner_id);
  out.push(auditStatement(env, v.id, 'project',
    action === 'hide' ? `Hid ${owner}'s project ${left(p.title, 60)} after a report` : `Left up ${owner}'s project ${left(p.title, 60)} after a report`,
    { detail: `${n}${n === 1 ? ' report' : ' reports'}${clean !== null ? `. Note: "${clean}"` : ''}` }));
  await env.DB.batch(out);
  return json(n);
}

/** public.set_project_hidden */
async function setHidden({ env, actor, params, request }) {
  const v = await viewerOf(env, actor);
  const { hidden = null } = await readJson(request);
  if (!v.staff) refuse('Only moderators can hide or show a project.');
  const p = isId(params.id) ? await env.DB.prepare('select * from projects where id = ?1 and trashed_at is null').bind(params.id).first() : null;
  if (!p) refuse("That project isn't here.");
  if (typeof hidden !== 'boolean') refuse('Choose Hide or Show.');
  if (hidden === (p.hidden_at !== null)) return json(true);
  await env.DB.batch([
    env.DB.prepare('update projects set hidden_at = ?2, hidden_by = ?3 where id = ?1').bind(p.id, hidden ? nowIso() : null, hidden ? v.id : null),
    auditStatement(env, v.id, 'project', `${hidden ? 'Hid ' : 'Showed again '}${await nameOf(env, p.owner_id)}'s project ${left(p.title, 60)}`),
  ]);
  return json(true);
}

/** public.project_review_state: 'hidden', 'in_review' or null, for the owner and moderators only. */
async function reviewState({ env, actor, params }) {
  const v = await viewerOf(env, actor);
  if (!v.signedIn || !isId(params.id)) return json(null);
  const p = await env.DB.prepare('select id, owner_id, hidden_at from projects where id = ?1').bind(params.id).first();
  if (!p || !(p.owner_id === v.id || v.staff)) return json(null);
  return json(p.hidden_at !== null ? 'hidden' : (await underReview(env, p.id)) ? 'in_review' : null);
}

// The team and asking to join ----------------------------------------------------------------------------------------

/** private.owns_project: the Super Admin, or the owner of a project that isn't in the trash. */
const ownsProject = async (env, v, id) => v.superAdmin
  || Boolean(v.signedIn && isId(id) && (await env.DB.prepare('select 1 from projects where id = ?1 and owner_id = ?2 and trashed_at is null').bind(id, v.id).first()));

/** Credits kept by name for deleted members (migration 0069; none before it). */
async function formerCredits(env, projectId) {
  try {
    return (await env.DB.prepare('select name, role, joined_at from project_former_credits where project_id = ?1 order by joined_at').bind(projectId).all()).results;
  } catch { return []; }
}

/**
 * getProjectDetail's three reads, with the row rules supabaseCollab.ts relied on: the project (projects rules), its team
 * ("the team shows with its project") and its join requests ("requesters and owners see join requests"), each with the
 * Projects switch. Team members and requesters whose profile the reader can't see are left out.
 */
async function projectTeam({ env, actor, params }) {
  const v = await viewerOf(env, actor);
  if (!isId(params.id)) return json({ project: null, team: [], requests: [] });
  const ctx = await projectCtx(env, v);
  const project = await env.DB.prepare(`select p.owner_id, p.status from projects p where p.id = ?2 and ${projectSql(v, ctx)}`).bind(v.id, params.id).first();
  const team = project
    ? (await env.DB.prepare('select profile_id, role, joined_at from project_members where project_id = ?1 order by joined_at').bind(params.id).all()).results
    : [];
  // private.project_open, read straight from the row (it ignores the projects rules).
  const raw = await env.DB.prepare('select kind from projects where id = ?1').bind(params.id).first();
  const open = !raw || raw.kind !== 'project' || ctx.open;
  const requests = open && v.signedIn
    ? (await env.DB.prepare(`select id, requester_id, role, message, status, created_at from project_requests where project_id = ?2
        and (requester_id = ?1 or ${v.superAdmin ? 1 : 0} = 1 or ${project && project.owner_id === v.id ? 1 : 0} = 1) order by created_at desc`).bind(v.id, params.id).all()).results
    : [];
  const people = await cards(env, v, [...team.map((t) => t.profile_id), ...requests.map((r) => r.requester_id)]);
  const former = project ? await formerCredits(env, params.id) : [];
  return json({
    project: project ? { owner_id: project.owner_id, status: project.status } : null,
    team: [...team.filter((t) => people.has(t.profile_id)).map((t) => ({ role: t.role, joined_at: t.joined_at, member: people.get(t.profile_id) })),
      // A deleted member's credit (member_actions Delete): the name only, as plain text; no card, no link, no id.
      ...former.map((f) => ({ role: f.role, joined_at: f.joined_at, member: null, name: f.name }))],
    requests: requests.filter((r) => people.has(r.requester_id))
      .map((r) => ({ id: r.id, role: r.role, message: r.message, status: r.status, created_at: r.created_at, requester: people.get(r.requester_id) })),
  });
}

/** public.request_to_join: the request's id. */
async function requestToJoin({ env, actor, params, request }) {
  const v = await viewerOf(env, actor);
  const { role = '', message = '' } = await readJson(request);
  if (!v.signedIn) refuse('Sign in to ask to join.');
  if ((await moduleAccessFor(env, v, 'projects')) !== 'full') refuse('Joining projects starts at Collective+ Emerging.');
  const p = isId(params.id) ? await env.DB.prepare('select id, kind, status, owner_id from projects where id = ?1 and trashed_at is null').bind(params.id).first() : null;
  if (!p) refuse("That project isn't here.");
  if (p.status !== 'open') refuse("This project isn't taking people right now.");
  if (p.owner_id === v.id || (await env.DB.prepare('select 1 from project_members where project_id = ?1 and profile_id = ?2').bind(p.id, v.id).first())) {
    refuse("You're already on this team.");
  }
  if (chars(btrim(str(role))) < 2) refuse("Say which role you'd like to take on.");
  if (chars(btrim(str(message))) < 10) refuse('Write a few words about yourself (10 characters or more).');
  if (await env.DB.prepare("select 1 from project_requests where project_id = ?1 and requester_id = ?2 and status = 'pending'").bind(p.id, v.id).first()) {
    refuse('You already asked to join. The owner will answer.');
  }
  const today = await env.DB.prepare('select count(*) as n from project_requests where requester_id = ?1 and created_at > ?2').bind(v.id, ago(DAY)).first();
  if (today.n >= 20) refuse("You've asked to join 20 projects today. Try again tomorrow.");
  if (p.kind === 'project') await guardModule(env, v, 'projects');
  const id = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare('insert into project_requests (id, project_id, requester_id, role, message, created_at) values (?1, ?2, ?3, ?4, ?5, ?6)')
      .bind(id, p.id, v.id, left(btrim(str(role)), 80), left(btrim(str(message)), 1000), nowIso()),
    ...notifyStatements(env, p.owner_id, 'join_request', v.id, { link: `/projects/${p.id}` }),
  ]);
  return json(id);
}

/** public.answer_join_request */
async function answerJoinRequest({ env, actor, params, request }) {
  const v = await viewerOf(env, actor);
  const { accept } = await readJson(request);
  const r = isId(params.id) ? await env.DB.prepare('select * from project_requests where id = ?1').bind(params.id).first() : null;
  if (!r || !(await ownsProject(env, v, r.project_id))) refuse("That request isn't yours to answer.");
  if (r.status !== 'pending') refuse('That request was already answered.');
  const now = nowIso();
  const out = [env.DB.prepare('update project_requests set status = ?2, answered_at = ?3 where id = ?1').bind(r.id, accept ? 'accepted' : 'declined', now)];
  if (accept) {
    const p = await env.DB.prepare('select kind from projects where id = ?1').bind(r.project_id).first();
    if (p?.kind === 'project') await guardModule(env, v, 'projects');
    out.push(env.DB.prepare('insert or ignore into project_members (project_id, profile_id, role, joined_at) values (?1, ?2, ?3, ?4)').bind(r.project_id, r.requester_id, r.role, now));
  }
  out.push(...notifyStatements(env, r.requester_id, 'join_answer', v.id, { link: `/projects/${r.project_id}`, detail: accept ? 'accepted' : 'declined' }));
  const owner = (await env.DB.prepare('select owner_id from projects where id = ?1').bind(r.project_id).first())?.owner_id;
  out.push(othersContentAudit(env, v.id, owner, 'project', `${accept ? 'Accepted' : 'Declined'} a join request on a member's project`,
    { kind: 'project', target: r.project_id, after: { requester: r.requester_id, accepted: Boolean(accept) } }));
  await env.DB.batch(out.filter(Boolean));
  return json(true);
}

/** public.withdraw_join_request */
async function withdrawJoinRequest({ env, actor, params }) {
  const v = await viewerOf(env, actor);
  const res = v.signedIn && isId(params.id)
    ? await env.DB.prepare("update project_requests set status = 'withdrawn', answered_at = ?3 where id = ?1 and requester_id = ?2 and status = 'pending'").bind(params.id, v.id, nowIso()).run()
    : null;
  if (!res || res.meta.changes === 0) refuse("There's no open request to withdraw.");
  return json(true);
}

/** public.leave_project */
async function leaveProject({ env, actor, params, request }) {
  const v = await viewerOf(env, actor);
  const { member: who = null } = await readJson(request);
  if ((!v.signedIn || who !== v.id) && !(await ownsProject(env, v, params.id))) refuse('Only the owner can remove people from the team.');
  const res = isId(params.id) && typeof who === 'string'
    ? await env.DB.prepare('delete from project_members where project_id = ?1 and profile_id = ?2').bind(params.id, who).run()
    : null;
  if (!res || res.meta.changes === 0) refuse("That person isn't on the team.");
  if (who !== v.id) {
    const owner = (await env.DB.prepare('select owner_id from projects where id = ?1').bind(params.id).first())?.owner_id;
    const line = othersContentAudit(env, v.id, owner, 'project', "Took a member off a member's project team", { kind: 'project', target: params.id, before: { member: who } });
    if (line) await line.run();
  }
  return json(true);
}

// A project page's About ---------------------------------------------------------------------------------------------

/**
 * setPageAbout for a project: "moderators and the super-admin edit projects" (not trashed, Projects switch), read back
 * through the projects rules, with check_rich_text ('Project details', 2000) and audit_content + note_audit_change.
 */
async function projectAbout({ env, actor, params, request }) {
  const { text } = await readJson(request, 32 * 1024);
  const v = await viewerOf(env, actor);
  const ctx = await projectCtx(env, v);
  const p = v.staff && isId(params.id) ? await env.DB.prepare(`select p.* from projects p where p.id = ?2 and ${projectSql(v, ctx)}`).bind(v.id, params.id).first() : null;
  if (!p) refuse("You can't change this page.");
  const description = cleanRichText(text);
  if (description !== p.description) {
    raiseProblems(richTextProblems(description, 2000, 'Project details'));
    await env.DB.batch([
      env.DB.prepare('update projects set description = ?2, updated_at = ?3 where id = ?1').bind(p.id, description, nowIso()),
      auditStatement(env, v.id, 'project', `Edited About for ${p.title}`, { kind: 'project', target: p.id, before: { description: p.description }, after: { description } }),
    ]);
  }
  return json({ description });
}

/** setPageShowAvatar for a project: projects have no picture over the banner (no show_avatar column), as the app says. */
async function projectShowAvatar() {
  refuse('This page has no picture over its banner.');
}

// Routes -----------------------------------------------------------------------------------------------------------

const wrap = (fn) => (ctx) => run(() => fn(ctx));

export const projectRoutes = [
  { method: 'GET', path: '/project-directory', module: 'projects', allow: anyone, handler: wrap(projectDirectory) },
  { method: 'GET', path: '/project-can-create', module: 'projects', allow: anyone, handler: wrap(canICreate) },
  { method: 'GET', path: '/project-allowance', module: 'projects', allow: anyone, handler: wrap(myAllowance) },
  { method: 'POST', path: '/project-create', module: 'projects', allow: anyone, handler: wrap(createProject) },
  { method: 'POST', path: '/project-featured', module: 'projects', allow: anyone, handler: wrap(saveFeatured) },
  { method: 'GET', path: '/project-reports', module: 'projects', allow: anyone, handler: wrap(reportQueue) },
  { method: 'POST', path: '/projects/:id/details', module: 'projects', allow: anyone, handler: wrap(saveProject) },
  { method: 'POST', path: '/projects/:id/interest', module: 'projects', allow: anyone, handler: wrap(toggle('project_follows', 'Sign in to follow a project.')) },
  { method: 'POST', path: '/projects/:id/bookmark', module: 'projects', allow: anyone, handler: wrap(toggle('project_bookmarks', 'Sign in to save a project.')) },
  { method: 'POST', path: '/projects/:id/report', module: 'projects', allow: anyone, handler: wrap(reportProject) },
  { method: 'POST', path: '/projects/:id/resolve-report', module: 'projects', allow: anyone, handler: wrap(resolveReport) },
  { method: 'POST', path: '/projects/:id/hidden', module: 'projects', allow: anyone, handler: wrap(setHidden) },
  { method: 'GET', path: '/projects/:id/review-state', module: 'projects', allow: anyone, handler: wrap(reviewState) },
  { method: 'GET', path: '/projects/:id/team', module: 'projects', allow: anyone, handler: wrap(projectTeam) },
  { method: 'POST', path: '/projects/:id/join-requests', module: 'projects', allow: anyone, handler: wrap(requestToJoin) },
  { method: 'POST', path: '/join-requests/:id/answer', module: 'projects', allow: anyone, handler: wrap(answerJoinRequest) },
  { method: 'POST', path: '/join-requests/:id/withdraw', module: 'projects', allow: anyone, handler: wrap(withdrawJoinRequest) },
  { method: 'POST', path: '/projects/:id/leave', module: 'projects', allow: anyone, handler: wrap(leaveProject) },
  { method: 'POST', path: '/projects/:id/about', module: 'projects', allow: anyone, handler: wrap(projectAbout) },
  { method: 'POST', path: '/projects/:id/show-avatar', module: 'projects', allow: anyone, handler: wrap(projectShowAvatar) },
];
