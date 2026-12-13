// The resource library: listing, adding, editing, pictures, removing and new versions. Piece 6 of moving the app to
// Cloudflare. Each route stands in for the Supabase row rule, function or trigger named next to it
// (20261113120000_community_features.sql, 20261115140000_resource_library_edit.sql, the Space rule from
// 20261113140000_ai_guide_live.sql and the switch from 20261117152000_module_switches.sql), with the same words.
import { anyone } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';
import { auditStatement } from '../audit.js';
import { chars } from '../rules/profile.js';
import { viewerOf, byIds } from '../posts.js';
import { run, refuse, isId, parse, TIERS, moduleAccessFor, moduleOpen, guardModule, meetsTier } from './community.js';

const TEAM_ADDS = 'Only the community team can add resources.';
const TEAM_EDITS = 'Only the community team can edit resources.';
const TEAM_PICTURE = 'Only the community team can change a resource’s picture.';
const LINK = 'Add a link that starts with https://.';

/** The resources read rules: signed in, the library's tier not locked, the switch on (or the team), trashed resources
 *  only for the Super Admin, and a Space's resources only for those who may see the Space. As SQL over r and s. */
async function listableSql(env, v) {
  if (!v.signedIn || !(await moduleOpen(env, v, 'resources')) || (await moduleAccessFor(env, v, 'resources')) === 'locked') return null;
  return `(r.trashed_at is null or ${v.superAdmin ? 1 : 0} = 1)
    and (r.space_id is null or s.id is null or s.trashed_at is not null or s.visibility <> 'private' or ${v.superAdmin ? 1 : 0} = 1
      or exists (select 1 from space_members sm where sm.space_id = r.space_id and sm.profile_id = ?1))`;
}

/** One resource the reader may list (and so, for the team, change), or null. */
async function listedResource(env, v, id) {
  const rule = await listableSql(env, v);
  if (!rule || !isId(id)) return null;
  return env.DB.prepare(`select r.* from resources r left join spaces s on s.id = r.space_id where r.id = ?2 and ${rule}`).bind(v.id, id).first();
}

/** private.can_read_resource: may open its files and links. */
async function canRead(env, v, r, access) {
  if (!v.signedIn || r.trashed_at) return false;
  return v.staff || (access === 'full' && (await meetsTier(env, v, r.min_tier)));
}

const versionRow = (x) => ({ version: x.version, file_name: x.file_name, link_url: x.link_url, file_path: x.file_path, size_bytes: x.size_bytes, note: x.note, created_at: x.created_at });
const resourceRow = (r, versions) => ({
  id: r.id, title: r.title, description: r.description, category_id: r.category_id, min_tier: r.min_tier, current_version: r.current_version,
  updated_at: r.updated_at, image: parse(r.image), space_id: r.space_id ?? null, ...(versions ? { resource_versions: versions } : {}),
});

/** The resources and resource_versions read rules: every resource the reader may list (trash left out, as the app
 *  asked), by title, with the versions of the ones they may open. */
async function listResources({ env, actor }) {
  const v = await viewerOf(env, actor);
  const rule = await listableSql(env, v);
  if (!rule) return json([]);
  const { results } = await env.DB.prepare(`select r.* from resources r left join spaces s on s.id = r.space_id
    where r.trashed_at is null and ${rule} order by r.title collate nocase`).bind(v.id).all();
  const access = await moduleAccessFor(env, v, 'resources');
  const open = [];
  for (const r of results) if (await canRead(env, v, r, access)) open.push(r.id);
  const versions = await byIds(env, 'select * from resource_versions where resource_id in ({ids}) order by version', open);
  return json(results.map((r) => resourceRow(r, versions.filter((x) => x.resource_id === r.id).map(versionRow))));
}

/** Room features (Nov 29): the Room a resource is filed under (space_id), or null for the whole community. */
async function roomOf(env, d) {
  const room = d.space_id == null || d.space_id === '' ? null : String(d.space_id);
  if (room !== null && !(await env.DB.prepare('select 1 from spaces where id = ?1 and trashed_at is null').bind(room).first())) refuse('Choose a Room that still exists.');
  return room;
}

