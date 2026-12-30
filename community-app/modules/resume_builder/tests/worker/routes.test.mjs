// resume_builder's data-service routes in the real Worker (Miniflare), with every migration applied. Made-up people only.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';

let w;
const PORTFOLIO = JSON.stringify({ 'acting-credits': [{ id: 'a', values: { title: 'Ferry at Dawn', role: 'Ana', year: '2026' } }], 'special-skills': [{ id: 's', values: { item: 'Stage combat' } }] });
const session = async (role, tier = 'community') => {
  const id = crypto.randomUUID();
  await w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, tier, location, portfolio) values (?1, ?2, 'Rosa Vega', ?3, ?4, ?5, 'Newark, NJ', ?6)")
    .bind(id, `${role}.${id.slice(0, 6)}@example.test`, 'h' + id.slice(0, 8), role, tier, PORTFOLIO).run();
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();
  return { id, token };
};
const setSwitch = (id, on) => w.db.prepare('insert into community_modules (id, enabled) values (?1, ?2) on conflict (id) do update set enabled = excluded.enabled').bind(id, on ? 1 : 0).run();
const BASE = '/m/resume-builder';
const raw = async (path) => { const r = await w.mf.dispatchFetch(`https://data.test${path}`); return { status: r.status, type: r.headers.get('content-type'), text: await r.text() }; };
const SETTINGS = { layout: 'actor', sections: ['acting-credits', 'special-skills', 'training'], training: [{ what: 'Meisner', where: 'HB Studio', year: '2024' }], contact_email: '', contact_phone: '', website: '', show_location: false, show_headshot: true, paper: 'a4' };

before(async () => { w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } }); });
after(() => w?.mf.dispose());

test('no switch row: 404 for everyone, the Super Admin too; off: members 404, the team gets through', async () => {
  const talent = await session('member', 'talent');
  const admin = await session('super_admin');
  assert.equal((await w.call(`${BASE}/me`, { token: talent.token })).status, 404);
  assert.equal((await w.call(`${BASE}/me`, { token: admin.token })).status, 404);
  await setSwitch('resume_builder', false);
  assert.equal((await w.call(`${BASE}/me`, { token: talent.token })).status, 404);
  assert.equal((await w.call(`${BASE}/me`, { token: admin.token })).status, 200);
});

test('on: Talent gets a résumé from the profile with nothing private by default; Community and Emerging are refused', async () => {
  await setSwitch('resume_builder', true);
  const talent = await session('member', 'talent');
  assert.equal((await w.call(`${BASE}/me`, { token: (await session('member', 'community')).token })).status, 403);
  assert.equal((await w.call(`${BASE}/me`, { token: (await session('member', 'storyteller')).token })).status, 403);
  const r = await w.call(`${BASE}/me`, { token: talent.token });
  assert.equal(r.status, 200);
  assert.ok(r.body.html.includes('Ferry at Dawn'));
  assert.ok(!r.body.html.includes('Newark'), 'no location unless ticked');
  assert.ok(!r.body.html.includes('@example.test'), 'no email unless typed for the résumé');
  assert.equal(r.body.share_url, null);
});

test('choices are checked and saved; the page is sized for the paper chosen', async () => {
  await setSwitch('resume_builder', true);
  const talent = await session('member', 'talent');
  const bad = await w.call(`${BASE}/me`, { token: talent.token, method: 'PUT', body: { ...SETTINGS, website: 'http://x.test' } });
  assert.deepEqual([bad.status, bad.body.errors], [400, ['Websites start with https://.']]);
  const ok = await w.call(`${BASE}/me`, { token: talent.token, method: 'PUT', body: { ...SETTINGS, contact_email: 'rosa.agent@example.test', show_location: true } });
  assert.equal(ok.status, 200);
  assert.ok(ok.body.html.includes('@page{size:A4;'));
  assert.ok(ok.body.html.includes('rosa.agent@example.test') && ok.body.html.includes('Newark, NJ') && ok.body.html.includes('Meisner'));
  const letter = await w.call(`${BASE}/me?paper=letter`, { token: talent.token });
  assert.ok(letter.body.html.includes('@page{size:letter;'));
  assert.equal(ok.body.settings.paper, 'a4');
});

test('a share link works for anyone, stops when sharing stops, when the member is removed and when the switch is off', async () => {
  await setSwitch('resume_builder', true);
  const talent = await session('member', 'talent');
  const on = await w.call(`${BASE}/me/share`, { token: talent.token, method: 'POST', body: { on: true } });
  const path = new URL(on.body.share_url).pathname;
  const page = await raw(path);
  assert.deepEqual([page.status, page.type], [200, 'text/html; charset=utf-8']);
  assert.ok(page.text.includes('Ferry at Dawn'));
  assert.equal((await raw(`${path}?lang=fr&paper=a4`)).status, 200);
  assert.ok((await raw(`${path}?paper=constructor`)).text.includes('@page{size:letter;'), 'only the two paper sizes');
  await setSwitch('resume_builder', false);
  assert.equal((await raw(path)).status, 404);
  await setSwitch('resume_builder', true);
  await w.db.prepare("update profiles set tier = 'community' where id = ?1").bind(talent.id).run();
  assert.equal((await raw(path)).status, 404, 'their level no longer includes it');
  await w.db.prepare("update profiles set tier = 'talent' where id = ?1").bind(talent.id).run();
  assert.equal((await raw(path)).status, 200);
  await w.db.prepare('update profiles set trashed_at = ?2 where id = ?1').bind(talent.id, new Date().toISOString()).run();
  assert.equal((await raw(path)).status, 404, 'a removed member’s résumé isn’t shown');
  await w.db.prepare('update profiles set trashed_at = null where id = ?1').bind(talent.id).run();
  await w.call(`${BASE}/me/share`, { token: talent.token, method: 'POST', body: { on: false } });
  assert.equal((await raw(path)).status, 404, 'stopped sharing');
  assert.equal((await raw(`${BASE}/shared/not-a-real-token-at-all-0000`)).status, 404);
});
