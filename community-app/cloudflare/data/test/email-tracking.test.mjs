// Email tracking on the request cards (src/modules/emailTracking.js, migration 0063; owner, Dec 18, 2026: "I want the email
// banners on the sign up cards too"). Brevo's webhook needs the secret in its path and the switch on; events are kept once,
// mapped to the series email by their tag; the Super Admin's list carries them only while the switch is on.
// Made-up people and a made-up secret only.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { startWorker, root } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { eventRow, seriesOf, SERIES } from '../src/modules/emailTracking.js';

const SECRET = 'test-hook-secret-' + 'x'.repeat(24);
const ALEX = 'alex.rivera@example.test';
let w;
const setModule = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?1, ?2)').bind(id, on ? 1 : 0).run();
const hook = (body, token = SECRET) => w.call('/hooks/brevo/' + token, { method: 'POST', body });
const count = async () => (await w.db.prepare('select count(*) as n from email_events').first()).n;
const ev = (event, extra = {}) => ({ event, email: ALEX, 'message-id': '<m1@example.test>', ts_epoch: Date.parse('2026-12-18T15:10:00Z'), tags: ['series-3'], ...extra });

async function boss() {
  const id = crypto.randomUUID();
  const token = 'etrack' + 'k'.repeat(44);
  await w.db.batch([
    w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location, created_at) values (?1, 'boss@example.test', 'Rae Okafor', 'etboss', 'super_admin', '', ?2)").bind(id, new Date().toISOString()),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return token;
}

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789', BREVO_WEBHOOK_TOKEN: SECRET } });
  await setModule('onboarding', true);
});
after(async () => { await w?.mf.dispose(); });

test('migration 0063 seeds the switch off', () => {
  const sql = readFileSync(root + 'migrations/0063_email_tracking.sql', 'utf8');
  assert.match(sql, /insert or ignore into community_modules \(id, enabled\) values \('email_tracking', 0\);/);
});

test('tags map to the series email; other events are dropped', async () => {
  assert.equal(SERIES.length, 11);
  assert.equal(seriesOf({ tags: ['front-site-confirmation'] }), '0');
  assert.equal(seriesOf({ tags: ['newsletter-confirm', 'series-1'] }), '1');
  assert.equal(seriesOf({ tag: 'SERIES-A' }), 'A');
  assert.equal(seriesOf({ tags: ['newsletter'] }), null);
  assert.equal((await eventRow(ev('click', { link: 'https://example.test/join' }))).event, 'clicked');
  assert.equal((await eventRow(ev('unique_opened'))).event, 'opened');
  assert.equal((await eventRow(ev('hard_bounce'))).event, 'bounced');
  assert.equal(await eventRow(ev('deferred')), null);
  assert.equal(await eventRow(ev('delivered', { tags: ['other'] })), null);
  assert.equal(await eventRow(ev('delivered', { email: 'not-an-address' })), null);
  assert.equal((await eventRow(ev('click', { link: 'javascript:alert(1)' }))).link, null);
});

test('off: the webhook answers 404 and keeps nothing', async () => {
  await setModule('email_tracking', false);
  assert.equal((await hook(ev('delivered'))).status, 404);
  assert.equal(await count(), 0);
});

test('on: a wrong secret is 401, the right one keeps events once', async () => {
  await setModule('email_tracking', true);
  assert.equal((await hook(ev('delivered'), 'wrong-secret')).status, 401);
  assert.equal(await count(), 0);
  const batch = [ev('request'), ev('delivered'), ev('opened'), ev('click', { link: 'https://example.test/guide' }), ev('delivered', { tags: ['newsletter'] })];
  const first = await hook(batch);
  assert.equal(first.status, 200);
  assert.equal(first.body.kept, 4);
  const again = await hook(batch); // Brevo retries: nothing new
  assert.equal(again.body.kept, 0);
  assert.equal(await count(), 4);
  assert.equal((await hook(ev('opened'))).body.kept, 0); // a single event, already kept
});

test('no secret set: 404 even with the switch on', async () => {
  const bare = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  await bare.db.prepare("insert or replace into community_modules (id, enabled) values ('email_tracking', 1)").run();
  try { assert.equal((await bare.call('/hooks/brevo/' + SECRET, { method: 'POST', body: ev('delivered') })).status, 404); }
  finally { await bare.mf.dispose(); }
});

test('the Super Admin list carries emails only while the switch is on', async () => {
  const token = await boss();
  const id = crypto.randomUUID();
  await w.db.prepare(`insert into onboarding_signups (id, email, first_name, last_name, role, country, state, city, why_joining)
    values (?1, ?2, 'Alex', 'Rivera', 'Director', 'US', 'New Jersey', 'Newark', '[]')`).bind(id, ALEX).run();
  await setModule('email_tracking', true);
  const on = (await w.call('/admin/onboarding', { token })).body.cards.find((c) => c.id === id);
  const s3 = on.emails['3'];
  assert.equal(s3.sent.length, 1);
  assert.equal(s3.delivered.length, 1);
  assert.equal(s3.opened.length, 1);
  assert.deepEqual(s3.clicks, [{ link: 'https://example.test/guide', at: '2026-12-18T15:10:00.000Z' }]);
  assert.equal(s3.bounce, null);
  await setModule('email_tracking', false);
  const off = (await w.call('/admin/onboarding', { token })).body.cards.find((c) => c.id === id);
  assert.equal('emails' in off, false);
});
