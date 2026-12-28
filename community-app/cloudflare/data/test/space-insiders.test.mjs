// A Room's own moderators (its "Room Admin") and Super Admins are inside it the way a member is, without a membership row
// (Joey, Nov 29, 2026: "I am the admin for Indie film lab section. its asking me to Apply to Join the Lab"). They read its
// posts and take part; member counts and member lists stay real members; View as drops it.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { insideSpaceSql, looksAfterSpace } from '../src/posts.js';

let w;
let n = 0;
const LAB = '22222222-2222-4222-8222-000000000003';
const CLUB = '22222222-2222-4222-8222-000000000002';

async function person({ name = 'Test Person', handle, role = 'member' } = {}) {
  const id = crypto.randomUUID();
  const token = 'tok' + String(++n).padStart(4, '0') + 'i'.repeat(40);
  handle ??= 'insider' + n;
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, ?5, ?6)').bind(id, `${handle}@example.test`, name, handle, role, ''),
    w.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return { id, token, handle };
}
const join = (p, space) => w.db.prepare('insert or ignore into space_members (space_id, profile_id) values (?1, ?2)').bind(space, p.id).run();
const post = (who, body, audience, headers = {}) => w.call('/posts', { method: 'POST', token: who.token, body: { body, audience }, headers });
const feedIds = async (who, q = '', headers = {}) => (await w.call('/feed' + q, { token: who?.token, headers })).body.rows.filter((r) => r.author).map((r) => r.id);

let admin; let roomMod; let communityMod; let member; let outsider; let labPost; let clubPost;
before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  await w.db.batch([
    w.db.prepare("insert into spaces (id, slug, name, visibility, kind) values (?1, 'lab', 'Indie Film Lab', 'application', 'lab')").bind(LAB),
    w.db.prepare("insert into spaces (id, slug, name, visibility, kind) values (?1, 'club', 'Night Shoot Club', 'private', 'group')").bind(CLUB),
  ]);
  admin = await person({ name: 'Joey Admin', handle: 'joeyinsider', role: 'super_admin' });
  roomMod = await person({ name: 'Rae Roommod', handle: 'raeroommod' });
  communityMod = await person({ name: 'Mo Moderator', handle: 'mocommunity', role: 'moderator' });
  member = await person({ name: 'Ana Reyes', handle: 'anainsider' });
  outsider = await person({ name: 'Ben Ito', handle: 'beninsider' });
  await w.db.prepare('insert into space_moderators (space_id, profile_id) values (?1, ?2)').bind(CLUB, roomMod.id).run();
  await join(member, LAB);
  await join(member, CLUB);
  labPost = (await post(member, 'Lab call sheet', LAB)).body.id;
  clubPost = (await post(member, 'Club call sheet', CLUB)).body.id;
  assert.equal(typeof labPost, 'string');
  assert.equal(typeof clubPost, 'string');
});
after(() => w?.mf.dispose());

test('rules: looksAfterSpace and insideSpaceSql cover Super Admins and the Room\'s moderators, never a viewing-as actor', () => {
  const base = { signedIn: true, superAdmin: false, moderates: new Set() };
  assert.equal(looksAfterSpace({ ...base, superAdmin: true }, CLUB), true);
  assert.equal(looksAfterSpace({ ...base, moderates: new Set([CLUB]) }, CLUB), true);
  assert.equal(looksAfterSpace({ ...base, moderates: new Set([CLUB]) }, LAB), false);
  assert.equal(looksAfterSpace(base, CLUB), false);
  assert.equal(looksAfterSpace({ signedIn: false, superAdmin: true, moderates: new Set() }, CLUB), false);
  assert.match(insideSpaceSql({ ...base, superAdmin: true }, 'p.space_id'), /or 1 = 1/);
  assert.match(insideSpaceSql(base, 'p.space_id'), /space_moderators/);
  assert.doesNotMatch(insideSpaceSql({ ...base, viewAs: 'community' }, 'p.space_id'), /space_moderators/);
});

