// resume_builder end to end over HTTP: a Talent member builds a résumé from their profile, prints it on A4 and shares a
// link a visitor opens. (No browser runner here; the page is covered by tests/ui.) Made-up people only.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';

let w;
before(async () => { w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } }); });
after(() => w?.mf.dispose());

test('from switched off to a shared résumé', async () => {
  const id = crypto.randomUUID();
  const portfolio = JSON.stringify({ 'production-credits': [{ id: 'p', values: { title: 'Night Bus', role: 'Gaffer', year: '2025' } }], equipment: [{ id: 'e', values: { item: 'Aputure 600d' } }] });
  await w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, tier, portfolio) values (?1, 'dev.park@example.test', 'Dev Park', 'devpark', 'member', 'filmmaker', ?2)").bind(id, portfolio).run();
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();
  assert.equal((await w.call('/m/resume-builder/me', { token })).status, 404, 'switched off to start');
  await w.db.prepare("insert into community_modules (id, enabled) values ('resume_builder', 1)").run();
  assert.equal((await w.call('/m/resume-builder/me')).status, 401);
  const saved = await w.call('/m/resume-builder/me', { token, method: 'PUT', body: { layout: 'crew', sections: ['production-credits', 'equipment'], training: [], paper: 'a4' } });
  assert.ok(saved.body.html.includes('Night Bus') && saved.body.html.includes('Aputure 600d'));
  const page = await w.mf.dispatchFetch('https://data.test/m/resume-builder/me/resume', { headers: { Authorization: `Bearer ${token}` } });
  assert.ok((await page.text()).includes('@page{size:A4;'));
  const shared = await w.call('/m/resume-builder/me/share', { token, method: 'POST', body: { on: true } });
  const visitor = await w.mf.dispatchFetch(`https://data.test${new URL(shared.body.share_url).pathname}`);
  assert.equal(visitor.status, 200);
  assert.ok(!(await visitor.text()).includes('dev.park@example.test'), 'the sign-in email never shows');
});
