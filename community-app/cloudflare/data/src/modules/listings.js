// Casting calls, the Job board, applications and saved listings: piece 6 of moving the app to Cloudflare. Each route
// stands in for the Supabase function or row rule named next to it (20261113130000_community_features_two.sql,
// 20261116200000_casting_calls_module.sql, 20261116210000_job_board_module.sql, 20261117152000_module_switches.sql),
// with the same refusal words, tier words included. Rows come back in the shapes supabaseCollab.ts maps (CallRow,
// JobRow and the application rows), booleans as true/false and roles as JSON.
import { anyone } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';
import { auditStatement } from '../audit.js';
import { notifyStatements } from '../notify.js';
import { btrim, chars, raiseProblems } from '../rules/profile.js';
import { viewerOf, byIds } from '../posts.js';
import {
  run, refuse, isId, parse, left, meetsTier, moduleAccessFor, moduleOpen, guardModule, projectCtx, projectSql, cards,
} from './projects.js';
import { gateOpen } from '../modules.js';
import { auditionApplyCheck, tapeLinkOk } from './auditions.js';

const ago = (ms) => new Date(Date.now() - ms).toISOString();
const DAY = 86400e3;
const today = () => nowIso().slice(0, 10);
const wrap = (fn) => (ctx) => run(() => fn(ctx));

/** jsonb ->> : the value as text (null for a missing key or JSON null). */
const txt = (x) => (x === undefined || x === null ? null : typeof x === 'string' ? x : typeof x === 'object' ? JSON.stringify(x) : String(x));
const has = (d, k) => Object.prototype.hasOwnProperty.call(d, k);
/** (d->>'x')::boolean, with a missing value read as false. */
const bool = (x) => x === true || (typeof x === 'number' && x !== 0) || (typeof x === 'string' && /^\s*(t|true|y|yes|on|1)\s*$/i.test(x));
const nullif = (x) => (x === null || x === '' ? null : x);
const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v === 'object' ? 'object' : typeof v);
const asDate = (x) => { const s = txt(x); return s === null ? null : s; };

/** private.try_uuid */
const tryUuid = (x) => { const s = btrim(txt(x) ?? ''); return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s) ? s.toLowerCase() : null; };

// The row rules ---------------------------------------------------------------------------------------------------

/** "members see casting calls" (signed in, Projects not locked, the call's project readable), "trashed members' casting
 *  calls are hidden", "demo rows only while demo content is on" and the Casting calls switch. Null: no rows at all. */
async function castingCtx(env, v) {
  if (!v.signedIn) return null;
  const pctx = await projectCtx(env, v);
  if (pctx.locked || !(await moduleOpen(env, v, 'casting'))) return null;
  return { pctx };
}
const castingSql = (v, ctx, a = 'c') => `(${a}.project_id is null or exists (select 1 from projects p where p.id = ${a}.project_id and ${projectSql(v, ctx.pctx)}))
  and not exists (select 1 from profiles tx where tx.id = ${a}.created_by and tx.trashed_at is not null)
  and (${a}.is_demo = 0 or ${v.demo ? 1 : 0} = 1)`;

/** "members see the job board" (signed in, the Job board not locked), "trashed members' jobs are hidden" and the switch. */
async function jobsOk(env, v) {
  return v.signedIn && (await moduleAccessFor(env, v, 'jobs')) !== 'locked' && (await moduleOpen(env, v, 'jobs'));
}
const jobSql = (a = 'j') => `not exists (select 1 from profiles tx where tx.id = ${a}.created_by and tx.trashed_at is not null)`;

// The listing archive (Joey, Nov 28, 2026: "Build it") ------------------------------------------------------------------

export const ARCHIVE_AFTER_DAYS = 90;
/** The listing_archive switch: on only when its row says so (a missing row is off). */
export async function archiveOn(env) {
  const row = await env.DB.prepare("select enabled from community_modules where id = 'listing_archive'").first();
  return row?.enabled === 1 && (await gateOpen(env, 'listing_archive'));
}
/** While the switch is on, an archived listing is seen only by its owner, the team and anyone who saved it. `me` is the
 *  bind that holds the reader's id; an empty string when the switch is off. */
const archiveSql = (on, v, col, a, me) => (on && !v.staff
  ? `(${a}.archived_at is null or ${a}.created_by = ${me} or exists (select 1 from saved_listings sv where sv.owner_id = ${me} and sv.${col} = ${a}.id))`
  : '');
/** When a listing is saved: closed_at is set the first time it leaves 'open' and kept while it stays closed or filled.
 *  An open listing has no closed_at; it stays archived only while its apply-by date is still past (a listing whose
 *  apply-by date has passed counts as closed, as on the site), so moving the date on or clearing it brings it back. */
const closedDates = (old, status, applyBy, now) => (status === 'open'
  ? { closed_at: null, archived_at: applyBy && applyBy < now.slice(0, 10) ? old.archived_at ?? null : null }
  : { closed_at: old.status === 'open' || !old.closed_at ? now : old.closed_at, archived_at: old.archived_at ?? null });

/** The daily job (cron '0 9 * * *'): archives casting calls and jobs closed (or filled) 90 days ago or more, and open
 *  ones whose apply-by date passed 90 days ago or more (they show as Closed on the site). Nothing while the switch is
 *  off. Answers { status, body } like the other scheduled jobs. */
export async function runListingArchive(env, at = new Date()) {
  if (!(await archiveOn(env))) return { status: 200, body: { skipped: 'The listing archive is switched off.' } };
  const cutoff = new Date(at.getTime() - ARCHIVE_AFTER_DAYS * DAY).toISOString();
  const now = at.toISOString();
  const [calls, jobs] = await env.DB.batch(['casting_calls', 'jobs'].map((t) => env.DB.prepare(
    `update ${t} set archived_at = ?2 where archived_at is null and ((status <> 'open' and closed_at is not null and closed_at <= ?1)
      or (status = 'open' and apply_by is not null and apply_by <> '' and apply_by <= ?3))`).bind(cutoff, now, cutoff.slice(0, 10))));
  return { status: 200, body: { calls: calls.meta.changes, jobs: jobs.meta.changes } };
}

