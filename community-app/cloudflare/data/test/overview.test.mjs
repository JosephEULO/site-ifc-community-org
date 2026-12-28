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

test('placeText: typed places become state and city, online stays online', async () => {
  const { placeText } = await import('../src/modules/overview.js');
  assert.deepEqual(placeText('Bergenfield, NJ'), { countryCode: 'US', region: 'New Jersey', city: 'Bergenfield' });
  assert.deepEqual(placeText('Chicago, Illinois'), { countryCode: 'US', region: 'Illinois', city: 'Chicago' });
  assert.deepEqual(placeText('NJ'), { countryCode: 'US', region: 'New Jersey', city: '' });
  assert.deepEqual(placeText('Austin, TX, USA'), { countryCode: 'US', region: 'Texas', city: 'Austin' });
  assert.deepEqual(placeText('Online (Zoom)'), { online: true });
  assert.deepEqual(placeText('Collective-Wide (Online)'), { online: true });
  assert.deepEqual(placeText('Lyon, France'), { countryCode: '', region: '', city: 'Lyon, France' });
  assert.equal(placeText('  '), null);
  assert.deepEqual(placeText('Brooklyn, NY 11201'), { countryCode: 'US', region: 'New York', city: 'Brooklyn' });
  assert.deepEqual(placeText('Virtual Reality Lab, Newark, NJ'), { countryCode: 'US', region: 'New Jersey', city: 'Virtual Reality Lab, Newark' });
  assert.deepEqual(placeText('Hollywood, LA'), { countryCode: 'US', region: 'California', city: 'Hollywood' });
  assert.deepEqual(placeText('New Orleans, LA'), { countryCode: 'US', region: 'Louisiana', city: 'New Orleans' });
});

test('/admin/overview/places: demo members, events, projects, jobs, casting calls and screenings by their own place (Super Admin only)', async () => {
  const demo = await person({ name: 'Demo Dee', created: ago(4), extra: { is_demo: 1, location: 'Hoboken, NJ' } });
  const typed = await person({ name: 'Typed Tia', created: ago(4), extra: { location: 'Brooklyn, NY' } });
  await person({ name: 'Gone Gus', created: ago(4), extra: { location: 'Hoboken, NJ', deleted_at: ago(1) } });
  const picked = await person({ name: 'Picked Pat', created: ago(4), extra: { location: 'ignored, CA' } });
  const proj = crypto.randomUUID();
  await w.db.batch([
    w.db.prepare("insert into member_places (profile_id, country_code, region, city, from_list) values (?1, 'US', 'New Jersey', 'Hoboken', 1)").bind(picked.id),
    w.db.prepare("insert into events (id, title, kind, starts_at, location, summary, is_demo) values (?1, 'Meetup', 'meetup', '2027-01-01T00:00:00.000Z', 'Hoboken, NJ', 'y', 1)").bind(crypto.randomUUID()),
    w.db.prepare("insert into events (id, title, kind, starts_at, location, summary, online) values (?1, 'Talk', 'meetup', '2027-01-01T00:00:00.000Z', 'Our Zoom room', 'y', 1)").bind(crypto.randomUUID()),
    w.db.prepare("insert into events (id, title, kind, starts_at, location, summary, trashed_at) values (?1, 'Old', 'meetup', '2027-01-01T00:00:00.000Z', 'Hoboken, NJ', 'y', '2026-01-01')").bind(crypto.randomUUID()),
    w.db.prepare("insert into projects (id, kind, title, stage, summary, status, created_at, location) values (?1, 'challenge', 'Winter Shorts', 'Open', 'A winter shorts challenge.', 'open', '2026-11-01', 'Brooklyn, NY')").bind(proj),
    w.db.prepare("insert into projects (id, kind, title, stage, summary, status, created_at, location) values (?1, 'challenge', 'Nowhere Shorts', 'Open', 'A shorts challenge.', 'open', '2026-11-01', '')").bind(crypto.randomUUID()),
    w.db.prepare("insert into casting_calls (id, project_id, title, role_name, description, created_by, location) values (?1, ?2, 'Lead', 'Lead', 'x', ?3, 'Hoboken, NJ')").bind(crypto.randomUUID(), proj, typed.id),
    w.db.prepare("insert into rough_cut_events (id, title, description, starts_at, place, status, created_by, created_at, updated_at) values (?1, 'Screening night', '', '2027-01-01T00:00:00.000Z', 'Online Screening Room', 'open', ?2, '2026-11-01', '2026-11-01')").bind(crypto.randomUUID(), typed.id),
  ]);
  assert.equal((await get('/admin/overview/places', mod.token)).status, 403);
  const r = await get('/admin/overview/places', admin.token);
  assert.equal(r.status, 200);
  const body = await r.json();
  const hob = body.places.find((p) => p.region === 'New Jersey');
  assert.equal(hob.city, undefined, 'no city text in the answer');
  assert.equal(hob.members, 1, 'the picked place wins over the typed one, and deleted people are left out');
  assert.equal(hob.demoMembers, 1);
  assert.equal(hob.events, 1, 'trashed events are left out');
  assert.equal(hob.castingCalls, 1);
  const bk = body.places.find((p) => p.region === 'New York');
  assert.equal(bk.members, 1);
  assert.equal(bk.projects, 1);
  assert.equal(body.online.events, 1);
  assert.equal(body.online.screenings, 1);
  assert.equal(body.noPlace.projects, 1);
  assert.ok(demo.id);
});
