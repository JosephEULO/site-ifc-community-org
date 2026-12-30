// mentorship end to end: a mentor offers, the team approves, a mentee asks, they talk, and the pairing ends.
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
  return { id, token };
};
const post = (path, token, body = {}) => w.call(`/m/mentorship${path}`, { method: 'POST', token, body });

test('from offering to mentor to an ended pairing', async () => {
  const staff = await person('Dana Reyes', 'super_admin', 'community');
  const mara = await person('Mara Okafor', 'member', 'talent');
  const rosa = await person('Rosa Vega', 'member', 'storyteller');
  assert.equal((await w.call('/m/mentorship/mentors', { token: rosa.token })).status, 404, 'no switch row yet');
  await w.db.prepare("insert into community_modules (id, enabled) values ('mentorship', 1)").run();

  await post('/mentors/me', mara.token, { topics: ['Acting for camera'], roles: ['Actor'], capacity: 2 });
  assert.equal((await w.call('/m/mentorship/mentors', { token: rosa.token })).body.mentors.length, 0, 'waits for the team');
  await post(`/manage/mentors/${mara.id}`, staff.token, { status: 'approved' });
  const [listed] = (await w.call('/m/mentorship/mentors', { token: rosa.token })).body.mentors;
  assert.deepEqual([listed.name, listed.open], ['Mara Okafor', 2]);

  const req = await post('/requests', rosa.token, { mentorId: mara.id, note: 'I have my first audition next month.' });
  const incoming = await w.call('/m/mentorship/me', { token: mara.token });
  assert.equal(incoming.body.received[0].other.name, 'Rosa Vega');
  const { body: { pairId } } = await post(`/requests/${req.body.id}/accept`, mara.token);
  await post(`/pairs/${pairId}/messages`, mara.token, { body: 'Send me the sides and we’ll run them.' });
  const thread = await w.call(`/m/mentorship/pairs/${pairId}`, { token: rosa.token });
  assert.deepEqual(thread.body.messages.map((m) => m.by), ['mentee', 'mentor']);
  await post(`/pairs/${pairId}/end`, mara.token, { reason: 'Audition done' });
  assert.equal((await w.call('/m/mentorship/me', { token: rosa.token })).body.pairs[0].status, 'ended');
});
