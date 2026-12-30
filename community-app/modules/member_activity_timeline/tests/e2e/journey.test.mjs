// Member activity timeline end to end: two members through the real Worker over HTTP, the way the app makes the calls
// (Bearer session token). The page itself is covered by tests/ui.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';

let w;
before(async () => { w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } }); });
after(() => w?.mf.dispose());

async function signIn(name, handle) {
  const id = crypto.randomUUID();
  await w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, tier) values (?1, ?2, ?3, ?4, 'member', 'community')").bind(id, `${handle}@example.test`, name, handle).run();
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();
  return { id, token };
}

test('Rosa posts, shows her timeline to members, Sam reads it, then Rosa keeps it to herself again', async () => {
  const rosa = await signIn('Rosa Vega', 'rosavega');
  const sam = await signIn('Sam Okafor', 'samokafor');
  assert.equal((await w.call('/m/member-activity-timeline/me', { token: rosa.token })).status, 404, 'switched off to start');
  await w.db.prepare("insert into community_modules (id, enabled) values ('member_activity_timeline', 1)").run();
  await w.db.prepare("insert into posts (id, author_id, visibility, body, title) values (?1, ?2, 'members', 'Anyone shooting this weekend?', 'Weekend shoot')").bind(crypto.randomUUID(), rosa.id).run();

  const own = (await w.call('/m/member-activity-timeline/me', { token: rosa.token })).body;
  assert.deepEqual([own.shown, own.items.map((i) => i.kind)], ['only_me', ['post', 'joined']]);
  assert.equal((await w.call('/m/member-activity-timeline/u/rosavega', { token: sam.token })).status, 404);

  await w.call('/m/member-activity-timeline/me', { method: 'PUT', token: rosa.token, body: { shown: 'members' } });
  const read = (await w.call('/m/member-activity-timeline/u/rosavega', { token: sam.token })).body;
  assert.deepEqual([read.person.display_name, read.items[0].title], ['Rosa Vega', 'Weekend shoot']);

  await w.call('/m/member-activity-timeline/me', { method: 'PUT', token: rosa.token, body: { shown: 'only_me' } });
  assert.equal((await w.call('/m/member-activity-timeline/u/rosavega', { token: sam.token })).status, 404);
});
