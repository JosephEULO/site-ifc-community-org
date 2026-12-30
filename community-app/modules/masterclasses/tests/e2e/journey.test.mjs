// masterclasses end to end: staff set one up, a member signs up through Events, it ends, the recording appears.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';

let w;
before(async () => { w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } }); });
after(() => w?.mf.dispose());

const person = async (name, role, tier) => {
  const id = crypto.randomUUID();
  const handle = name.toLowerCase().replace(/ /g, '');
  await w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, tier) values (?1, ?2, ?3, ?4, ?5, ?6)').bind(id, `${handle}@example.test`, name, handle, role, tier).run();
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();
  return { id, token, handle };
};

test('a masterclass goes from upcoming to a past recording an Emerging member can watch', async () => {
  const staff = await person('Dana Reyes', 'super_admin', 'community');
  const mara = await person('Mara Okafor', 'member', 'studio');
  const rosa = await person('Rosa Vega', 'member', 'storyteller');
  await w.db.prepare("insert into community_modules (id, enabled) values ('masterclasses', 1)").run();
  const ev = crypto.randomUUID();
  await w.db.prepare("insert into events (id, title, kind, starts_at, location, summary) values (?1, 'Directing actors', 'workshop', ?2, 'Online', 'Getting real performances')")
    .bind(ev, new Date(Date.now() + 3600e3).toISOString()).run();
  assert.equal((await w.call(`/m/masterclasses/manage/${ev}`, { method: 'PUT', token: staff.token, body: { instructorHandle: mara.handle, plusOnly: true } })).status, 200);

  const before = await w.call('/m/masterclasses/list', { token: rosa.token });
  assert.equal(before.body.upcoming[0].title, 'Directing actors');
  assert.equal(before.body.upcoming[0].instructor.name, 'Mara Okafor');

  // It ends; staff add the recording.
  await w.db.prepare('update events set starts_at = ?2 where id = ?1').bind(ev, new Date(Date.now() - 864e5).toISOString()).run();
  await w.call(`/m/masterclasses/manage/${ev}`, { method: 'PUT', token: staff.token, body: { instructorProfileId: mara.id, recordingUrl: 'https://vimeo.com/76979871', plusOnly: true } });
  const after = await w.call('/m/masterclasses/list', { token: rosa.token });
  assert.deepEqual([after.body.upcoming.length, after.body.past[0].recording], [0, 'https://vimeo.com/76979871']);
  assert.equal(after.body.past[0].instructor.name, 'Mara Okafor', 'the member instructor is kept when the recording is added');
});
