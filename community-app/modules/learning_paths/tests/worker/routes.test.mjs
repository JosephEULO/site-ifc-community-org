// learning_paths' routes in the real Worker (Miniflare), with every migration applied.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';

let w;
const session = async (role, tier = 'community') => {
  const id = crypto.randomUUID();
  await w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, tier) values (?1, ?2, ?3, ?4, ?5, ?6)')
    .bind(id, `${role}.${id.slice(0, 6)}@example.test`, 'Test ' + role, 'h' + id.slice(0, 8), role, tier).run();
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();
  return { id, token };
};
const setSwitch = (id, on) => w.db.prepare('insert into community_modules (id, enabled) values (?1, ?2) on conflict (id) do update set enabled = excluded.enabled').bind(id, on ? 1 : 0).run();
const B = '/m/learning-paths';

before(async () => { w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } }); });
after(() => w?.mf.dispose());

test('with no switch row everyone gets module_off, the team too; switched off, members still do', async () => {
  const m = await session('member', 'studio');
  const admin = await session('super_admin');
  assert.equal((await w.call(`${B}/paths`, { token: m.token })).body.error, 'module_off');
  assert.equal((await w.call(`${B}/manage`, { token: admin.token })).body.error, 'module_off');
  await setSwitch('learning_paths', false);
  assert.equal((await w.call(`${B}/paths`, { token: m.token })).status, 404);
  assert.equal((await w.call(`${B}/manage`, { token: admin.token })).status, 200);
});

test('while Lab applications (its parent) is off, members can’t use it', async () => {
  await setSwitch('learning_paths', true);
  await setSwitch('lab_applications', false);
  const m = await session('member', 'storyteller');
  assert.equal((await w.call(`${B}/paths`, { token: m.token })).status, 404);
  await setSwitch('lab_applications', true);
  assert.equal((await w.call(`${B}/paths`, { token: m.token })).status, 200);
});

test('staff write a path; members see it only once published; Community is refused; every change is audited', async () => {
  await setSwitch('learning_paths', true);
  const mod = await session('moderator', 'community');
  const emerging = await session('member', 'storyteller');
  const community = await session('member', 'community');
  const made = await w.call(`${B}/manage/paths`, { method: 'POST', token: mod.token, body: { title: 'Your first short film', summary: 'Idea to screening', level: 'beginner' } });
  assert.equal(made.status, 201);
  assert.equal(made.body.slug, 'your-first-short-film');
  assert.equal((await w.call(`${B}/manage/paths`, { method: 'POST', token: mod.token, body: { title: 'Your first short film' } })).status, 409, 'slug taken');
  const stepsBad = await w.call(`${B}/manage/paths/${made.body.id}/steps`, { method: 'PUT', token: mod.token, body: { steps: [{ kind: 'video', title: 'Watch', url: 'http://insecure' }] } });
  assert.deepEqual([stepsBad.status, stepsBad.body.error], [400, 'step_url_needed']);
  const saved = await w.call(`${B}/manage/paths/${made.body.id}/steps`, { method: 'PUT', token: mod.token, body: { steps: [
    { kind: 'lesson', title: 'Find your idea', body: 'Write three loglines.' },
    { kind: 'video', title: 'Watch a short', url: 'https://vimeo.com/1' },
  ] } });
  assert.equal(saved.body.ids.length, 2);
  assert.deepEqual((await w.call(`${B}/paths`, { token: emerging.token })).body.paths, [], 'a draft is not listed');
  assert.equal((await w.call(`${B}/paths/your-first-short-film`, { token: emerging.token })).status, 404);
  await w.call(`${B}/manage/paths/${made.body.id}`, { method: 'PUT', token: mod.token, body: { status: 'published' } });
  const list = await w.call(`${B}/paths`, { token: emerging.token });
  assert.equal(list.body.paths[0].steps, 2);
  assert.equal((await w.call(`${B}/paths`, { token: community.token })).body.error, 'level_needed');
  assert.equal((await w.call(`${B}/manage`, { token: emerging.token })).status, 403, 'members can’t manage');
  const audit = await w.db.prepare("select count(*) as n from audit_log where area = 'learning_paths'").first();
  assert.ok(audit.n >= 3);
});

test('a member ticks steps; the last one finishes the path; unticking reopens it; reordering keeps the ticks', async () => {
  await setSwitch('learning_paths', true);
  const mod = await session('super_admin');
  const m = await session('member', 'talent');
  const made = await w.call(`${B}/manage/paths`, { method: 'POST', token: mod.token, body: { title: 'Lighting basics', status: 'published' } });
  const { body: { ids } } = await w.call(`${B}/manage/paths/${made.body.id}/steps`, { method: 'PUT', token: mod.token, body: { steps: [
    { kind: 'lesson', title: 'Three-point light', body: 'Key, fill, back.' },
    { kind: 'event', title: 'Lighting workshop', refId: 'ev-1' },
  ] } });
  const first = await w.call(`${B}/steps/${ids[0]}/done`, { method: 'POST', token: m.token, body: { done: true } });
  assert.equal(first.body.completedAt, null);
  const last = await w.call(`${B}/steps/${ids[1]}/done`, { method: 'POST', token: m.token, body: { done: true } });
  assert.ok(last.body.completedAt);
  const page = await w.call(`${B}/paths/${made.body.slug}`, { token: m.token });
  assert.deepEqual(page.body.steps.map((s) => s.done), [true, true]);
  const undo = await w.call(`${B}/steps/${ids[1]}/done`, { method: 'POST', token: m.token, body: { done: false } });
  assert.equal(undo.body.completedAt, null);
  await w.call(`${B}/manage/paths/${made.body.id}/steps`, { method: 'PUT', token: mod.token, body: { steps: [
    { id: ids[1], kind: 'event', title: 'Lighting workshop', refId: 'ev-1' },
    { id: ids[0], kind: 'lesson', title: 'Three-point light', body: 'Key, fill, back.' },
  ] } });
  const again = await w.call(`${B}/paths/${made.body.slug}`, { token: m.token });
  assert.deepEqual(again.body.steps.map((s) => [s.title, s.done]), [['Lighting workshop', false], ['Three-point light', true]]);
});

test('a removed path disappears for members and keeps their progress', async () => {
  await setSwitch('learning_paths', true);
  const mod = await session('super_admin');
  const m = await session('member', 'storyteller');
  const made = await w.call(`${B}/manage/paths`, { method: 'POST', token: mod.token, body: { title: 'Sound on set', status: 'published' } });
  await w.call(`${B}/paths/${made.body.slug}/start`, { method: 'POST', token: m.token });
  assert.equal((await w.call(`${B}/manage/paths/${made.body.id}`, { method: 'DELETE', token: mod.token })).status, 200);
  assert.equal((await w.call(`${B}/paths/${made.body.slug}`, { token: m.token })).status, 404);
  const kept = await w.db.prepare('select count(*) as n from learning_path_progress where path_id = ?1').bind(made.body.id).first();
  assert.equal(kept.n, 1);
});
