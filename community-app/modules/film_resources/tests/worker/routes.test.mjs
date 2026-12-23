// Film Resources in the real Worker (Miniflare): the switch, approval, nearness, deadlines, addresses and who may do what.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';

let w; let n = 0;
async function person(role = 'member', location = 'Newark, NJ') {
  const id = crypto.randomUUID();
  await w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, ?5, ?6)').bind(id, `fr${++n}@example.test`, `Person ${n}`, `fr${n}`, role, location).run();
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();
  return { id, token };
}
const B = '/m/film-resources';
const get = async (who, path = B) => w.call(path, { token: who.token });
const post = async (who, path, body) => w.call(path, { method: 'POST', token: who.token, body });
const titles = async (who, path) => (await get(who, path)).body.map((x) => x.title);
const item = (o = {}) => ({ kind: 'location', title: 'Corner diner', details: 'Nights only.', price: '$200 a day', reach: 'city', place: 'Newark, NJ', ...o });
let ana; let bo; let cy; let mod; let boss;
const setSwitch = (on) => w.db.prepare("insert into community_modules (id, enabled) values ('film_resources', ?1) on conflict (id) do update set enabled = excluded.enabled").bind(on ? 1 : 0).run();

before(async () => {
  w = await startWorker();
  ana = await person(); bo = await person('member', 'Trenton, New Jersey'); cy = await person('member', 'Austin, TX');
  mod = await person('moderator'); boss = await person('super_admin');
});
after(() => w?.mf.dispose());

test('starts off: no switch row reads off, for the Super Admin too', async () => {
  assert.equal((await get(boss)).status, 404);
  assert.equal((await get(ana)).status, 404);
  await setSwitch(true);
  assert.equal((await w.call(B)).status, 401, 'members only');
  assert.deepEqual((await get(ana)).body, []);
});

test('a member’s listing waits for the team; nearest first; a later change waits again', async () => {
  const made = (await post(ana, B, item())).body;
  assert.equal(made.status, 'pending');
  assert.deepEqual(await titles(bo), [], 'nobody else sees it yet');
  assert.deepEqual(await titles(ana, `${B}/mine`), ['Corner diner']);
  assert.equal((await post(bo, `${B}/${made.id}/status`, { status: 'approved' })).status, 404, 'another member can’t touch it');
  assert.equal((await post(ana, `${B}/${made.id}/status`, { status: 'approved' })).status, 400, 'nor approve their own');
  assert.equal((await get(ana, `${B}/team`)).status, 403);
  assert.deepEqual(await titles(mod, `${B}/team`), ['Corner diner']);
  assert.equal((await post(mod, `${B}/${made.id}/status`, { status: 'approved' })).status, 200);

  await post(mod, B, item({ title: 'State office', kind: 'film_office', reach: 'state', place: 'New Jersey', fromTeam: true }));
  await post(mod, B, item({ title: 'Open festival', kind: 'festival', reach: 'everyone', place: '', fromTeam: true }));
  const near = (await get(ana, `${B}?near=1`)).body;
  assert.deepEqual(near.map((x) => [x.title, x.near]), [['Corner diner', 2], ['State office', 1], ['Open festival', 0]]);
  assert.equal(near[1].owner, null, 'the team’s listing names nobody');
  assert.deepEqual((await get(bo, `${B}?near=1`)).body.map((x) => x.near), [1, 1, 0]);
  assert.deepEqual(await titles(cy, `${B}?near=1`), ['Open festival']);
  assert.equal((await titles(cy)).length, 3, 'everything, when asked for everything');

  assert.equal((await post(ana, `${B}/${made.id}`, item({ title: 'Corner diner, days too' }))).body.status, 'pending');
  assert.ok(!(await titles(bo)).includes('Corner diner, days too'));
  assert.equal((await post(boss, `${B}/${made.id}`, item({ title: 'Diner' }))).body.status, 'pending', 'the team’s edit keeps the status');
  await post(boss, `${B}/${made.id}/status`, { status: 'approved' });
  assert.ok((await titles(bo)).includes('Diner'));
});

test('no street addresses, only https links, real dates; past deadlines leave the page', async () => {
  const bad = async (o) => (await post(ana, B, item(o))).body.errors?.[0] ?? '';
  assert.match(await bad({ place: '12 Main St, Newark, NJ' }), /not the street address/);
  assert.match(await bad({ link: 'http://example.test' }), /https/);
  assert.match(await bad({ link: 'javascript:alert(1)' }), /https/);
  assert.match(await bad({ deadline: '2026-02-31' }), /real date/);
  assert.match(await bad({ kind: 'boat' }), /Pick what/);
  assert.match(await bad({ place: '' }), /Give the city/);
  assert.match(await bad({ reach: 'state', place: 'Somewhere' }), /US state/);
  await post(mod, B, item({ title: 'Closed fest', kind: 'festival', reach: 'everyone', deadline: '2020-01-01' }));
  assert.ok(!(await titles(ana)).includes('Closed fest'));
});

test('archive, restore and delete: the member their own, the team any, delete the Super Admin alone', async () => {
  const { id } = (await post(bo, B, item({ title: 'C-stands', kind: 'gear' }))).body;
  await post(mod, `${B}/${id}/status`, { status: 'approved' });
  assert.equal((await post(bo, `${B}/${id}/status`, { status: 'archived' })).status, 200);
  assert.ok(!(await titles(ana)).includes('C-stands'));
  await post(mod, `${B}/${id}/status`, { status: 'approved' });
  assert.ok((await titles(ana)).includes('C-stands'));
  assert.equal((await post(mod, `${B}/${id}/delete`, {})).status, 403);
  assert.equal((await post(boss, `${B}/${id}/delete`, {})).status, 200);
  assert.ok(!(await titles(ana)).includes('C-stands'));
  assert.ok((await w.db.prepare("select count(*) as n from audit_log where summary like '%Film Resources%'").first()).n >= 6);
});

test('ten waiting at most, and a member who leaves takes their listings off the page', async () => {
  const eve = await person();
  for (let i = 0; i < 10; i++) assert.equal((await post(eve, B, item({ title: `Spot ${i}` }))).status, 200);
  assert.equal((await post(eve, B, item())).status, 409);
  await w.db.prepare("update film_resources set status = 'approved' where owner_id = ?1").bind(eve.id).run();
  assert.ok((await titles(ana)).includes('Spot 1'));
  await w.db.prepare("update profiles set trashed_at = '2026-12-01' where id = ?1").bind(eve.id).run();
  assert.ok(!(await titles(ana)).includes('Spot 1'));
});
