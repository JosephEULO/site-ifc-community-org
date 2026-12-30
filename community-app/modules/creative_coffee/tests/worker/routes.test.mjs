// Creative Coffee (creative_coffee) in the real Worker (Miniflare) with every migration applied: the pairing rules (no blocks,
// recent repeats avoided, how to meet and area, a trio for the odd one out), off until switched on, joining, pausing and
// leaving, the Super Admin's audited rounds, what partners see, marks, and View as.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';
import { makePairs, secureInt } from '../../worker/routes.js';

/** A fixed sequence of "random" numbers, so a pairing is the same every run. */
const seq = (...xs) => { let i = 0; return () => xs[i++ % xs.length]; };
const k = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
const flat = (groups) => groups.map((g) => [...g].sort().join('+')).sort();

test('pairing: everyone placed, an odd one out joins a trio, a lone member is unpaired', () => {
  const people = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, how: 'either', area: '' }));
  const { groups, unpaired } = makePairs(people, { random: seq(0.1, 0.7, 0.3, 0.9) });
  assert.equal(unpaired.length, 0);
  assert.deepEqual(groups.map((g) => g.length).sort(), [2, 3]);
  assert.deepEqual(groups.flat().sort(), ['a', 'b', 'c', 'd', 'e']);
  assert.deepEqual(makePairs([{ id: 'solo', how: 'either', area: '' }]), { groups: [], unpaired: ['solo'] });
});

test('pairing never puts two people in a block together, even in a trio', () => {
  const people = ['a', 'b', 'c'].map((id) => ({ id, how: 'either', area: '' }));
  for (let s = 0; s < 20; s += 1) {
    const { groups, unpaired } = makePairs(people, { blocked: new Set([k('a', 'b')]), random: seq(s / 20, (s * 7 % 20) / 20) });
    for (const g of groups) assert.ok(!(g.includes('a') && g.includes('b')));
    assert.equal(groups.flat().length + unpaired.length, 3);
  }
  const two = makePairs([{ id: 'x', how: 'either', area: '' }, { id: 'y', how: 'either', area: '' }], { blocked: new Set([k('x', 'y')]) });
  assert.deepEqual([two.groups, two.unpaired.sort()], [[], ['x', 'y']]);
});

test('pairing avoids recent partners, video with in person, and in person across areas, when it can', () => {
  const people = [{ id: 'a', how: 'either', area: '' }, { id: 'b', how: 'either', area: '' }, { id: 'c', how: 'either', area: '' }, { id: 'd', how: 'either', area: '' }];
  const recent = new Set([k('a', 'b'), k('c', 'd')]);
  for (let s = 0; s < 10; s += 1) {
    const { groups } = makePairs(people, { recent, random: seq(s / 10, 0.5, 0.25) });
    assert.ok(!flat(groups).includes('a+b') && !flat(groups).includes('c+d'), 'new partners each time');
  }
  const ways = [{ id: 'v1', how: 'video', area: '' }, { id: 'v2', how: 'video', area: '' }, { id: 'p1', how: 'in_person', area: 'Newark' }, { id: 'p2', how: 'in_person', area: 'newark' }];
  for (let s = 0; s < 10; s += 1) assert.deepEqual(flat(makePairs(ways, { random: seq(s / 10, 0.9) }).groups), ['p1+p2', 'v1+v2']);
  const areas = [{ id: 'n1', how: 'in_person', area: 'Newark' }, { id: 'k1', how: 'in_person', area: 'Kampala' }, { id: 'n2', how: 'in_person', area: 'Newark' }, { id: 'k2', how: 'in_person', area: 'Kampala' }];
  for (let s = 0; s < 10; s += 1) assert.deepEqual(flat(makePairs(areas, { random: seq(s / 10, 0.3) }).groups), ['k1+k2', 'n1+n2']);
});

