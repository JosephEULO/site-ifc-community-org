// learning_paths end to end: one member's whole journey through the real Worker over HTTP, the way the app calls it.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';

let w;
before(async () => { w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } }); });
after(() => w?.mf.dispose());

const person = async (name, role, tier) => {
  const id = crypto.randomUUID();
  await w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, tier) values (?1, ?2, ?3, ?4, ?5, ?6)')
    .bind(id, `${name.toLowerCase().replace(/ /g, '.')}@example.test`, name, name.toLowerCase().replace(/ /g, ''), role, tier).run();
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();
  return token;
};

test('staff publish a path; an Emerging member starts it, finishes it, and it shows as finished', async () => {
  const staff = await person('Dana Reyes', 'super_admin', 'community');
  const rosa = await person('Rosa Vega', 'member', 'storyteller');
  assert.equal((await w.call('/m/learning-paths/paths', { token: rosa })).status, 404, 'no switch row yet');
  await w.db.prepare("insert into community_modules (id, enabled) values ('learning_paths', 1)").run();

  const made = await w.call('/m/learning-paths/manage/paths', { method: 'POST', token: staff, body: { title: 'Your first short film', level: 'beginner' } });
  const { body: { ids } } = await w.call(`/m/learning-paths/manage/paths/${made.body.id}/steps`, { method: 'PUT', token: staff, body: { steps: [
    { kind: 'lesson', title: 'Find your idea', body: 'Write three loglines.' },
    { kind: 'video', title: 'Watch a two-minute short', url: 'https://vimeo.com/76979871' },
    { kind: 'challenge', title: 'Enter a micro-short challenge', refId: 'ch-1' },
  ] } });
  await w.call(`/m/learning-paths/manage/paths/${made.body.id}`, { method: 'PUT', token: staff, body: { status: 'published' } });

  const start = await w.call(`/m/learning-paths/paths/${made.body.slug}/start`, { method: 'POST', token: rosa });
  assert.ok(start.body.startedAt);
  for (const id of ids) await w.call(`/m/learning-paths/steps/${id}/done`, { method: 'POST', token: rosa, body: { done: true } });
  const list = await w.call('/m/learning-paths/paths', { token: rosa });
  assert.equal(list.body.paths[0].done, 3);
  assert.ok(list.body.paths[0].completedAt, 'finished');

  await w.db.prepare("update community_modules set enabled = 0 where id = 'learning_paths'").run();
  assert.equal((await w.call('/m/learning-paths/paths', { token: rosa })).status, 404, 'off again; the data stays');
  assert.equal((await w.db.prepare('select count(*) as n from learning_path_step_done').first()).n, 3);
});
