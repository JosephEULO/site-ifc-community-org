// Admin Overview, new look: GET /admin/overview, the numbers behind its graphs and gauges (Super Admin only).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { growth, monthStart } from '../src/modules/overview.js';

let w;
let n = 0;
async function person({ name, role = 'member', created = null, extra = {} }) {
  const id = crypto.randomUUID();
  const token = 'tok-ov' + String(++n).padStart(4, '0') + 'a'.repeat(40);
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role) values (?1, ?2, ?3, ?4, ?5)').bind(id, `ov${n}@example.test`, name, `ov${n}`, role),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  if (created) await w.db.prepare('update profiles set created_at = ?2 where id = ?1').bind(id, created).run();
  for (const [k, v] of Object.entries(extra)) await w.db.prepare(`update profiles set ${k} = ?2 where id = ?1`).bind(id, v).run();
  return { id, token };
}
const get = (path, token) => w.mf.dispatchFetch('http://data.test' + path, { headers: token ? { Authorization: 'Bearer ' + token } : {} });
const ago = (days) => new Date(Date.now() - days * 86400e3).toISOString();
let admin; let mod; let ana;

before(async () => {
  w = await startWorker();
  admin = await person({ name: 'Zed Admin', role: 'super_admin', created: ago(200) });
  mod = await person({ name: 'Mo Mod', role: 'moderator', created: ago(40) });
  ana = await person({ name: 'Ana', created: ago(3), extra: { onboarding_finished_at: ago(2) } });
  await person({ name: 'Bea', created: ago(10), extra: { onboarding_finished_at: ago(9) } });
  await person({ name: 'Gone', created: ago(5), extra: { deleted_at: ago(1) } });
  await person({ name: 'Trashed', created: ago(5), extra: { trashed_at: ago(1) } });
  await person({ name: 'Guide Bot', created: ago(5), extra: { is_ai: 1 } });
  await person({ name: 'Demo Dana', created: ago(5), extra: { is_demo: 1, is_ai: 1 } });
  await w.db.batch([
    w.db.prepare("insert or ignore into role_categories (id, label, sort_order) values ('ov-actor', 'Actors', 1), ('ov-film', 'Filmmakers', 2)"),
    w.db.prepare("insert or ignore into departments (id, label, sort_order) values ('ov-camera', 'Camera', 1)"),
    w.db.prepare("insert or ignore into roles (id, label, category_id, department_id) values ('ov-actor', 'Actor', 'ov-actor', null), ('ov-dir', 'Director', 'ov-film', null), ('ov-dop', 'DoP', 'ov-film', 'ov-camera')"),
    w.db.prepare("insert into profile_roles (profile_id, role_id, rank) values (?1, 'ov-actor', 1), (?1, 'ov-dir', 2)").bind(ana.id),
    w.db.prepare("insert into profile_roles (profile_id, role_id, rank) values (?1, 'ov-dop', 1)").bind(admin.id),
  ]);
  const card = (email, status) => w.db.prepare(`insert into onboarding_signups (id, email, first_name, last_name, role, country, city, status) values (?1, ?2, 'A', 'B', 'Actor', 'US', 'Newark', ?3)`)
    .bind(crypto.randomUUID(), email, status);
  await w.db.batch([card('c1@example.test', 'new'), card('c2@example.test', 'new'), card('c3@example.test', 'invited'), card('c4@example.test', 'joined')]);
  const app = (who, status) => w.db.prepare(`insert into lab_applications (profile_id, status, answers) values (?1, ?2, '{}')`).bind(who, status);
  await w.db.batch([app(ana.id, 'pending'), app(mod.id, 'approved')]);
});
after(() => w?.mf.dispose());

test('growth: month totals, weekly additions and the last 7 and 30 days', () => {
  const now = new Date('2026-11-27T12:00:00Z');
  const g = growth(['2026-11-25T00:00:00Z', '2026-11-10T00:00:00Z', '2026-10-15T00:00:00Z', '2025-01-01T00:00:00Z', 'not a date'], now);
  assert.equal(g.months.length, 12);
  assert.deepEqual(g.months.at(-1), { month: '2026-11', total: 4 });
  assert.deepEqual(g.months.at(-2), { month: '2026-10', total: 2 });
  assert.deepEqual(g.months[0], { month: '2025-12', total: 1 });
  assert.equal(g.weeks.length, 12);
  assert.equal(g.weeks.at(-1).added, 1);
  assert.equal(g.weeks.reduce((s, x) => s + x.added, 0), 3, 'the 12 weeks hold the three joins since early September');
  assert.equal(g.newWeek, 1);
  assert.equal(g.newMonth, 2);
  assert.equal(monthStart(new Date('2026-01-15T00:00:00Z'), 1).toISOString(), '2025-12-01T00:00:00.000Z');
});

test('/admin/overview: only the Super Admin', async () => {
  assert.equal((await get('/admin/overview')).status, 401);
  assert.equal((await get('/admin/overview', mod.token)).status, 403);
  assert.equal((await get('/admin/overview', ana.token)).status, 403);
});

test('/admin/overview: counts members as Community at a Glance does, and groups the rest', async () => {
  const r = await get('/admin/overview', admin.token);
  assert.equal(r.status, 200);
  const o = await r.json();
  assert.equal(o.members, 4, 'no deleted, trashed, AI or demo accounts');
  assert.equal(o.newWeek, 1);
  assert.equal(o.newMonth, 2);
  assert.equal(o.months.at(-1).total, 4);
  assert.equal(o.profilesFinished, 2);
  assert.deepEqual(o.signups, { new: 2, invited: 1, joined: 1 });
  assert.deepEqual(o.applications, { pending: 1, more_information_requested: 0, approved: 1, declined: 0 });
  assert.deepEqual(o.roles.filter((x) => x.id.startsWith('ov-')).map((x) => [x.label, x.members]).sort(), [['Actors', 1], ['Camera', 1]], 'by each member\'s first role: its department, or its group when it has none');
  assert.equal(o.noRole, 2);
});