/** The applications Module switch rule: casting applications follow Casting calls, the rest the Job board. */
// Images on job posts (Joey, Nov 28, 2026: "Allow Jobs to have images attached") ------------------------------------------

const MAX_JOB_IMAGES = 5;
/** The job_images switch: on only when its row says so (a missing row is off). */
export async function jobImagesOn(env) {
  return (await env.DB.prepare("select enabled from community_modules where id = 'job_images'").first())?.enabled === 1
    && (await gateOpen(env, 'job_images'));
}
/** An image the media Worker stored for a post upload: {owner}/{file id}.{type}, in the uploader's own folder. */
const imagePath = (p) => typeof p === 'string' && /^[0-9a-f-]{36}\/[A-Za-z0-9_-]{8,64}\.(webp|png|jpg|jpeg)$/.test(p);
/** Each job's images in order, while the switch is on (an empty list otherwise). */
async function imagesOf(env, ids) {
  const out = new Map(ids.map((id) => [id, []]));
  if (!ids.length || !(await jobImagesOn(env))) return out;
  const rows = await byIds(env, 'select job_id, path, position from job_images where job_id in ({ids}) order by job_id, position', ids);
  for (const r of rows) out.get(r.job_id)?.push(r.path);
  return out;
}
/** The images a save asks for, checked: a list of up to 5, no repeats, each one the saver's own upload or already on
 *  the job. Answers null when the save leaves the images as they are. */
async function imagesToSave(env, v, d, jobId) {
  if (!has(d, 'images')) return null;
  const list = d.images ?? [];
  if (!Array.isArray(list)) refuse('Those images can\'t be used.');
  if (!(await jobImagesOn(env))) {
    if (list.length) refuse('Job images are switched off right now.');
    return null;
  }
  if (list.length > MAX_JOB_IMAGES) refuse(`Add up to ${MAX_JOB_IMAGES} images.`);
  if (list.some((p) => !imagePath(p)) || new Set(list).size !== list.length) refuse('Those images can\'t be used.');
  const kept = new Set(jobId ? (await env.DB.prepare('select path from job_images where job_id = ?1').bind(jobId).all()).results.map((r) => r.path) : []);
  if (list.some((p) => !kept.has(p) && !p.startsWith(`${v.id}/`))) refuse('That image isn\'t yours.');
  return list;
}
const imageStatements = (env, jobId, list) => [
  env.DB.prepare('delete from job_images where job_id = ?1').bind(jobId),
  ...list.map((p, i) => env.DB.prepare('insert into job_images (job_id, path, position) values (?1, ?2, ?3)').bind(jobId, p, i)),
];
/** Whether the reader may see a job, by the same rules as the Job board (switches, trash and the listing archive). */
export async function canSeeJob(env, v, id) {
  return (await readJobs(env, v, 'j.id = ?1', [id], '')).length > 0;
}

async function applicationSwitches(env, v) {
  return { casting: await moduleOpen(env, v, 'casting'), jobs: await moduleOpen(env, v, 'jobs') };
}
const applicationSwitchSql = (sw, a = 'a') => `((${a}.casting_call_id is not null and ${sw.casting ? 1 : 0} = 1) or (${a}.casting_call_id is null and ${sw.jobs ? 1 : 0} = 1))`;

// Row shapes ------------------------------------------------------------------------------------------------------

const callRow = (c, people) => ({
  id: c.id, project_id: c.project_id, title: c.title, role_name: c.role_name, description: c.description, paid: c.paid === 1, pay: c.pay,
  shoot_dates: c.shoot_dates, location: c.location, remote: c.remote === 1, apply_by: c.apply_by, status: c.status, created_at: c.created_at,
  roles: parse(c.roles), union_status: c.union_status, production_type: c.production_type, audition: c.audition, audition_notes: c.audition_notes,
  featured_at: c.featured_at, closed_at: c.closed_at ?? null, archived_at: c.archived_at ?? null, poster: people.get(c.created_by) ?? null,
});
const jobRow = (j, people, images) => ({
  id: j.id, title: j.title, kind: j.kind, department: j.department, rate: j.rate, dates: j.dates, location: j.location, remote: j.remote === 1,
  description: j.description, apply_by: j.apply_by, status: j.status, created_at: j.created_at, positions: j.positions, experience: j.experience,
  pay_type: j.pay_type, union_status: j.union_status, featured_at: j.featured_at, closed_at: j.closed_at ?? null, archived_at: j.archived_at ?? null,
  poster: people.get(j.created_by) ?? null, images: images?.get(j.id) ?? [],
});

async function readCalls(env, v, extra = '', binds = [], tail = 'order by c.created_at desc limit 100') {
  const ctx = await castingCtx(env, v);
  if (!ctx) return [];
  const arch = archiveSql(await archiveOn(env), v, 'casting_call_id', 'c', '?1');
  const where = [castingSql(v, ctx), arch, extra].filter(Boolean).join(' and ');
  const { results } = await env.DB.prepare(`select c.* from casting_calls c where ${where} ${tail}`).bind(v.id, ...binds).all();
  const people = await cards(env, v, results.map((c) => c.created_by));
  return results.map((c) => callRow(c, people));
}
/** Jobs the reader may see; `extra` numbers its own binds from ?1. */
async function readJobs(env, v, extra = '', binds = [], tail = 'order by j.created_at desc limit 100') {
  if (!(await jobsOk(env, v))) return [];
  // The reader's id goes after the caller's own binds, so `extra` keeps numbering from ?1.
  const arch = archiveSql(await archiveOn(env), v, 'job_id', 'j', `?${binds.length + 1}`);
  const where = [jobSql(), arch, extra].filter(Boolean).join(' and ');
  const { results } = await env.DB.prepare(`select j.* from jobs j where ${where} ${tail}`).bind(...binds, ...(arch ? [v.id] : [])).all();
  const people = await cards(env, v, results.map((j) => j.created_by));
  const images = await imagesOf(env, results.map((j) => j.id));
  return results.map((j) => jobRow(j, people, images));
}