test('a Super Admin reads the Lab and a private Room on their own pages without joining; outsiders and community moderators still can\'t', async () => {
  assert.ok((await feedIds(admin, `?space=${LAB}`)).includes(labPost), 'the Lab page\'s own feed');
  assert.ok((await feedIds(admin, `?space=${CLUB}`)).includes(clubPost), 'a private Room\'s own feed');
  const home = await feedIds(admin);
  assert.ok(!home.includes(labPost) && !home.includes(clubPost), 'the home feed keeps Room posts to Rooms he is a member of (Governor 106)');
  assert.equal((await w.call(`/posts/${labPost}`, { token: admin.token })).body.post?.id, labPost);
  const out = await feedIds(outsider);
  assert.ok(!out.includes(labPost) && !out.includes(clubPost));
  const cm = await feedIds(communityMod);
  assert.ok(!cm.includes(labPost) && !cm.includes(clubPost), 'community moderators are not Room insiders');
});

test('a Room\'s own moderator reads that Room only', async () => {
  assert.ok((await feedIds(roomMod, `?space=${CLUB}`)).includes(clubPost));
  assert.ok(!(await feedIds(roomMod, `?space=${LAB}`)).includes(labPost));
});

test('Super Admins and the Room\'s moderators post inside like members; outsiders are refused', async () => {
  const a = await post(admin, 'Welcome to the Lab, everyone', LAB);
  assert.equal(typeof a.body.id, 'string', JSON.stringify(a.body));
  const m = await post(roomMod, 'Club rules for this week', CLUB);
  assert.equal(typeof m.body.id, 'string', JSON.stringify(m.body));
  assert.notEqual(typeof (await post(roomMod, 'Not my Room', LAB)).body.id, 'string');
  assert.notEqual(typeof (await post(outsider, 'Let me in', LAB)).body.id, 'string');
  assert.ok((await feedIds(member)).includes(a.body.id), 'members read what the admin posted');
  assert.ok((await feedIds(admin, `?space=${LAB}`)).includes(a.body.id), 'and so does he, on the Lab page');
});

test('nobody gets a membership row out of it, so counts stay real members', async () => {
  const rows = (await w.db.prepare('select profile_id from space_members where space_id = ?1').bind(LAB).all()).results.map((r) => r.profile_id);
  assert.deepEqual(rows, [member.id]);
  const viewer = (await w.call('/viewer', { token: admin.token })).body;
  assert.deepEqual(viewer.spaces, [], 'the Super Admin\'s own Rooms list is unchanged');
});

test('View as drops it: a Super Admin viewing as a member level reads like an outsider', async () => {
  await w.db.prepare("insert or replace into community_modules (id, enabled) values ('view_as', 1)").run();
  const sees = [...await feedIds(admin, `?space=${LAB}`, { 'X-View-As': 'studio' }), ...await feedIds(admin, `?space=${CLUB}`, { 'X-View-As': 'studio' })];
  assert.ok(!sees.includes(labPost) && !sees.includes(clubPost));
  await w.db.prepare("update community_modules set enabled = 0 where id = 'view_as'").run();
});

test('a private Room\'s own moderator who isn\'t a member can open the Room and its member list (Code check M1)', async () => {
  const room = await w.call('/spaces/by-slug/club', { token: roomMod.token });
  assert.equal(room.body?.id, CLUB, JSON.stringify(room.body));
  const people = await w.call(`/spaces/${CLUB}/members`, { token: roomMod.token });
  assert.ok(Array.isArray(people.body) && people.body.some((p) => p.id === member.id), JSON.stringify(people.body));
  assert.equal((await w.call('/spaces/by-slug/club', { token: outsider.token })).body, null, 'outsiders still can\'t see a private Room');
  assert.equal((await w.call(`/spaces/${CLUB}/members`, { token: outsider.token })).body, null);
});
