// Satellite app switches (Dec 13): app_festivals, app_member_cards, app_studio, app_indiemdb are on unless switched off;
// app_actors_studio starts off (Dec 30). While off, every call from that site's address is refused with 403 app_off (with CORS), except /health and preflights.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { SATELLITE_APPS, appForOrigin, appForRequest, appStartsOff } from '../src/apps.js';
import { MODULE_CATALOG } from '../src/moduleCatalog.js';

const FEST = 'https://festivals.theindiefilmcollective.org';
const ACTORS = 'https://actorsstudio.theindiefilmcollective.org';
const COMMUNITY = 'https://community.theindiefilmcollective.org';
let w;
const setModule = (id, on) => w.db.prepare('insert into community_modules (id, enabled) values (?1, ?2) on conflict (id) do update set enabled = ?2').bind(id, on ? 1 : 0).run();
before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789', ALLOWED_ORIGINS: `${COMMUNITY},${FEST},${ACTORS},https://card.theindiefilmcollective.org` } });
});
after(() => w?.mf.dispose());

/** Apps added since every new switch starts off (R-001). The four older ones keep starting on. */
const STARTS_OFF = ['app_actors_studio'];

test('every satellite app is an "app" switch in the catalog with the right default, and only real sites are listed', () => {
  const byId = new Map(MODULE_CATALOG.modules.map((m) => [m.id, m]));
  for (const a of SATELLITE_APPS) {
    assert.equal(byId.get(a.id)?.level, 'app', a.id);
    assert.equal(byId.get(a.id)?.defaultOn, !STARTS_OFF.includes(a.id), a.id);
    assert.equal(appStartsOff(a.id), STARTS_OFF.includes(a.id), a.id);
    for (const o of a.origins) assert.match(o, /^https:\/\/[a-z]+\.theindiefilmcollective\.org$/);
  }
  assert.equal(appForOrigin(COMMUNITY), null, 'the community itself is never an app');
  assert.equal(appForOrigin('https://www.theindiefilmcollective.org'), null);
  assert.equal(appForOrigin('https://superadmin.theindiefilmcollective.org'), null);
  assert.equal(appForOrigin(FEST)?.id, 'app_festivals');
});

test('on (no row): calls from the festivals site answer as usual', async () => {
  const r = await w.call('/auth/options', { headers: { Origin: FEST } });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('access-control-allow-origin'), FEST);
});

test('off: the festivals site is refused (readable by it), everyone else is not; /health and preflights still answer', async () => {
  await setModule('app_festivals', false);
  const r = await w.call('/auth/options', { headers: { Origin: FEST } });
  assert.equal(r.status, 403);
  assert.equal(r.body.error, 'app_off');
  assert.match(r.body.errors[0], /Festivals is switched off/);
  assert.equal(r.headers.get('access-control-allow-origin'), FEST);
  assert.equal((await w.call('/auth/email/start', { method: 'POST', body: { email: 'x@example.test' }, headers: { Origin: FEST } })).status, 403);
  assert.equal((await w.call('/health', { headers: { Origin: FEST } })).status, 200);
  assert.equal((await w.call('/auth/options', { method: 'OPTIONS', headers: { Origin: FEST } })).status, 204);
  assert.equal((await w.call('/auth/options', { headers: { Origin: COMMUNITY } })).status, 200);
  assert.equal((await w.call('/auth/options', { headers: { Origin: 'https://card.theindiefilmcollective.org' } })).status, 200, 'other apps unaffected');
  assert.equal((await w.call('/auth/options')).status, 200, 'no Origin: not an app call');
  await setModule('app_festivals', true);
  assert.equal((await w.call('/auth/options', { headers: { Origin: FEST } })).status, 200);
});

test('server-to-server callers name themselves with X-IFC-App: Studio and the card API are cut off while switched off', async () => {
  const req = (headers) => new Request('https://data.local/x', { headers });
  assert.equal(appForRequest(req({ 'X-IFC-App': 'studio' }))?.id, 'app_studio');
  assert.equal(appForRequest(req({ 'X-IFC-App': ' Member_Cards ' }))?.id, 'app_member_cards');
  assert.equal(appForRequest(req({ 'X-IFC-App': 'app_festivals' }))?.id, 'app_festivals');
  assert.equal(appForRequest(req({ 'X-IFC-App': 'something-else' })), null, 'unknown: ignored');
  assert.equal(appForRequest(req({})), null);

  for (const [id, key] of [['app_studio', 'studio'], ['app_member_cards', 'member_cards']]) {
    assert.equal((await w.call('/auth/options', { headers: { 'X-IFC-App': key } })).status, 200, `${key}: on by default`);
    await w.db.prepare('insert or replace into community_modules (id, enabled) values (?1, 0)').bind(id).run();
    const off = await w.call('/auth/options', { headers: { 'X-IFC-App': key } });
    assert.equal(off.status, 403, `${key}: off`);
    assert.equal(off.body.error, 'app_off');
    assert.equal((await w.call('/health', { headers: { 'X-IFC-App': key } })).status, 200);
    assert.equal((await w.call('/auth/options')).status, 200, 'callers that do not name themselves are unaffected');
    await w.db.prepare('update community_modules set enabled = 1 where id = ?1').bind(id).run();
    assert.equal((await w.call('/auth/options', { headers: { 'X-IFC-App': key } })).status, 200, `${key}: back on`);
  }
});

