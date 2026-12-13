// Piece 6 on the data service: the resource library. Each test names the Supabase rule, function or trigger it
// checks against (20261113120000_community_features.sql, 20261115140000_resource_library_edit.sql).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';

let w;
let n = 0;
const CLUB = '77777777-7777-4777-8777-000000000001';

async function person({ name = 'Test Person', handle, role = 'member', extra = {} } = {}) {
  const id = crypto.randomUUID();
  const token = 'tok' + String(++n).padStart(4, '0') + 'r'.repeat(40);
  handle ??= 'rs' + n;
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, ?5, ?6)').bind(id, `${handle}@example.test`, name, handle, role, ''),
    w.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  for (const [k, v] of Object.entries(extra)) await w.db.prepare(`update profiles set ${k} = ?2 where id = ?1`).bind(id, v).run();
  return { id, token, handle };
}
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const get = (who, path) => w.call(path, { token: who?.token });
const setModule = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?1, ?2)').bind(id, on ? 1 : 0).run();
const errors = (r) => r.body?.errors;
const lastAudit = async (who) => w.db.prepare('select area, summary, detail from audit_log where actor_id = ?1 order by id desc limit 1').bind(who.id).first();

let admin; let mod; let ana; let studio;
const input = { title: ' Location release ', description: 'For private property', category_id: 'releases', min_tier: null, link_url: 'https://docs.test/release.pdf', file_name: '', note: 'First draft' };

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  await w.db.batch([
    w.db.prepare("insert into resource_categories (id, label, sort_order) values ('releases', 'Releases and permissions', 2), ('budgets', 'Budgets', 4), ('live-replays', 'Live replays', 7)"),
    w.db.prepare("insert into spaces (id, slug, name, visibility, kind) values (?1, 'club', 'Club', 'private', 'group')").bind(CLUB),
  ]);
  admin = await person({ name: 'Joey Admin', handle: 'joeyadmin', role: 'super_admin' });
  mod = await person({ name: 'Mo Moderator', handle: 'momod', role: 'moderator' });
  ana = await person({ name: 'Ana Reyes', handle: 'anareyes' });
  studio = await person({ name: 'Stu Dio', handle: 'studio', extra: { tier: 'studio' } });
});
after(() => w?.mf.dispose());

test('adding: the team only, with its first version and an audit line (the team adds resources/versions, audit_resource)', async () => {
  assert.deepEqual(errors(await post(mod, '/resources', { ...input, link_url: 'ftp://x' })), ['Add a link that starts with https://.']);
  assert.deepEqual(errors(await post(ana, '/resources', input)), ['Only the community team can add resources.']);
  assert.deepEqual(errors(await post(mod, '/resources', { ...input, title: 'ab', category_id: 'nope' })), ['Titles need 3 to 120 characters.', 'Choose a category.']);
  await setModule('resources', false);
  assert.deepEqual(errors(await post(ana, '/resources', input)), ['The resource library is switched off right now.']);
  const made = await post(mod, '/resources', input);
  await setModule('resources', true);
  assert.equal(made.status, 200, 'moderators may add while the switch is off');
  assert.equal(made.body.title, 'Location release');
  assert.equal(made.body.current_version, 1);
  const v1 = await w.db.prepare('select version, link_url, file_name, note, created_by from resource_versions where resource_id = ?1').bind(made.body.id).first();
  assert.deepEqual(v1, { version: 1, link_url: 'https://docs.test/release.pdf', file_name: 'Location release', note: 'First draft', created_by: mod.id });
  assert.deepEqual(await lastAudit(mod), { area: 'content', summary: 'Added the resource Location release', detail: '{}' });
});

test('listing: titles for members, files for those who may open them (resources and resource_versions read rules)', async () => {
  const budget = (await post(admin, '/resources', { ...input, title: 'Budget template', category_id: 'budgets', min_tier: 'studio' })).body;
  const clubRes = crypto.randomUUID();
  await w.db.prepare("insert into resources (id, title, category_id, current_version, space_id) values (?1, 'Club replay', 'live-replays', 0, ?2)").bind(clubRes, CLUB).run();
  assert.deepEqual((await get(null, '/resources')).body, []);
  const anas = (await get(ana, '/resources')).body;
  assert.deepEqual(anas.map((r) => r.title), ['Budget template', 'Location release'], 'a private Space’s replays stay inside');
  assert.deepEqual(anas[0].resource_versions, [], 'below the tier: the title, not the file');
  assert.equal(anas[1].resource_versions.length, 1);
  assert.deepEqual(Object.keys(anas[1].resource_versions[0]).sort(), ['created_at', 'file_name', 'file_path', 'link_url', 'note', 'size_bytes', 'version']);
  assert.deepEqual(Object.keys(anas[1]).sort(), ['category_id', 'current_version', 'description', 'id', 'image', 'min_tier', 'resource_versions', 'space_id', 'title', 'updated_at']);
  assert.equal((await get(studio, '/resources')).body.find((r) => r.id === budget.id).resource_versions.length, 1);
  assert.equal((await get(mod, '/resources')).body.find((r) => r.id === budget.id).resource_versions.length, 1, 'the team opens everything');
  assert.equal((await get(admin, '/resources')).body.length, 3, 'the Super Admin sees every Space');

  await setModule('resources', false);
  const off = await get(ana, '/resources');
  assert.deepEqual([off.status, off.body.error], [404, 'module_off'], 'the switch hides the library from members (R-001: refused on the data service)');
  assert.equal((await get(mod, '/resources')).body.length, 2);
  await setModule('resources', true);
  await w.db.prepare(`insert into module_access (module_id, rule) values ('resources', '{"kind":"min","tier":"talent","below":"locked"}')`).run();
  assert.deepEqual((await get(ana, '/resources')).body, [], 'a locked tier sees no titles');
  await w.db.prepare("update module_access set rule = '{\"kind\":\"min\",\"tier\":\"talent\",\"below\":\"view\"}' where module_id = 'resources'").run();
  const viewing = (await get(ana, '/resources')).body;
  assert.equal(viewing.length, 2, 'a view-only tier sees titles');
  assert.ok(viewing.every((r) => r.resource_versions.length === 0), 'but opens nothing');
  await w.db.prepare("delete from module_access where module_id = 'resources'").run();
});

