// Pilot HQ › To test comments' data-service routes, in the real Worker (Miniflare) with every migration applied.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';
import { cleanBody } from '../../worker/routes.js';

let w;
const person = async (role = 'member') => {
  const id = crypto.randomUUID();
  await w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, tier) values (?1, ?2, ?3, ?4, ?5, ?6)')
    .bind(id, `${role}.${id.slice(0, 6)}@example.test`, 'Test ' + role, 'h' + id.slice(0, 8), role, 'community').run();
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();
  return { id, token };
};
const get = (who, path) => w.call(path, { token: who?.token });
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const switchTo = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?2, ?1)').bind(on ? 1 : 0, id).run();
const thread = (who, item = 'desktop-post') => get(who, `/m/beta-to-test-comments/items/${item}`);
const say = (who, body, item = 'desktop-post') => post(who, `/m/beta-to-test-comments/items/${item}`, { body });

let ann; let ben; let mod; let boss;
before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  ann = await person(); ben = await person(); mod = await person('moderator'); boss = await person('super_admin');
});
after(() => w?.mf.dispose());

test('a comment’s words: plain text, tidy line breaks, no hidden direction characters', () => {
  assert.equal(cleanBody('  Hello   there \r\n\r\n\r\n\r\nsecond  '), 'Hello there\n\nsecond');
  assert.equal(cleanBody('a\u202eb\u0007c'), 'abc');
  assert.equal(cleanBody(42), '');
});

test('off until it, To test, Pilot HQ and Pilot Builder points are all on', async () => {
  assert.equal((await thread(ann)).status, 404, 'no switch row: off');
  await switchTo('beta_to_test_comments', true);
  assert.equal((await thread(ann)).status, 404, 'its parent Pilot HQ is off');
  await switchTo('beta_hq', true);
  assert.equal((await thread(ann)).status, 404, 'To test is off');
  await switchTo('beta_to_test', true);
  assert.equal((await thread(ann)).status, 404, 'Pilot Builder points are off');
  await switchTo('beta_builder_scorecard', true);
  assert.equal((await thread(ann)).status, 200);
  assert.equal((await thread(null)).status, 401, 'guests are asked to sign in');
});

test('members read the item and its thread, oldest first; the team is marked', async () => {
  const empty = (await thread(ann)).body;
  assert.equal(empty.item.title, 'Post on Home');
  assert.deepEqual(empty.comments, []);
  assert.equal((await say(ann, '  The photo button did nothing  ')).status, 200);
  assert.equal((await say(mod, 'Thanks, we’re looking at it.')).status, 200);
  const t = (await thread(ben)).body;
  assert.deepEqual(t.comments.map((c) => c.body), ['The photo button did nothing', 'Thanks, we’re looking at it.']);
  assert.deepEqual(t.comments.map((c) => c.author.team), [false, true]);
  assert.deepEqual(t.comments.map((c) => c.can_remove), [false, false], 'Ben can take down neither');
  assert.equal(t.can_moderate, false);
  assert.equal((await thread(ann)).body.comments[0].mine, true);
  assert.equal((await thread(ann, 'no-such-item')).status, 404);
});

test('bad comments are refused: empty, too long, on a retired item, in View as', async () => {
  assert.equal((await say(ann, '   ')).status, 400);
  assert.equal((await say(ann, 'x'.repeat(1001))).status, 400);
  assert.equal((await say(ann, 'hi', 'no-such-item')).status, 404);
  await w.db.prepare("update beta_to_test_items set retired_at = '2026-12-01T00:00:00Z' where id = 'desktop-install'").run();
  assert.equal((await say(ann, 'hi', 'desktop-install')).status, 409);
  assert.equal((await thread(ann, 'desktop-install')).body.item.retired, true, 'a retired item’s thread can still be read');
  await switchTo('view_as', true);
  const asMember = await w.call('/m/beta-to-test-comments/items/desktop-post', { method: 'POST', token: boss.token, body: { body: 'hi' }, headers: { 'X-View-As': 'community' } });
  assert.equal(asMember.status, 403, 'View as never posts');
  await switchTo('view_as', false);
});