async function categoryOk(env, id) {
  return typeof id === 'string' && Boolean(await env.DB.prepare('select 1 from resource_categories where id = ?1').bind(id).first());
}

/** The resource table's checks, in the app's words (resourceEditProblems). */
async function editProblems(env, d) {
  const problems = [];
  const title = String(d.title ?? '').trim();
  if (chars(title) < 3 || chars(title) > 120) problems.push('Titles need 3 to 120 characters.');
  if (chars(String(d.description ?? '').trim()) > 1000) problems.push('Descriptions can be up to 1,000 characters.');
  if (!(await categoryOk(env, d.category_id))) problems.push('Choose a category.');
  if (d.min_tier != null && !TIERS.includes(d.min_tier)) problems.push('Choose who can open it.');
  return problems;
}

/** The resource_versions table's checks. */
function versionProblems(d) {
  const link = String(d.link_url ?? '').trim();
  const problems = [];
  if (!/^https:\/\/\S+$/.test(link) || chars(link) > 500) problems.push(LINK);
  if (chars(String(d.file_name ?? '').trim()) > 160) problems.push('Keep the file name to 160 characters.');
  if (chars(String(d.note ?? '').trim()) > 300) problems.push('Keep the note to 300 characters.');
  return problems;
}

/** "the team adds resources", then its first version ("the team adds versions", bump_resource_version), and the
 *  audit_resource line, in one go. The new resource's row. */
async function addResource({ env, actor, request }) {
  return run(async () => {
    const d = await readJson(request);
    const v = await viewerOf(env, actor);
    if (!/^https:\/\/\S+$/.test(String(d.link_url ?? '').trim())) refuse(LINK);
    await guardModule(env, v, 'resources');
    if (!v.staff) refuse(TEAM_ADDS);
    const problems = [...(await editProblems(env, d)), ...versionProblems(d)];
    if (problems.length) refuse(problems.join('\n'));
    const room = await roomOf(env, d);
    const id = crypto.randomUUID();
    const now = nowIso();
    const title = String(d.title).trim();
    const row = { id, title, description: String(d.description ?? '').trim(), category_id: d.category_id, min_tier: d.min_tier ?? null, current_version: 1, updated_at: now, image: null, space_id: room ?? null };
    await env.DB.batch([
      env.DB.prepare(`insert into resources (id, title, description, category_id, min_tier, current_version, created_by, created_at, updated_at, space_id)
        values (?1, ?2, ?3, ?4, ?5, 1, ?6, ?7, ?7, ?8)`).bind(id, title, row.description, row.category_id, row.min_tier, v.id, now, row.space_id),
      env.DB.prepare(`insert into resource_versions (resource_id, version, link_url, file_name, note, created_by, created_at) values (?1, 1, ?2, ?3, ?4, ?5, ?6)`)
        .bind(id, String(d.link_url).trim(), String(d.file_name ?? '').trim() || title, String(d.note ?? '').trim(), v.id, now),
      auditStatement(env, v.id, 'content', `Added the resource ${title}`),
    ]);
    return json(row);
  });
}

/** "the team edits resources" and the audit_resource line for an edit. */
async function updateResource({ env, actor, params, request }) {
  return run(async () => {
    const d = await readJson(request);
    const v = await viewerOf(env, actor);
    const problems = await editProblems(env, d);
    if (problems.length) refuse(problems.join('\n'));
    const old = v.staff ? await listedResource(env, v, params.id) : null;
    if (!old) refuse(TEAM_EDITS);
    const next = { title: String(d.title).trim(), description: String(d.description ?? '').trim(), category_id: d.category_id, min_tier: d.min_tier ?? null };
    // Room features (Nov 29): the Room a resource belongs to; left out of the request, it stays as it is.
    const room = 'space_id' in d ? await roomOf(env, d) : old.space_id ?? null;
    const changed = next.title !== old.title || next.description !== old.description || next.category_id !== old.category_id || next.min_tier !== (old.min_tier ?? null)
      || room !== (old.space_id ?? null);
    await env.DB.batch([
      env.DB.prepare('update resources set title = ?2, description = ?3, category_id = ?4, min_tier = ?5, space_id = ?6 where id = ?1').bind(old.id, next.title, next.description, next.category_id, next.min_tier, room),
      ...(changed ? [auditStatement(env, v.id, 'content', `Edited the resource ${next.title}`, { detail: next.title !== old.title ? `Was ${old.title}` : null })] : []),
    ]);
    return json(true);
  });
}