// Casting calls ---------------------------------------------------------------------------------------------------

/** listCastingCalls: the casting_calls rules, open ones unless asked for all, newest 100. */
async function listCalls({ env, actor, url }) {
  const v = await viewerOf(env, actor);
  const where = [];
  const binds = [];
  if (url.searchParams.get('closed') !== '1') where.push("c.status = 'open'");
  const project = url.searchParams.get('project');
  if (project) { binds.push(project); where.push(`c.project_id = ?${binds.length + 1}`); }
  return json(await readCalls(env, v, where.join(' and '), binds));
}

/** True when the reader may see this casting call (ifc auditions reads its details through this). */
export async function canSeeCall(env, v, id) {
  return isId(id) && (await readCalls(env, v, 'c.id = ?2', [id], '')).length > 0;
}

/** True when this member (an actor: { signedIn, id, role }) may open this casting call, by the listing's own rules (CAST-001: casting alerts). */
export async function canSeeCallAs(env, actor, id) {
  return canSeeCall(env, await viewerOf(env, actor), id);
}

/** ifc auditions (audition_tracker): the casting calls this reader may see, by id, for their own audition list. */
export async function visibleCallsByIds(env, v, ids) {
  const ctx = await castingCtx(env, v);
  return ctx ? byIds(env, `select c.id, c.title, c.role_name, c.roles, c.apply_by, c.status from casting_calls c where c.id in ({ids}) and ${castingSql(v, ctx)}`, ids, [v.id]) : [];
}

/** getCastingCall */
async function getCall({ env, actor, params }) {
  const v = await viewerOf(env, actor);
  return json((await readCalls(env, v, 'c.id = ?2', [params.id], ''))[0] ?? null);
}

const ROLE_KINDS = ['lead', 'supporting', 'featured', 'background', 'voice', 'stunt', 'dance', 'host'];
const UNION = ['non_union', 'sag_aftra', 'union', 'either'];
const PRODUCTION = ['short', 'feature', 'series', 'commercial', 'music_video', 'web', 'documentary', 'student', 'theater', 'other'];
const AUDITION = ['self_tape', 'in_person', 'online', 'either'];

/** private.clean_casting_roles */
const cleanRoles = (roles) => roles.map((r) => {
  const o = typeOf(r) === 'object' ? r : {};
  return {
    id: txt(o.id), name: txt(o.name) === null ? null : btrim(txt(o.name)), kind: nullif(txt(o.kind)),
    ageRange: btrim(txt(o.ageRange) ?? ''), gender: btrim(txt(o.gender) ?? ''), description: btrim(txt(o.description) ?? ''),
  };
});

/** private.casting_roles_problems */
function rolesProblems(roles) {
  if (!Array.isArray(roles) || roles.length === 0) return ['Add at least one role.'];
  const problems = [];
  if (roles.length > 12) problems.push('List up to 12 roles in one call.');
  const ids = [];
  roles.forEach((r, i) => {
    const label = `Role ${i + 1}`;
    if (typeOf(r) !== 'object') { problems.push(`${label} isn't readable. Remove it and add it again.`); return; }
    const id = txt(r.id) ?? '';
    if (!/^[a-z0-9-]{1,40}$/.test(id) || ids.includes(id)) problems.push(`${label} needs a fresh start: remove it and add it again.`);
    ids.push(id);
    const n = chars(btrim(txt(r.name) ?? ''));
    if (n < 2 || n > 80) problems.push(`${label}: give it a name of 2 to 80 characters.`);
    if (nullif(txt(r.kind)) !== null && !ROLE_KINDS.includes(txt(r.kind))) problems.push(`${label}: choose the kind of role.`);
    if (chars(txt(r.ageRange) ?? '') > 20) problems.push(`${label}: keep the age range short.`);
    if (chars(txt(r.gender) ?? '') > 40) problems.push(`${label}: keep the gender line short.`);
    if (chars(txt(r.description) ?? '') > 500) problems.push(`${label}: keep the role notes to 500 characters.`);
  });
  return problems;
}

/** private.posting_problems */
function postingProblems(kind, d) {
  const problems = [];
  const t = chars(btrim(txt(d.title) ?? ''));
  const descr = chars(btrim(txt(d.description) ?? ''));
  if (t < 3 || t > 100) problems.push('Give it a title of 3 to 100 characters.');
  if (descr < 10) problems.push('Describe it in 10 characters or more.');
  if (descr > (kind === 'job' ? 4000 : 3000)) problems.push('The description is too long.');
  if (chars(txt(d.location) ?? '') > 100) problems.push('Keep the location to 100 characters.');
  if (has(d, 'applyBy') && txt(d.applyBy) !== null && (!/^\d{4}-\d{2}-\d{2}$/.test(txt(d.applyBy)) || Number.isNaN(Date.parse(txt(d.applyBy) + 'T00:00:00Z')))) {
    problems.push('Pick a closing date.');
  }
  if (kind === 'casting') {
    const n = chars(btrim(txt(d.roleName) ?? ''));
    if (n < 2 || n > 80) problems.push('Name the role (2 to 80 characters).');
    if (bool(d.paid) && chars(btrim(txt(d.pay) ?? '')) < 2) problems.push('Say what a paid role pays.');
  } else {
    if (!['gig', 'crew_call'].includes(txt(d.kind) ?? '')) problems.push('Choose paid gig or crew call.');
    const r = btrim(txt(d.rate) ?? '');
    if (chars(r) < 2 || chars(r) > 120) problems.push('Every job on the board says what it pays.');
    if (/^(unpaid|none|free|0|\$0|deferred|credit|copy)$/i.test(r)) problems.push('The Job board is for paid work. Post unpaid roles as a project instead.');
  }
  return problems;
}