test('secureInt stays in range and reaches every value; an unseeded pairing still places everyone', () => {
  for (const n of [1, 2, 3, 7]) {
    const seen = new Set();
    for (let i = 0; i < 400; i += 1) { const x = secureInt(n); assert.ok(Number.isInteger(x) && x >= 0 && x < n); seen.add(x); }
    assert.equal(seen.size, n);
  }
  const people = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, how: 'either', area: '' }));
  assert.deepEqual(makePairs(people).groups.flat().sort(), ['a', 'b', 'c', 'd', 'e']);
});

let w;
let n = 0;
async function person(role = 'member', name) {
  const id = crypto.randomUUID();
  n += 1;
  await w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, tier, location) values (?1, ?2, ?3, ?4, ?5, 'community', '')")
    .bind(id, `cc${n}@example.test`, name ?? `Coffee ${n}`, `cccoffee${n}`, role).run();
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();
  return { id, token, handle: `cccoffee${n}` };
}
const ME = '/m/creative-coffee/me';
const get = (who, path) => w.call(path, { token: who?.token });
const put = (who, path, body = {}) => w.call(path, { method: 'PUT', token: who?.token, body });
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const switchTo = (on) => w.db.prepare("insert into community_modules (id, enabled) values ('creative_coffee', ?1) on conflict (id) do update set enabled = excluded.enabled").bind(on ? 1 : 0).run();
const closeOpen = async (boss) => {
  const open = await w.db.prepare("select id from creative_coffee_rounds where status = 'open'").first();
  if (open) await put(boss, `/m/creative-coffee/rounds/${open.id}/close`);
};

let boss; let ann; let ben;
before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  boss = await person('super_admin'); ann = await person('member', 'Ann Lee'); ben = await person('member', 'Ben Cruz');
});
after(() => w?.mf.dispose());

test('with no switch row every route is 404 module_off, the Super Admin too; visitors are asked to sign in once on', async () => {
  for (const who of [ann, boss]) assert.equal((await get(who, ME)).body.error, 'module_off');
  await switchTo(false);
  assert.equal((await get(ann, ME)).status, 404);
  assert.equal((await get(boss, ME)).status, 200);
  await switchTo(true);
  assert.equal((await get(null, ME)).status, 401);
});

test('a member joins, changes their settings, pauses, comes back and leaves', async () => {
  await switchTo(true);
  assert.equal((await get(ann, ME)).body.me, null);
  assert.equal((await put(ann, ME, { how: 'phone' })).status, 400);
  const joined = await put(ann, ME, { how: 'video', area: ' Elizabeth,  NJ ', about: 'Finding a DP for my first short' });
  assert.deepEqual([joined.body.me.how, joined.body.me.area, joined.body.me.paused], ['video', 'Elizabeth, NJ', false]);
  assert.equal((await put(ann, ME, { how: 'video', paused: true })).body.me.paused, true);
  assert.equal((await put(ann, ME, { how: 'either', paused: false })).body.me.how, 'either');
  assert.equal((await w.call(ME, { method: 'DELETE', token: ann.token })).body.me, null);
  await put(ann, ME, { how: 'either', about: 'Finding a DP for my first short' });
});