test('the Actors Studio starts off: refused with no saved setting, works once switched on, and that first change is recorded', async () => {
  const H = { 'X-IFC-App': 'actors_studio' };
  assert.equal(appForRequest(new Request('https://data.local/x', { headers: H }))?.id, 'app_actors_studio');
  assert.notEqual(appForRequest(new Request('https://data.local/x', { headers: { 'X-IFC-App': 'studio' } }))?.id, 'app_actors_studio', 'not the Studio site');
  const row = () => w.db.prepare("select enabled from community_modules where id = 'app_actors_studio'").first();
  assert.equal(await row(), null, 'no migration seeds it');

  // Two made-up people: a Super Admin who flips the switch, and a member who signs in to the app.
  const person = async (role, email) => {
    const id = crypto.randomUUID(), token = `apps${role.replace(/_/g, '')}${crypto.randomUUID().replace(/-/g, '')}xxxxxxxx`;
    await w.db.batch([
      w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role) values (?1, ?2, ?3, ?4, ?5)').bind(id, email, 'Test Person', 'h' + id.slice(0, 8), role),
      w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 864e5).toISOString()),
    ]);
    return { id, token };
  };
  const boss = await person('super_admin', 'boss.apps@example.test'), reader = await person('member', 'reader.apps@example.test');

  // Off: the app's server can't ask who someone is, and its phone app can't start or finish a sign-in.
  for (const [path, opt] of [['/me', { token: reader.token }], ['/me', { token: boss.token }], ['/auth/email/start', { method: 'POST', body: { email: 'reader.apps@example.test' } }],
    ['/auth/email/verify', { method: 'POST', body: { email: 'reader.apps@example.test', code: '123456' } }], ['/auth/sign-out', { method: 'POST', token: reader.token, body: {} }]]) {
    const r = await w.call(path, { ...opt, headers: H });
    assert.deepEqual([r.status, r.body.error], [403, 'app_off'], path);
    assert.match(r.body.errors[0], /^The Actors Studio is switched off/);
  }
  assert.equal(await row(), null, 'being refused saves nothing');
  assert.equal((await w.call('/me', { token: reader.token })).body.me.id, reader.id, 'the community itself is unaffected');
  const listed = async () => (await w.call('/admin/modules/catalog', { token: boss.token })).body.modules.find((m) => m.id === 'app_actors_studio');
  assert.deepEqual([(await listed()).on, (await listed()).set], [false, false]);

  const flip = (on) => w.call('/admin/modules/app_actors_studio', { method: 'POST', token: boss.token, body: { on } });
  const lines = async () => (await w.db.prepare("select summary from audit_log where area = 'module' and summary like '%app_actors_studio' order by id").all()).results.map((r) => r.summary);
  assert.equal((await w.call('/admin/modules/app_actors_studio', { method: 'POST', token: reader.token, body: { on: true } })).status, 403, 'members cannot switch it');
  assert.equal((await flip(true)).status, 200);
  assert.deepEqual(await lines(), ['Turned on app_actors_studio']);
  const me = await w.call('/me', { token: reader.token, headers: H });
  assert.deepEqual([me.status, me.body.me.id], [200, reader.id]);

  assert.equal((await flip(false)).status, 200);
  assert.deepEqual(await lines(), ['Turned on app_actors_studio', 'Turned off app_actors_studio']);
  assert.equal((await w.call('/me', { token: reader.token, headers: H })).status, 403);
});

test('the Actors Studio’s web address follows its switch: refused with no saved setting, answered once on', async () => {
  assert.deepEqual(SATELLITE_APPS.find((a) => a.id === 'app_actors_studio').origins, [ACTORS]);
  assert.equal(appForOrigin(ACTORS)?.id, 'app_actors_studio');
  await w.db.prepare("delete from community_modules where id = 'app_actors_studio'").run();
  const H = { Origin: ACTORS };
  const off = await w.call('/auth/email/start', { method: 'POST', body: { email: 'reader.apps@example.test' }, headers: H });
  assert.deepEqual([off.status, off.body.error], [403, 'app_off']);
  assert.equal(off.headers.get('access-control-allow-origin'), ACTORS, 'the site can read why');
  await setModule('app_actors_studio', true);
  const on = await w.call('/auth/options', { headers: H });
  assert.deepEqual([on.status, on.headers.get('access-control-allow-origin')], [200, ACTORS]);
  await setModule('app_actors_studio', false);
  assert.equal((await w.call('/auth/options', { headers: H })).status, 403);
});

test('a test copy of the Actors Studio gets no CORS from this data service', async () => {
  const r = await w.call('/auth/options', { headers: { Origin: 'https://actors-studio-test.example.workers.dev' } });
  assert.equal(r.headers.get('access-control-allow-origin'), null);
});