/** private.casting_extra_problems */
function castingExtraProblems(d) {
  const problems = [];
  if (has(d, 'roles')) problems.push(...rolesProblems(d.roles));
  if (nullif(txt(d.unionStatus)) !== null && !UNION.includes(txt(d.unionStatus))) problems.push('Choose the union status.');
  if (nullif(txt(d.productionType)) !== null && !PRODUCTION.includes(txt(d.productionType))) problems.push('Choose the kind of production.');
  if (nullif(txt(d.audition)) !== null && !AUDITION.includes(txt(d.audition))) problems.push('Choose how auditions work.');
  if (chars(txt(d.auditionNotes) ?? '') > 1000) problems.push('Keep the audition notes to 1000 characters.');
  return problems;
}

/** private.job_extra_problems */
function jobExtraProblems(d) {
  const problems = [];
  if (has(d, 'positions') && !(typeof d.positions === 'number' && /^\d{1,3}$/.test(String(d.positions)) && d.positions >= 1 && d.positions <= 50)) {
    problems.push('Hire for 1 to 50 people in one post.');
  }
  if (nullif(txt(d.experience)) !== null && !['entry', 'mid', 'senior', 'any'].includes(txt(d.experience))) problems.push('Choose the experience level.');
  if (nullif(txt(d.payType)) !== null && !['day', 'hourly', 'weekly', 'flat', 'salary'].includes(txt(d.payType))) problems.push('Choose how it pays.');
  if (nullif(txt(d.unionStatus)) !== null && !UNION.includes(txt(d.unionStatus))) problems.push('Choose the union status.');
  return problems;
}

// The staff edit log (private.log_staff_edit) ----------------------------------------------------------------------

/** A D1 row as to_jsonb(row) would read it: yes/no columns as true/false, JSON columns parsed. */
const asJsonb = (row, bools, jsons) => Object.fromEntries(Object.entries(row).map(([k, val]) => [k, bools.includes(k) ? val === 1 : jsons.includes(k) ? parse(val) : val]));
/** jsonb equality: object keys in any order. */
const canon = (x) => (Array.isArray(x) ? `[${x.map(canon).join(',')}]` : x && typeof x === 'object'
  ? `{${Object.keys(x).sort().map((k) => `${JSON.stringify(k)}:${canon(x[k])}`).join(',')}}` : JSON.stringify(x ?? null));
/** jsonb's own key order: shorter keys first, then by bytes. */
const jsonbOrder = (a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);

/** The audit line for a moderator's or the Super Admin's edit to someone else's listing, or null when nothing changed. */
export function staffEditStatement(env, v, kind, target, summary, beforeRow, afterRow) {
  const keys = Object.keys(afterRow).filter((k) => k !== 'updated_at' && canon(beforeRow[k]) !== canon(afterRow[k])).sort(jsonbOrder);
  if (!keys.length) return null;
  const before = Object.fromEntries(keys.map((k) => [k, beforeRow[k] ?? null]));
  const after = Object.fromEntries(keys.map((k) => [k, afterRow[k] ?? null]));
  return auditStatement(env, v.id, 'content', summary, { kind, target, before, after, detail: `Changed the ${keys.map((k) => k.replace(/_/g, ' ')).join(', ')}` });
}