test('editing, pictures, versions and removing (the team edits resources, bump_resource_version, remove_resource)', async () => {
  const r = (await get(mod, '/resources')).body.find((x) => x.title === 'Location release');
  const edit = { title: 'Location release form', description: 'For private property', category_id: 'releases', min_tier: 'talent' };
  assert.deepEqual(errors(await post(ana, `/resources/${r.id}/edit`, edit)), ['Only the community team can edit resources.']);
  assert.deepEqual(errors(await post(mod, `/resources/${r.id}/edit`, { ...edit, description: 'x'.repeat(1001) })), ['Descriptions can be up to 1,000 characters.']);
  assert.equal((await post(mod, `/resources/${r.id}/edit`, edit)).body, true);
  assert.deepEqual(await lastAudit(mod), { area: 'content', summary: 'Edited the resource Location release form', detail: '"Was Location release"' });
  assert.equal((await post(mod, `/resources/${r.id}/edit`, { ...edit, min_tier: null })).body, true);
  assert.deepEqual(await lastAudit(mod), { area: 'content', summary: 'Edited the resource Location release form', detail: '{}' });

  const pic = { path: 'resource/x/avatar/800/a.webp', focusX: 40, focusY: 50, zoom: 1.2 };
  assert.deepEqual(errors(await post(ana, `/resources/${r.id}/image`, { image: pic })), ['Only the community team can change a resource’s picture.']);
  assert.equal((await post(mod, `/resources/${r.id}/image`, { image: pic })).body, true);
  assert.equal((await lastAudit(mod)).summary, 'Changed the picture of the resource Location release form');
  assert.deepEqual((await get(ana, '/resources')).body.find((x) => x.id === r.id).image, pic);
  assert.equal((await post(mod, `/resources/${r.id}/image`, { image: null })).body, true);
  assert.equal((await lastAudit(mod)).summary, 'Removed the picture of the resource Location release form');

  assert.deepEqual(errors(await post(ana, `/resources/${r.id}/versions`, { link_url: 'https://docs.test/v2.pdf', file_name: 'v2', note: '' })), ['Only the community team can add versions.']);
  assert.deepEqual(errors(await post(mod, `/resources/${r.id}/versions`, { link_url: 'nope', file_name: 'v2', note: '' })), ['Add a link that starts with https://.']);
  assert.equal((await post(mod, `/resources/${r.id}/versions`, { link_url: 'https://docs.test/v2.pdf', file_name: 'v2', note: 'Cleaner' })).body, true);
  const after = (await get(ana, '/resources')).body.find((x) => x.id === r.id);
  assert.equal(after.current_version, 2);
  assert.deepEqual(after.resource_versions.map((v) => v.version), [1, 2]);
  assert.deepEqual(errors(await post(mod, `/resources/${crypto.randomUUID()}/versions`, { link_url: 'https://x.test', file_name: '', note: '' })), ['This resource isn’t available.']);

  assert.deepEqual(errors(await post(ana, `/resources/${r.id}/remove`)), ['Only the community team can remove resources.']);
  assert.equal((await post(mod, `/resources/${r.id}/remove`)).body, true);
  assert.equal((await lastAudit(mod)).summary, 'Removed the resource Location release form');
  assert.deepEqual(errors(await post(mod, `/resources/${r.id}/remove`)), ["This resource isn't available."]);
  assert.equal((await get(ana, '/resources')).body.find((x) => x.id === r.id), undefined, 'removed resources leave the library');
  assert.deepEqual(errors(await post(mod, `/resources/${r.id}/edit`, edit)), ['Only the community team can edit resources.'], 'a moderator can’t edit what’s in the Trash');
  assert.equal((await post(admin, `/resources/${r.id}/edit`, edit)).body, true, 'the Super Admin still can');
});
