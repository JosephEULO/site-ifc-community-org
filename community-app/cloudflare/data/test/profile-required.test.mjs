// Required profile (migrations/0054_profile_required.sql, src/modules/profileRequired.js). The switch starts off and off
// every setup step can be skipped. On, the photo, name and place, roles and bio can't be skipped; the cover still can. The
// Super Admin's welcome funnel counts members with every required part (counts only).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';

let w;
let n = 0;
async function person({ role = 'member', complete = false } = {}) {
  const id = crypto.randomUUID();
  const token = 'tok-pr' + String(++n).padStart(4, '0') + 'c'.repeat(40);
  const avatar = complete ? JSON.stringify({ src: 'https://media.example.test/a.webp', focusX: 50, focusY: 50, zoom: 1 }) : null;
  await w.db.batch([
    w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location, bio, avatar) values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)")
      .bind(id, `pr${n}@example.test`, `Person ${n}`, `prperson${n}`, role, complete ? 'Lisbon, Portugal' : '', complete ? 'I make short films.' : '', avatar),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  if (complete) await w.db.prepare("insert into profile_roles (profile_id, role_id, rank) values (?1, 'prdirector', 1)").bind(id).run();
  return { id, token };
}
const skip = (who, step) => w.call('/onboarding/step', { method: 'POST', token: who.token, body: { step, skip: true } });
const switchTo = (on) => w.db.prepare("update community_modules set enabled = ?1 where id = 'profile_required'").bind(on ? 1 : 0).run();

let boss; let ann; let ben; let done1;
before(async () => {
  w = await startWorker();
  await w.db.batch([
    w.db.prepare("insert into role_categories (id, label, sort_order) values ('crew', 'Crew', 1)"),
    w.db.prepare("insert into roles (id, label, category_id) values ('prdirector', 'Director', 'crew')"),
  ]);
  boss = await person({ role: 'super_admin' });
  ann = await person();
  ben = await person();
  done1 = await person({ complete: true });
});
after(async () => { await w?.mf.dispose(); });

test('the switch starts off: every step can be skipped', async () => {
  assert.equal((await w.db.prepare("select enabled from community_modules where id = 'profile_required'").first()).enabled, 0);
  for (const step of ['photo', 'basics', 'roles', 'bio', 'cover']) {
    const r = await skip(ann, step);
    assert.equal(r.status, 200, step);
  }
});

test('on: the photo, name and place, roles and bio can’t be skipped; the cover can', async () => {
  await switchTo(true);
  for (const step of ['photo', 'basics', 'roles', 'bio']) {
    const r = await skip(ben, step);
    assert.equal(r.status, 400, step);
    assert.match(r.body.errors[0], /required/);
  }
  const p = await w.db.prepare('select onboarding_skipped from profiles where id = ?1').bind(ben.id).first();
  assert.deepEqual(JSON.parse(p.onboarding_skipped), []);
  assert.equal((await skip(ben, 'cover')).status, 200);
});

test('on: filling a required step in still works', async () => {
  const r = await w.call('/onboarding/step', { method: 'POST', token: ben.token, body: { step: 'bio', data: { bio: 'Editor and colorist.' } } });
  assert.equal(r.status, 200);
  assert.ok(r.body.done.includes('bio'));
});

test('the welcome funnel counts members with every required part, and names nobody', async () => {
  // The funnel is read only while the Code of Conduct is on.
  await w.db.prepare("insert or replace into community_modules (id, enabled) values ('code_of_conduct', 1)").run();
  const r = await w.call('/admin/welcome-funnel', { token: boss.token });
  assert.equal(r.status, 200);
  assert.equal(r.body.funnel.completed_profile, 1);
  assert.ok(!JSON.stringify(r.body).includes(done1.id));
});