/** public.save_casting_call (with the Casting calls switch on new calls): the call's id. */
async function saveCall({ env, actor, request }) {
  const v = await viewerOf(env, actor);
  const body = await readJson(request, 64 * 1024);
  const call = body.call ?? null;
  let d = typeOf(body.d) === 'object' ? { ...body.d } : {};
  if (!v.signedIn) refuse('Sign in first.');
  const project = tryUuid(d.projectId);
  const hasRoles = Array.isArray(d.roles);
  let newRoles = null;
  if (hasRoles) {
    newRoles = cleanRoles(d.roles);
    d = { ...d, roleName: newRoles[0]?.name ?? '' };
  }
  raiseProblems([...postingProblems('casting', d), ...castingExtraProblems(d)]);
  const paid = bool(d.paid);
  const fields = {
    title: btrim(txt(d.title)), role_name: btrim(txt(d.roleName)), description: btrim(txt(d.description)), paid: paid ? 1 : 0,
    pay: paid ? left(btrim(txt(d.pay) ?? ''), 120) : '', shoot_dates: left(btrim(txt(d.shootDates) ?? ''), 120),
    location: left(btrim(txt(d.location) ?? ''), 100), remote: bool(d.remote) ? 1 : 0, apply_by: asDate(d.applyBy),
  };
  const now = nowIso();
  if (call === null) {
    if (!(await meetsTier(env, v, 'filmmaker'))) refuse('Posting casting calls starts at Collective+ Creator.');
    if (project !== null && !(v.superAdmin || (await env.DB.prepare('select 1 from projects where id = ?1 and owner_id = ?2 and trashed_at is null').bind(project, v.id).first()))) {
      refuse('You can only add casting calls to your own projects.');
    }
    await guardModule(env, v, 'casting');
    const roles = newRoles ?? [{ id: 'r1', name: fields.role_name, kind: null, ageRange: '', gender: '', description: '' }];
    const id = crypto.randomUUID();
    await env.DB.prepare(`insert into casting_calls (id, project_id, title, role_name, description, paid, pay, shoot_dates, location, remote, apply_by,
        roles, union_status, production_type, audition, audition_notes, created_by, created_at, updated_at)
      values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?18)`)
      .bind(id, project, fields.title, fields.role_name, fields.description, fields.paid, fields.pay, fields.shoot_dates, fields.location, fields.remote, fields.apply_by,
        JSON.stringify(roles), nullif(txt(d.unionStatus)), nullif(txt(d.productionType)), nullif(txt(d.audition)), btrim(txt(d.auditionNotes) ?? ''), v.id, now).run();
    return json(id);
  }
  const c = isId(call) ? await env.DB.prepare('select * from casting_calls where id = ?1').bind(call).first() : null;
  if (!c || (c.created_by !== v.id && !v.staff)) refuse("That casting call isn't yours to edit.");
  if (hasRoles) {
    const kept = new Set(newRoles.map((r) => r.id));
    const { results } = await env.DB.prepare("select role_key from applications where casting_call_id = ?1 and status <> 'withdrawn' and role_key is not null").bind(c.id).all();
    if (results.some((a) => !kept.has(a.role_key))) refuse('Someone applied for a role you took off. Close that role in its notes instead.');
  }
  const oldRoles = parse(c.roles) ?? [];
  const roles = hasRoles ? newRoles
    : [{ ...(typeOf(oldRoles[0]) === 'object' ? oldRoles[0] : {}), id: txt(oldRoles[0]?.id) ?? 'r1', name: fields.role_name }, ...oldRoles.slice(1)];
  const next = {
    ...c, ...fields,
    status: ['open', 'closed'].includes(txt(d.status)) ? txt(d.status) : c.status,
    roles: JSON.stringify(roles),
    union_status: has(d, 'unionStatus') ? nullif(txt(d.unionStatus)) : c.union_status,
    production_type: has(d, 'productionType') ? nullif(txt(d.productionType)) : c.production_type,
    audition: has(d, 'audition') ? nullif(txt(d.audition)) : c.audition,
    audition_notes: has(d, 'auditionNotes') ? btrim(txt(d.auditionNotes) ?? '') : c.audition_notes,
    updated_at: now,
  };
  const dates = closedDates(c, next.status, next.apply_by, now);
  const out = [env.DB.prepare(`update casting_calls set title = ?2, role_name = ?3, description = ?4, paid = ?5, pay = ?6, shoot_dates = ?7, location = ?8, remote = ?9,
      apply_by = ?10, status = ?11, roles = ?12, union_status = ?13, production_type = ?14, audition = ?15, audition_notes = ?16, updated_at = ?17,
      closed_at = ?18, archived_at = ?19 where id = ?1`)
    .bind(c.id, next.title, next.role_name, next.description, next.paid, next.pay, next.shoot_dates, next.location, next.remote, next.apply_by, next.status,
      next.roles, next.union_status, next.production_type, next.audition, next.audition_notes, now, dates.closed_at, dates.archived_at)];
  // A moderator's or the Super Admin's edit to someone else's casting call is logged (Joey, 2026-11-14).
  if (c.created_by !== v.id) {
    const BOOLS = ['paid', 'remote', 'is_demo'];
    const line = staffEditStatement(env, v, 'casting_call', c.id, `Edited the casting call ${c.title}`, asJsonb(c, BOOLS, ['roles']), asJsonb(next, BOOLS, ['roles']));
    if (line) out.push(line);
  }
  await env.DB.batch(out);
  return json(c.id);
}

// The Job board ---------------------------------------------------------------------------------------------------

/** listJobs: the jobs rules, open ones unless asked for all, newest 100. */
async function listJobs({ env, actor, url }) {
  const v = await viewerOf(env, actor);
  return json(await readJobs(env, v, url.searchParams.get('closed') === '1' ? '' : "j.status = 'open'"));
}

/** getJob */
async function getJob({ env, actor, params }) {
  const v = await viewerOf(env, actor);
  return json((await readJobs(env, v, 'j.id = ?1', [params.id], ''))[0] ?? null);
}

/** public.save_job (with the Job board switch on new jobs): the job's id. */
async function saveJob({ env, actor, request }) {
  const v = await viewerOf(env, actor);
  const body = await readJson(request, 64 * 1024);
  const job = body.job ?? null;
  const d = typeOf(body.d) === 'object' ? body.d : {};
  if (!v.signedIn) refuse('Sign in first.');
  raiseProblems([...postingProblems('job', d), ...jobExtraProblems(d)]);
  const fields = {
    title: btrim(txt(d.title)), kind: txt(d.kind), department: left(btrim(txt(d.department) ?? ''), 60), rate: btrim(txt(d.rate)),
    dates: left(btrim(txt(d.dates) ?? ''), 120), location: left(btrim(txt(d.location) ?? ''), 100), remote: bool(d.remote) ? 1 : 0,
    description: btrim(txt(d.description)), apply_by: asDate(d.applyBy),
  };
  const now = nowIso();
  if (job === null) {
    if (!(await meetsTier(env, v, 'filmmaker'))) refuse('Posting on the Job board starts at Collective+ Creator.');
    await guardModule(env, v, 'jobs');
    const images = await imagesToSave(env, v, d, null);
    const id = crypto.randomUUID();
    await env.DB.batch([env.DB.prepare(`insert into jobs (id, title, kind, department, rate, dates, location, remote, description, apply_by, positions, experience, pay_type, union_status,
        created_by, created_at, updated_at) values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?16)`)
      .bind(id, fields.title, fields.kind, fields.department, fields.rate, fields.dates, fields.location, fields.remote, fields.description, fields.apply_by,
        has(d, 'positions') ? d.positions : 1, nullif(txt(d.experience)), nullif(txt(d.payType)), nullif(txt(d.unionStatus)), v.id, now),
      ...(images ? imageStatements(env, id, images) : [])]);
    return json(id);
  }
  const j = isId(job) ? await env.DB.prepare('select * from jobs where id = ?1').bind(job).first() : null;
  if (!j || (j.created_by !== v.id && !v.staff)) refuse("That job isn't yours to edit.");
  const images = await imagesToSave(env, v, d, j.id);
  const next = {
    ...j, ...fields,
    status: ['open', 'filled', 'closed'].includes(txt(d.status)) ? txt(d.status) : j.status,
    positions: has(d, 'positions') ? d.positions : j.positions,
    experience: has(d, 'experience') ? nullif(txt(d.experience)) : j.experience,
    pay_type: has(d, 'payType') ? nullif(txt(d.payType)) : j.pay_type,
    union_status: has(d, 'unionStatus') ? nullif(txt(d.unionStatus)) : j.union_status,
    updated_at: now,
  };
  const dates = closedDates(j, next.status, next.apply_by, now);
  const out = [env.DB.prepare(`update jobs set title = ?2, kind = ?3, department = ?4, rate = ?5, dates = ?6, location = ?7, remote = ?8, description = ?9, apply_by = ?10,
      status = ?11, positions = ?12, experience = ?13, pay_type = ?14, union_status = ?15, updated_at = ?16, closed_at = ?17, archived_at = ?18 where id = ?1`)
    .bind(j.id, next.title, next.kind, next.department, next.rate, next.dates, next.location, next.remote, next.description, next.apply_by, next.status,
      next.positions, next.experience, next.pay_type, next.union_status, now, dates.closed_at, dates.archived_at)];
  if (images) out.push(...imageStatements(env, j.id, images));
  if (j.created_by !== v.id) {
    const line = staffEditStatement(env, v, 'job', j.id, `Edited the job ${j.title}`, asJsonb(j, ['remote'], []), asJsonb(next, ['remote'], []));
    if (line) out.push(line);
  }
  await env.DB.batch(out);
  return json(j.id);
}

