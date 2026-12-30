// availability_calendar end to end: a Talent member and a Creator member through the real Worker over HTTP, from
// switched off to a date search. (No browser test runner here; the page is covered by tests/ui.) Made-up people only.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';

let w;
before(async () => { w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } }); });
after(() => w?.mf.dispose());

const person = async (name, handle, tier) => {
  const id = crypto.randomUUID();
  await w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, tier) values (?1, ?2, ?3, ?4, 'member', ?5)").bind(id, `${handle}@example.test`, name, handle, tier).run();
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();
  return { id, token };
};
const day = (n) => { const d = new Date(); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

test('a visitor is asked to sign in once it is on; a Talent member marks dates and a Creator member finds them', async () => {
  const rosa = await person('Rosa Vega', 'rosavega', 'talent');
  const dev = await person('Dev Park', 'devpark', 'filmmaker');
  assert.equal((await w.call('/m/availability-calendar/me', { token: rosa.token })).status, 404, 'switched off to start');
  await w.db.prepare("insert into community_modules (id, enabled) values ('availability_calendar', 1)").run();
  assert.equal((await w.call('/m/availability-calendar/me')).status, 401);
  await w.db.prepare("insert or ignore into role_categories (id, label, sort_order) values ('actor', 'Actor', 1)").run();
  await w.db.prepare("insert or ignore into roles (id, label, category_id) values ('actor', 'Actor', 'actor')").run();
  await w.db.prepare("insert into profile_roles (profile_id, role_id, rank) values (?1, 'actor', 1)").bind(rosa.id).run();
  await w.db.prepare("insert into talent_listings (profile_id, listed, headline) values (?1, 1, 'Actor in Newark')").bind(rosa.id).run();
  const saved = await w.call('/m/availability-calendar/me', { token: rosa.token, method: 'PUT', body: { ranges: [{ starts_on: day(5), ends_on: day(9), state: 'available', note: 'Free for shorts' }] } });
  assert.equal(saved.status, 200);
  const found = await w.call(`/m/availability-calendar/search?from=${day(6)}&to=${day(7)}&side=actors`, { token: dev.token });
  assert.deepEqual([found.status, found.body.people.map((p) => p.handle)], [200, ['rosavega']]);
  const summary = await w.call(`/m/availability-calendar/member/${rosa.id}`, { token: dev.token });
  assert.equal(summary.body.next_available, day(5));
  assert.equal(summary.body.ranges[0].note, undefined, 'others never see the notes');
});
