// Pilot emails end to end over HTTP in the real Worker: the Super Admin turns the switch on, reads an email, changes its
// words, approves them, and nothing is ever sent. (This repo has no browser test runner; the screen is covered by tests/ui.)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';

const out = [];
let w;
before(async () => { w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789', BREVO_API_KEY: 'xkeysib-test' }, outbound: async (r) => { out.push(r.url); return new Response('{}'); } }); });
after(() => w?.mf.dispose());

test('while off, nobody reaches it, not even to be asked to sign in', async () => {
  assert.equal((await w.call('/m/beta-emails')).status, 404);
});

test('the Super Admin drafts and approves email 7 for January 1; nothing is sent', async () => {
  const id = crypto.randomUUID();
  await w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role) values (?1, 'sa.journey@example.test', 'Sam Admin', 'sajourney', 'super_admin')").bind(id).run();
  const token = 'journey' + 'q'.repeat(40);
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();
  assert.equal((await w.call('/m/beta-emails', { token })).status, 404, 'off to start');
  await w.db.batch(['onboarding', 'beta_emails'].map((m) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?1, 1)').bind(m)));
  const list = await w.call('/m/beta-emails', { token });
  assert.equal(list.status, 200);
  const seven = (await w.call('/m/beta-emails/email?id=7', { token })).body.email;
  const saved = await w.call('/m/beta-emails/save', { method: 'POST', token, body: { id: '7', subject: 'Happy new year. The pilot starts today.', blocks: seven.proposed.blocks } });
  assert.equal(saved.status, 200);
  assert.equal((await w.call('/m/beta-emails/approve', { method: 'POST', token, body: { id: '7', versionId: saved.body.version.id } })).status, 200);
  const after = (await w.call('/m/beta-emails/email?id=7', { token })).body.email;
  assert.equal(after.status, 'approved');
  assert.equal((await w.call('/m/beta-emails/preview?id=7', { token })).body.subject, 'Happy new year. The pilot starts today.');
  assert.deepEqual(out, [], 'nothing left the Worker');
});