/** jsonb equality: the same keys and values, in any order. */
const same = (a, b) => {
  const canon = (x) => (x && typeof x === 'object' ? (Array.isArray(x) ? x.map(canon) : Object.fromEntries(Object.keys(x).sort().map((k) => [k, canon(x[k])]))) : x);
  return JSON.stringify(canon(a ?? null)) === JSON.stringify(canon(b ?? null));
};

/** "the team edits resources" for resources.image (its shape check), and the audit_resource picture line. */
async function setResourceImage({ env, actor, params, request }) {
  return run(async () => {
    const d = await readJson(request);
    const v = await viewerOf(env, actor);
    const old = v.staff ? await listedResource(env, v, params.id) : null;
    if (!old) refuse(TEAM_PICTURE);
    const image = d.image ?? null;
    if (image !== null && (typeof image !== 'object' || Array.isArray(image) || !('path' in image || 'url' in image))) refuse('That picture can’t be used.');
    const was = parse(old.image);
    await env.DB.batch([
      env.DB.prepare('update resources set image = ?2 where id = ?1').bind(old.id, image === null ? null : JSON.stringify(image)),
      ...(same(was, image) ? [] : [auditStatement(env, v.id, 'content', `${image === null ? 'Removed the picture of the resource ' : 'Changed the picture of the resource '}${old.title}`)]),
    ]);
    return json(true);
  });
}

/** public.remove_resource: to the Trash, with the audit_resource line. */
async function removeResource({ env, actor, params }) {
  return run(async () => {
    const v = await viewerOf(env, actor);
    if (!v.staff) refuse('Only the community team can remove resources.');
    const old = isId(params.id) ? await env.DB.prepare('select id, title from resources where id = ?1 and trashed_at is null').bind(params.id).first() : null;
    if (!old) refuse("This resource isn't available.");
    await env.DB.batch([
      env.DB.prepare('update resources set trashed_at = ?2 where id = ?1 and trashed_at is null').bind(old.id, nowIso()),
      auditStatement(env, v.id, 'content', `Removed the resource ${old.title}`),
    ]);
    return json(true);
  });
}

/** A new version: "the team adds versions" and bump_resource_version (the next number; the resource moves to it). */
async function addVersion({ env, actor, params, request }) {
  return run(async () => {
    const d = await readJson(request);
    const v = await viewerOf(env, actor);
    const r = await listedResource(env, v, params.id);
    if (!r) refuse('This resource isn’t available.');
    await guardModule(env, v, 'resources');
    if (!v.staff) refuse('Only the community team can add versions.');
    const problems = versionProblems(d);
    if (problems.length) refuse(problems.join('\n'));
    const version = r.current_version + 1;
    const now = nowIso();
    await env.DB.batch([
      env.DB.prepare('insert into resource_versions (resource_id, version, link_url, file_name, note, created_by, created_at) values (?1, ?2, ?3, ?4, ?5, ?6, ?7)')
        .bind(r.id, version, String(d.link_url).trim(), String(d.file_name ?? '').trim(), String(d.note ?? '').trim(), v.id, now),
      env.DB.prepare('update resources set current_version = ?2, updated_at = ?3 where id = ?1').bind(r.id, version, now),
    ]);
    return json(true);
  });
}

export const resourceRoutes = [
  { method: 'GET', path: '/resources', module: 'resources', allow: anyone, handler: listResources },
  { method: 'POST', path: '/resources', module: 'resources', allow: anyone, handler: addResource },
  { method: 'POST', path: '/resources/:id/edit', module: 'resources', allow: anyone, handler: updateResource },
  { method: 'POST', path: '/resources/:id/image', module: 'resources', allow: anyone, handler: setResourceImage },
  { method: 'POST', path: '/resources/:id/remove', module: 'resources', allow: anyone, handler: removeResource },
  { method: 'POST', path: '/resources/:id/versions', module: 'resources', allow: anyone, handler: addVersion },
];
