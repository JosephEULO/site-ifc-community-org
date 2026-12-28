// People Near Me on Discover (owner, Dec 23, 2026): the reader's city first, then the rest of their state.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';

let w; let n = 0;
async function person(name, location, { show = 1, demo = 0 } = {}) {
  const id = crypto.randomUUID(); const token = 'tok-nw' + String(++n).padStart(4, '0') + 'a'.repeat(40);
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, location, is_demo, is_ai) values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)').bind(id, `nw${n}@example.test`, name, `nw${n}`, 'member', location, demo),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
    w.db.prepare('insert into account_settings (profile_id, show_location) values (?1, ?2) on conflict (profile_id) do update set show_location = excluded.show_location').bind(id, show),
  ]);
  return token;
}
let me; let abroad;
before(async () => {
  w = await startWorker();
  me = await person('Me', 'Newark, NJ');
  await person('Zoe City', 'Newark, New Jersey');
  await person('Abe State', 'Trenton, NJ');
  await person('Hidden State', 'Trenton, NJ', { show: 0 });
  await person('Other State', 'Austin, TX');
  await person('Demo State', 'Trenton, NJ', { demo: 1 });
  abroad = await person('Abroad', 'Toronto, Canada');
  await person('Also Abroad', 'Montreal, Canada');
});
after(() => w?.mf.dispose());
const names = async (path, token) => (await w.call(path, { token })).body.map((m) => m.display_name);

test('wide=1 adds the state after the city; without it only the city, as before', async () => {
  assert.deepEqual(await names('/discovery/near?wide=1', me), ['Zoe City', 'Abe State'], 'hidden locations, demo people and other states stay out');
  assert.deepEqual(await names('/discovery/near', me), ['Zoe City']);
  await w.db.prepare("update profiles set availability = 'available', created_at = '2020-01-01T00:00:00.000Z' where display_name = 'Abe State'").run();
  const wide = (await w.call('/discovery/near?wide=1', { token: me })).body;
  assert.deepEqual(wide.map((m) => [m.display_name, m.availability, m.is_new]), [['Zoe City', null, true], ['Abe State', 'available', false]]);
  assert.ok(!('is_new' in (await w.call('/discovery/near', { token: me })).body[0]));
  assert.deepEqual(await names('/discovery/near?wide=1', abroad), [], 'no US state: the city only');
  assert.equal((await w.call('/discovery/near?wide=1')).status, 401);
});