test('only the Super Admin runs rounds; a round pairs who is in and not paused, one open at a time; audited', async () => {
  await switchTo(true);
  await put(ben, ME, { how: 'either', about: 'Sound design' });
  const cal = await person('member', 'Cal Diaz'); await put(cal, ME, { how: 'either', paused: true });
  assert.equal((await post(ann, '/m/creative-coffee/rounds')).status, 403);
  assert.equal((await get(ann, '/m/creative-coffee/admin')).status, 403);
  assert.equal((await post(boss, '/m/creative-coffee/rounds', { starts_on: '2027-01-10', ends_on: '2027-01-01' })).status, 400);
  const started = await post(boss, '/m/creative-coffee/rounds', { starts_on: '2027-01-04' });
  assert.deepEqual([started.status, started.body.people, started.body.groups, started.body.ends_on], [201, 2, 1, '2027-01-18']);
  assert.equal((await post(boss, '/m/creative-coffee/rounds')).status, 409, 'one open round at a time');
  const audit = (await w.db.prepare("select action from audit_log where target_kind = 'creative_coffee_round' and target_id = ?1").bind(started.body.id).all()).results;
  assert.deepEqual(audit.map((a) => a.action), ['creative_coffee_round_start']);

  // What Ann sees: Ben, and only what Ben chose to share.
  const mine = (await get(ann, ME)).body;
  assert.equal(mine.round.id, started.body.id);
  assert.deepEqual(mine.pair.partners, [{ gone: false, handle: ben.handle, display_name: 'Ben Cruz', how: 'either', area: '', about: 'Sound design' }]);
  assert.equal(JSON.stringify(mine).includes('@example.test'), false, 'no emails');
  const calView = (await get(cal, ME)).body;
  assert.deepEqual([calView.round.id, calView.pair], [started.body.id, null], 'paused members aren’t paired');

  // Marks: only a member of the pair.
  assert.equal((await put(cal, `/m/creative-coffee/pairs/${mine.pair.id}/mark`, { mark: 'met' })).status, 404);
  assert.equal((await put(ann, `/m/creative-coffee/pairs/${mine.pair.id}/mark`, { mark: 'maybe' })).status, 400);
  assert.deepEqual((await put(ann, `/m/creative-coffee/pairs/${mine.pair.id}/mark`, { mark: 'met' })).body, { id: mine.pair.id, mark: 'met' });
  const stats = (await get(boss, '/m/creative-coffee/admin')).body;
  assert.equal(stats.rounds[0].met, 1);
  assert.deepEqual([stats.members >= 3, stats.paused >= 1], [true, true]);

  assert.equal((await put(boss, `/m/creative-coffee/rounds/${started.body.id}/close`)).body.status, 'closed');
  const after1 = (await get(ann, ME)).body;
  assert.deepEqual([after1.round, after1.pair, after1.past[0].mark], [null, null, 'met']);
});

test('a block keeps two members apart, and a partner who blocks you afterwards shows as gone', async () => {
  await switchTo(true);
  await closeOpen(boss);
  await w.db.prepare('delete from creative_coffee_members').run();
  const dee = await person(); const eli = await person();
  for (const who of [dee, eli]) await put(who, ME, { how: 'either' });
  await w.db.prepare('insert into member_blocks (blocker_id, blocked_id) values (?1, ?2)').bind(dee.id, eli.id).run();
  const r = await post(boss, '/m/creative-coffee/rounds');
  assert.deepEqual([r.body.groups, r.body.unpaired], [0, 2]);
  await closeOpen(boss);
  await w.db.prepare('delete from member_blocks where blocker_id = ?1').bind(dee.id).run();
  await post(boss, '/m/creative-coffee/rounds');
  assert.equal((await get(dee, ME)).body.pair.partners[0].gone, false);
  await w.db.prepare('insert into member_blocks (blocker_id, blocked_id) values (?1, ?2)').bind(eli.id, dee.id).run();
  assert.deepEqual((await get(dee, ME)).body.pair.partners[0], { gone: true, handle: null, display_name: null, how: null, area: '', about: '' });
  await closeOpen(boss);
});

test('View as is look-only, and the team panel needs a real Super Admin', async () => {
  await switchTo(true);
  await w.db.prepare("insert into community_modules (id, enabled) values ('view_as', 1) on conflict (id) do update set enabled = 1").run();
  assert.equal((await w.call(ME, { method: 'PUT', token: boss.token, body: { how: 'video' }, headers: { 'X-View-As': 'community' } })).status, 403);
  assert.equal((await w.call('/m/creative-coffee/rounds', { method: 'POST', token: boss.token, body: {}, headers: { 'X-View-As': 'community' } })).status, 403);
  assert.equal((await get(boss, ME)).body.can_run, true);
});
