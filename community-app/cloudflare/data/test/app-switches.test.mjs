// Satellite app switches (Dec 13): app_festivals, app_member_cards, app_studio, app_indiemdb. On unless switched off; while
// off, every call from that site's address is refused with 403 app_off (with CORS), except /health and preflights.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { SATELLITE_APPS, appForOrigin, appForRequest } from '../src/apps.js';
import { MODULE_CATALOG } from '../src/moduleCatalog.js';

const FEST = 'https://festivals.theindiefilmcollective.org';
const COMMUNITY = 'https://community.theindiefilmcollective.org';
let w;
const setModule = (id, on) => w.db.prepare('insert into community_modules (id, enabled) values (?1, ?2) on conflict (id) do update set enabled = ?2').bind(id, on ? 1 : 0).run();
before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789', ALLOWED_ORIGINS: `${COMMUNITY},${FEST},https://card.theindiefilmcollective.org` } });
});
after(() => w?.mf.dispose());

test('every satellite app is an "app" switch in the catalog, on by default, and only real sites are listed', () => {
  const byId = new Map(MODULE_CATALOG.modules.map((m) => [m.id, m]));
  for (const a of SATELLITE_APPS) {
    assert.equal(byId.get(a.id)?.level, 'app', a.id);
    assert.equal(byId.get(a.id)?.defaultOn, true, a.id);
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