test('a writer deletes their own; others can’t; a Moderator takes down anyone’s (audited, ids only)', async () => {
  const mine = (await say(ben, 'Mine to delete')).body.id;
  assert.equal((await post(ann, `/m/beta-to-test-comments/comments/${mine}/remove`)).status, 403);
  assert.equal((await post(ben, `/m/beta-to-test-comments/comments/${mine}/remove`)).status, 200);
  assert.equal((await post(ben, `/m/beta-to-test-comments/comments/${mine}/remove`)).status, 404, 'already gone');
  assert.ok(!(await thread(ann)).body.comments.some((c) => c.id === mine));
  const annId = (await thread(mod)).body.comments.find((c) => c.body === 'The photo button did nothing').id;
  assert.equal((await thread(mod)).body.can_moderate, true);
  assert.equal((await post(mod, `/m/beta-to-test-comments/comments/${annId}/remove`)).status, 200);
  const log = await w.db.prepare("select actor_id, target_id, detail from audit_log where action = 'beta_to_test_comment_remove'").all();
  assert.equal(log.results.length, 1, 'only the take-down of someone else’s comment is logged');
  assert.equal(log.results[0].actor_id, mod.id);
  assert.equal(log.results[0].target_id, annId);
  assert.ok(!log.results[0].detail.includes('photo'), 'never the words');
  const row = await w.db.prepare('select removed_by from beta_to_test_comments where id = ?1').bind(annId).first();
  assert.equal(row.removed_by, mod.id, 'the row stays for the record');
});

test('up to 30 comments a day per member', async () => {
  const eve = await person();
  for (let i = 0; i < 30; i++) assert.equal((await say(eve, `note ${i}`, 'desktop-rooms')).status, 200);
  assert.equal((await say(eve, 'one more', 'desktop-rooms')).status, 429);
});

test('a member removed from the community has their comments hidden', async () => {
  const gus = await person();
  await say(gus, 'Hidden later', 'desktop-events');
  await w.db.prepare("update profiles set trashed_at = '2026-12-30T00:00:00Z' where id = ?1").bind(gus.id).run();
  assert.equal((await thread(ann, 'desktop-events')).body.comments.length, 0);
});

test('blocks count both ways, and suspended or hibernated members’ comments are hidden; the team still sees them', async () => {
  const kim = await person(); const lee = await person(); const sus = await person(); const nap = await person();
  for (const [who, body] of [[kim, 'From Kim'], [lee, 'From Lee'], [sus, 'From Sus'], [nap, 'From Nap']]) assert.equal((await say(who, body, 'desktop-settings')).status, 200);
  const bodies = async (who) => (await thread(who, 'desktop-settings')).body.comments.map((c) => c.body);
  await w.db.prepare('insert into member_blocks (blocker_id, blocked_id) values (?1, ?2)').bind(kim.id, lee.id).run();
  assert.ok(!(await bodies(kim)).includes('From Lee'), 'Kim blocked Lee: Kim doesn’t see Lee');
  assert.ok(!(await bodies(lee)).includes('From Kim'), 'and Lee doesn’t see Kim');
  assert.ok((await bodies(ann)).includes('From Lee') && (await bodies(ann)).includes('From Kim'), 'others see both');
  await w.db.prepare("insert into member_status (profile_id, state, acted_at) values (?1, 'suspended', ?3), (?2, 'hibernated', ?3)").bind(sus.id, nap.id, new Date().toISOString()).run();
  const annSees = await bodies(ann);
  assert.ok(!annSees.includes('From Sus'), 'suspended: hidden');
  assert.ok(!annSees.includes('From Nap'), 'hibernated: hidden');
  const modSees = (await thread(mod, 'desktop-settings')).body.comments.map((c) => c.body);
  for (const b of ['From Kim', 'From Lee', 'From Sus', 'From Nap']) assert.ok(modSees.includes(b), `the team sees ${b}`);
});