// Applications ----------------------------------------------------------------------------------------------------

/** private.is_reel_link: a YouTube or Vimeo link. */
const REEL = [
  /^https:\/\/((www|m)\.)?youtube\.com\/(watch\?([^#]*&)?v=|shorts\/|live\/|embed\/)[A-Za-z0-9_-]{11}([?&#/][\s\S]*)?$/,
  /^https:\/\/youtu\.be\/[A-Za-z0-9_-]{11}([?#][\s\S]*)?$/,
  /^https:\/\/(www\.)?vimeo\.com\/((channels\/[^/]+|groups\/[^/]+\/videos)\/)?[0-9]{5,12}(\/[0-9a-f]{6,20})?\/?([?#][\s\S]*)?$/,
  /^https:\/\/player\.vimeo\.com\/video\/[0-9]{5,12}\/?([?#][\s\S]*)?$/,
];
const isReelLink = (url) => REEL.some((r) => r.test(url));

/** public.apply (with the Casting calls or Job board switch on the insert): the application's id. */
async function apply({ env, actor, request }) {
  const v = await viewerOf(env, actor);
  const body = await readJson(request);
  const call = body.call ?? null;
  const job = body.job ?? null;
  const words = btrim(txt(body.message) ?? '');
  const url = btrim(txt(body.link) ?? '') || null;
  let picked = btrim(txt(body.role) ?? '') || null;
  if (!v.signedIn) refuse('Sign in to apply.');
  if ((call === null) === (job === null)) refuse('Apply to one casting call or job at a time.');
  let listing = null;
  if (call !== null) {
    if (!(await meetsTier(env, v, 'talent'))) refuse('Applying to casting calls starts at Collective+ Talent.');
    listing = isId(call) ? await env.DB.prepare('select created_by as poster, status, apply_by as closes, roles, audition from casting_calls where id = ?1').bind(call).first() : null;
    // ifc auditions: while Self-tapes is on, a self-tape call also takes a private Google Drive or Dropbox link (auditions.js).
    if (url !== null && !isReelLink(url) && !(listing && (await tapeLinkOk(env, listing, url)))) refuse('Add a YouTube or Vimeo link to your reel, or leave it empty.');
  } else {
    if ((await moduleAccessFor(env, v, 'jobs')) === 'locked') refuse("The Job board isn't part of your membership.");
    listing = isId(job) ? await env.DB.prepare("select created_by as poster, case when status = 'open' then 'open' else 'closed' end as status, apply_by as closes from jobs where id = ?1").bind(job).first() : null;
    if (url !== null && (!/^https:\/\/[^\s/@]+\.[^\s/@]+(\/\S*)?$/.test(url) || chars(url) > 300)) refuse('Add a link that starts with https://, or leave it empty.');
    picked = null;
  }
  if (!listing) refuse("That listing isn't here.");
  if (listing.poster === v.id) refuse("That's your own listing.");
  if (listing.status !== 'open' || (listing.closes !== null && listing.closes < today())) refuse('Applications are closed.');
  // A call with more than one role asks which one; a single-role call takes its role.
  if (call !== null) {
    const roles = Array.isArray(parse(listing.roles)) ? parse(listing.roles) : [];
    if (picked !== null) {
      if (!roles.some((r) => txt(r?.id) === picked)) refuse('Pick one of the roles in this call.');
    } else if (roles.length > 1) refuse("Pick the role you're applying for.");
    else picked = txt(roles[0]?.id) ?? null;
  }
  // ifc auditions (migrations/0080_casting_auditions.sql): open-call dates, self-tape confirmations and call rules, while their switches are on.
  const tapeRows = call !== null ? await auditionApplyCheck(env, call, listing, body) : () => [];
  if (chars(words) < 10) refuse("Write a few words about why you're right for it (10 characters or more).");
  if (chars(words) > 1500) refuse('Keep your note to 1,500 characters.');
  if (await env.DB.prepare('select 1 from applications where applicant_id = ?1 and casting_call_id is ?2 and job_id is ?3').bind(v.id, call, job).first()) refuse('You already applied.');
  const sent = await env.DB.prepare('select count(*) as n from applications where applicant_id = ?1 and created_at > ?2').bind(v.id, ago(DAY)).first();
  if (sent.n >= 30) refuse("You've sent 30 applications today. Try again tomorrow.");
  await guardModule(env, v, call !== null ? 'casting' : 'jobs');
  const id = crypto.randomUUID();
  const now = nowIso();
  await env.DB.batch([
    env.DB.prepare('insert into applications (id, casting_call_id, job_id, applicant_id, message, link, role_key, created_at, updated_at) values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8)')
      .bind(id, call, job, v.id, words, url, picked, now),
    ...tapeRows(id),
    ...notifyStatements(env, listing.poster, 'application', v.id, { link: call !== null ? `/casting/${call}` : `/jobs/${job}` }),
  ]);
  return json(id);
}

/** listApplications: "applicants and posters see applications" (yourself, or the listing's poster, or the Super Admin)
 *  and the switch, oldest first, each with the applicant's card (people the reader can't see are left out). */
async function listApplications({ env, actor, url }) {
  const v = await viewerOf(env, actor);
  if (!v.signedIn) return json([]);
  const call = url.searchParams.get('call');
  const job = url.searchParams.get('job');
  const sw = await applicationSwitches(env, v);
  const { results } = await env.DB.prepare(`select a.* from applications a where ${call ? 'a.casting_call_id = ?2' : 'a.job_id = ?2'} and ${applicationSwitchSql(sw)}
      and (a.applicant_id = ?1 or ${v.superAdmin ? 1 : 0} = 1
        or exists (select 1 from casting_calls c where c.id = a.casting_call_id and c.created_by = ?1)
        or exists (select 1 from jobs j where j.id = a.job_id and j.created_by = ?1))
    order by a.created_at`).bind(v.id, call ?? job ?? '').all();
  const people = await cards(env, v, results.map((a) => a.applicant_id));
  return json(results.filter((a) => people.has(a.applicant_id)).map((a) => ({
    id: a.id, casting_call_id: a.casting_call_id, job_id: a.job_id, message: a.message, link: a.link, status: a.status, created_at: a.created_at,
    role_key: a.role_key, applicant: people.get(a.applicant_id),
  })));
}

/** listMyApplications: your own applications, newest 200, each with its call or job when you can still read it. */
async function myApplications({ env, actor }) {
  const v = await viewerOf(env, actor);
  if (!v.signedIn) return json([]);
  const sw = await applicationSwitches(env, v);
  const { results } = await env.DB.prepare(`select a.id, a.status, a.created_at, a.role_key, a.casting_call_id, a.job_id from applications a
    where a.applicant_id = ?1 and ${applicationSwitchSql(sw)} order by a.created_at desc limit 200`).bind(v.id).all();
  const ctx = await castingCtx(env, v);
  const calls = ctx ? await byIds(env, `select c.id, c.title, c.role_name, c.roles from casting_calls c where c.id in ({ids}) and ${castingSql(v, ctx)}`,
    results.map((a) => a.casting_call_id), [v.id]) : [];
  const jobs = (await jobsOk(env, v)) ? await byIds(env, `select j.id, j.title from jobs j where j.id in ({ids}) and ${jobSql()}`, results.map((a) => a.job_id)) : [];
  const callById = new Map(calls.map((c) => [c.id, { id: c.id, title: c.title, role_name: c.role_name, roles: parse(c.roles) }]));
  const jobById = new Map(jobs.map((j) => [j.id, { id: j.id, title: j.title }]));
  return json(results.map((a) => ({
    id: a.id, status: a.status, created_at: a.created_at, role_key: a.role_key,
    call: a.casting_call_id ? callById.get(a.casting_call_id) ?? null : null, job: a.job_id ? jobById.get(a.job_id) ?? null : null,
  })));
}

/** public.set_application_status */
async function setApplicationStatus({ env, actor, params, request }) {
  const v = await viewerOf(env, actor);
  const { status = null } = await readJson(request);
  const a = isId(params.id) ? await env.DB.prepare('select * from applications where id = ?1').bind(params.id).first() : null;
  if (!a) refuse("That application isn't here.");
  if (status === 'withdrawn') {
    if (!v.signedIn || a.applicant_id !== v.id) refuse('Only the applicant can withdraw.');
  } else {
    // private.posted_by_me
    const mine = v.superAdmin || (v.signedIn && Boolean(
      (a.casting_call_id && (await env.DB.prepare('select 1 from casting_calls where id = ?1 and created_by = ?2').bind(a.casting_call_id, v.id).first()))
      || (a.job_id && (await env.DB.prepare('select 1 from jobs where id = ?1 and created_by = ?2').bind(a.job_id, v.id).first()))));
    if (!mine) refuse('Only the person who posted it can answer applications.');
    if (!['submitted', 'shortlisted', 'declined', 'hired'].includes(status)) refuse('Choose a status.');
    if (status === 'hired' && a.job_id === null) refuse('Casting calls use shortlisted and declined.');
  }
  if (a.status === 'withdrawn') refuse('That application was withdrawn.');
  const out = [env.DB.prepare('update applications set status = ?2, updated_at = ?3 where id = ?1').bind(a.id, status, nowIso())];
  if (['shortlisted', 'declined', 'hired'].includes(status) && status !== a.status) {
    out.push(...notifyStatements(env, a.applicant_id, 'application_update', v.id,
      { link: a.casting_call_id !== null ? `/casting/${a.casting_call_id}` : `/jobs/${a.job_id}`, detail: status }));
  }
  await env.DB.batch(out);
  return json(true);
}

// The Spotlight, saved listings and your postings --------------------------------------------------------------------

/** public.set_listing_featured */
async function setFeatured({ env, actor, request }) {
  const v = await viewerOf(env, actor);
  const { call = null, job = null, featured } = await readJson(request);
  if (!v.staff) refuse('Only the team can choose the Spotlight.');
  if ((call === null) === (job === null)) refuse('Choose one casting call or job.');
  const [table, kind, id, words] = call !== null ? ['casting_calls', 'casting_call', call, 'casting call'] : ['jobs', 'job', job, 'job'];
  const row = isId(id) ? await env.DB.prepare(`select title from ${table} where id = ?1`).bind(id).first() : null;
  if (!row) refuse(`That ${words} isn't here.`);
  await env.DB.batch([
    env.DB.prepare(`update ${table} set featured_at = case when ?2 = 1 then coalesce(featured_at, ?3) end, featured_by = case when ?2 = 1 then ?4 end where id = ?1`)
      .bind(id, featured ? 1 : 0, nowIso(), v.id),
    auditStatement(env, v.id, 'content', featured ? `Put the ${words} ${row.title} in the Spotlight` : `Took the ${words} ${row.title} out of the Spotlight`, { kind, target: id }),
  ]);
  return json(true);
}

/** Deleting a casting call or job (with the listing archive switch on): only its owner or the Super Admin, never by the
 *  daily job. The foreign keys take its applications and every member's saved copy with it. The Super Admin deleting
 *  someone else's listing is logged. */
const deleteListing = (table, kind, words) => async ({ env, actor, params }) => {
  const v = await viewerOf(env, actor);
  if (!v.signedIn) refuse('Sign in first.');
  if (!(await archiveOn(env))) refuse('Deleting listings is switched off right now.');
  const row = isId(params.id) ? await env.DB.prepare(`select id, title, created_by from ${table} where id = ?1`).bind(params.id).first() : null;
  if (!row || (row.created_by !== v.id && !v.superAdmin)) refuse(`That ${words} isn't yours to delete.`);
  const out = [env.DB.prepare(`delete from ${table} where id = ?1`).bind(row.id)];
  if (row.created_by !== v.id) out.push(auditStatement(env, v.id, 'content', `Deleted the ${words} ${row.title}`, { kind, target: row.id, action: 'delete' }));
  await env.DB.batch(out);
  return json(true);
};

/** "members read only their own saved listings" */
async function savedListings({ env, actor }) {
  const v = await viewerOf(env, actor);
  if (!v.signedIn) return json([]);
  const { results } = await env.DB.prepare('select casting_call_id, job_id from saved_listings where owner_id = ?1 order by created_at').bind(v.id).all();
  return json(results);
}

/** public.toggle_saved_listing: true when now saved. */
async function toggleSaved({ env, actor, request }) {
  const v = await viewerOf(env, actor);
  const { call = null, job = null } = await readJson(request);
  if (!v.signedIn) refuse('Sign in to save listings.');
  if ((call === null) === (job === null)) refuse('Save one casting call or job at a time.');
  // Only something this member may see can be saved.
  const [table, module, id] = call !== null ? ['casting_calls', 'projects', call] : ['jobs', 'jobs', job];
  const row = isId(id) ? await env.DB.prepare(`select x.created_by, tx.trashed_at from ${table} x left join profiles tx on tx.id = x.created_by where x.id = ?1`).bind(id).first() : null;
  if (!row || row.trashed_at || (await moduleAccessFor(env, v, module)) === 'locked') refuse("That listing isn't here.");
  const gone = await env.DB.prepare('delete from saved_listings where owner_id = ?1 and casting_call_id is ?2 and job_id is ?3').bind(v.id, call, job).run();
  if (gone.meta.changes > 0) return json(false);
  await env.DB.prepare('insert into saved_listings (owner_id, casting_call_id, job_id, created_at) values (?1, ?2, ?3, ?4)').bind(v.id, call, job, nowIso()).run();
  return json(true);
}

/** listMyPostings: your own calls and jobs (through their read rules) and how many people applied to each, withdrawn left out. */
async function myPostings({ env, actor }) {
  const v = await viewerOf(env, actor);
  if (!v.signedIn) return json({ calls: [], jobs: [], applicants: {} });
  const calls = await readCalls(env, v, 'c.created_by = ?1');
  const jobs = await readJobs(env, v, 'j.created_by = ?1', [v.id]);
  const sw = await applicationSwitches(env, v);
  const applicants = {};
  const count = async (col, ids) => {
    for (const r of await byIds(env, `select ${col} as k, count(*) as n from applications a where ${col} in ({ids}) and a.status <> 'withdrawn' and ${applicationSwitchSql(sw)} group by ${col}`, ids)) {
      applicants[r.k] = (applicants[r.k] ?? 0) + Number(r.n);
    }
  };
  await count('a.casting_call_id', calls.map((c) => c.id));
  await count('a.job_id', jobs.map((j) => j.id));
  return json({ calls, jobs, applicants });
}

// Routes ---------------------------------------------------------------------------------------------------------------

export const listingRoutes = [
  { method: 'GET', path: '/casting-calls', module: 'casting', allow: anyone, handler: wrap(listCalls) },
  { method: 'POST', path: '/casting-calls/save', module: 'casting', allow: anyone, handler: wrap(saveCall) },
  { method: 'GET', path: '/casting-calls/:id', module: 'casting', allow: anyone, handler: wrap(getCall) },
  { method: 'POST', path: '/casting-calls/:id/delete', module: 'casting', allow: anyone, handler: wrap(deleteListing('casting_calls', 'casting_call', 'casting call')) },
  { method: 'GET', path: '/jobs', module: 'jobs', allow: anyone, handler: wrap(listJobs) },
  { method: 'POST', path: '/jobs/save', module: 'jobs', allow: anyone, handler: wrap(saveJob) },
  { method: 'GET', path: '/jobs/:id', module: 'jobs', allow: anyone, handler: wrap(getJob) },
  { method: 'POST', path: '/jobs/:id/delete', module: 'jobs', allow: anyone, handler: wrap(deleteListing('jobs', 'job', 'job')) },
  { method: 'POST', path: '/applications', module: 'casting', allow: anyone, handler: wrap(apply) },
  { method: 'GET', path: '/applications', module: 'casting', allow: anyone, handler: wrap(listApplications) },
  { method: 'GET', path: '/applications/mine', module: 'casting', allow: anyone, handler: wrap(myApplications) },
  { method: 'POST', path: '/applications/:id/status', module: 'casting', allow: anyone, handler: wrap(setApplicationStatus) },
  { method: 'POST', path: '/listings/featured', module: 'casting', allow: anyone, handler: wrap(setFeatured) },
  { method: 'GET', path: '/saved-listings', module: 'casting', allow: anyone, handler: wrap(savedListings) },
  { method: 'POST', path: '/saved-listings/toggle', module: 'casting', allow: anyone, handler: wrap(toggleSaved) },
  { method: 'GET', path: '/my-postings', module: 'casting', allow: anyone, handler: wrap(myPostings) },
];
