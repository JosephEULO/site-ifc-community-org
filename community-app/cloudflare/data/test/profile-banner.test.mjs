// Profile banner v2 (migrations/0038_profile_banner.sql, src/modules/profileBanner.js): only the owner sets how their
// banner and picture sit, every value is clamped into its range, the profile page carries the look with defaults, and
// the featured badge is one the member really shows. Made-up people only; no real member data.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { clampLook, lookJson, LOOK_DEFAULTS } from '../src/modules/profileBanner.js';

let w; let n = 0;
let ana; let ben; let boss;
async function person({ name, handle, role = 'member' }) {
  const id = crypto.randomUUID();
  const token = 'pb' + String(++n).padStart(4, '0') + 'b'.repeat(40);
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role) values (?1, ?2, ?3, ?4, ?5)').bind(id, `${handle}@example.test`, name, handle, role),
    w.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return { id, token, handle };
}
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const get = (who, path) => w.call(path, { token: who?.token });
const one = (sql, ...b) => w.db.prepare(sql).bind(...b).first();

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789', APP_ORIGIN: 'https://community.example' } });
  ana = await person({ name: 'Ana Testa', handle: 'pbana' });
  ben = await person({ name: 'Ben Sample', handle: 'pbben' });
  boss = await person({ name: 'Sam Admin', handle: 'pbboss', role: 'super_admin' });
});
after(() => w?.mf.dispose());

test('clampLook rounds and clamps; null is the default; anything else is refused', () => {
  assert.equal(clampLook(300, 100, 250), 250);
  assert.equal(clampLook(-5, 0, 100), 0);
  assert.equal(clampLook(33.6, 0, 100), 34);
  assert.equal(clampLook('140', 100, 250), 140);
  assert.equal(clampLook(null, 0, 100), null);
  for (const bad of [NaN, Infinity, 'wide', '', true, {}, []]) assert.equal(clampLook(bad, 0, 100), undefined, String(bad));
  assert.deepEqual(lookJson({}), { banner: { ...LOOK_DEFAULTS.banner }, picture: { ...LOOK_DEFAULTS.picture } });
  assert.deepEqual(LOOK_DEFAULTS, { banner: { zoom: 100, x: 50, y: 30, overlay: 100 }, picture: { zoom: 100, x: 50, y: 50 } });
});

test('the owner saves a look; every value is clamped into its range and stored', async () => {
  const r = await post(ana, '/profile/banner-look', { banner: { zoom: 999, x: -20, y: 61.4, overlay: 140 }, picture: { zoom: 50, x: 100, y: 12 } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.look, { banner: { zoom: 250, x: 0, y: 61, overlay: 100 }, picture: { zoom: 100, x: 100, y: 12 } });
  const row = await one('select banner_zoom, banner_x, banner_y, banner_overlay, picture_zoom, picture_x, picture_y from profiles where id = ?1', ana.id);
  assert.deepEqual({ ...row }, { banner_zoom: 250, banner_x: 0, banner_y: 61, banner_overlay: 100, picture_zoom: 100, picture_x: 100, picture_y: 12 });
  // A part left out keeps its values; one value changes only that value.
  await post(ana, '/profile/banner-look', { banner: { overlay: 40 } });
  assert.equal((await one('select banner_overlay, banner_zoom, picture_y from profiles where id = ?1', ana.id)).banner_overlay, 40);
  assert.equal((await one('select banner_zoom from profiles where id = ?1', ana.id)).banner_zoom, 250);
});

test('refused: not a number, someone else’s profile (a member), a visitor; the Super Admin may, logged (SA-001)', async () => {
  const bad = await post(ana, '/profile/banner-look', { banner: { zoom: 'huge' } });
  assert.equal(bad.status, 400);
  assert.deepEqual(bad.body.errors, ['Zoom, position and overlay are numbers.']);
  assert.equal((await post(ana, '/profile/banner-look', { banner: [1, 2] })).status, 400);
  const other = await post(ben, '/profile/banner-look', { member: ana.id, banner: { zoom: 120 } });
  assert.equal(other.status, 403);
  assert.deepEqual(other.body.errors, ['Only the member can change how their banner looks.']);
  assert.equal((await one('select picture_x from profiles where id = ?1', ana.id)).picture_x, 100, 'nothing changed');
  // SA-001 (owner, Dec 22, 2026): the Super Admin edits everything, with an audit line.
  assert.equal((await post(boss, '/profile/banner-look', { member: ana.id, picture: { x: 1 } })).status, 200);
  assert.equal((await one('select picture_x from profiles where id = ?1', ana.id)).picture_x, 1, 'the Super Admin changed it');
  const line = await one("select summary, target_id, action from audit_log where target_id = ?1 and summary like 'Changed how%banner looks'", ana.id);
  assert.ok(line, 'an audit line was written');
  assert.equal(line.action, 'profile_edit');
  await post(ana, '/profile/banner-look', { picture: { x: 100 } });
  assert.equal((await post(null, '/profile/banner-look', { banner: { zoom: 120 } })).status, 401);
});

test('null puts the defaults back', async () => {
  const r = await post(ana, '/profile/banner-look', { banner: null, picture: null });
  assert.deepEqual(r.body.look, { banner: { zoom: 100, x: 50, y: 30, overlay: 100 }, picture: { zoom: 100, x: 50, y: 50 } });
  const row = await one('select banner_zoom, banner_overlay, picture_zoom from profiles where id = ?1', ana.id);
  assert.deepEqual({ ...row }, { banner_zoom: null, banner_overlay: null, picture_zoom: null });
});

test('the profile page carries the look (defaults for nulls) to members, and not to a visitor of a members-only profile', async () => {
  await post(ben, '/profile/banner-look', { banner: { zoom: 130, overlay: 60 } });
  const page = await get(ana, `/profile-page/${ben.handle}`);
  assert.equal(page.body.full, true);
  assert.deepEqual(page.body.profile.banner_look, { banner: { zoom: 130, x: 50, y: 30, overlay: 60 }, picture: { zoom: 100, x: 50, y: 50 } });
  assert.deepEqual(page.body.profile.banner_badges, { featured: null, all: [] });
  const visitor = await get(null, `/profile-page/${ben.handle}`);
  assert.equal(visitor.body.full, false);
  assert.equal(visitor.body.profile.banner_look, undefined);
});

test('featured badge: only one the member shows (Ambassador while they are one, or a pinned badge); a lost one falls back', async () => {
  const refused = await post(ana, '/profile/banner-look', { featuredBadge: 'ambassador' });
  assert.deepEqual(refused.body.errors, ['Feature a badge you have and show on your profile.']);
  assert.equal((await post(ana, '/profile/banner-look', { featuredBadge: 'not_a_badge' })).status, 400);
  await w.db.prepare('insert into ambassadors (profile_id, added_by) values (?1, ?2)').bind(ana.id, boss.id).run();
  // Badges switch on; an earned but unpinned badge can't be featured, a pinned one can.
  await w.db.prepare("insert into community_modules (id, enabled) values ('badges', 1) on conflict (id) do update set enabled = 1").run();
  await w.db.prepare("insert into member_badges (profile_id, badge, earned_at, pinned) values (?1, 'first_post', '2026-12-01T00:00:00.000Z', 0)").bind(ana.id).run();
  assert.equal((await post(ana, '/profile/banner-look', { featuredBadge: 'first_post' })).status, 400, 'not pinned: private');
  await w.db.prepare("update member_badges set pinned = 1 where profile_id = ?1 and badge = 'first_post'").bind(ana.id).run();
  const ok = await post(ana, '/profile/banner-look', { featuredBadge: 'first_post' });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.deepEqual(ok.body.badges, { featured: 'first_post', all: ['ambassador', 'first_post'] });
  // Unpinned later: the banner falls back to the first one it may show.
  await w.db.prepare("update member_badges set pinned = 0 where profile_id = ?1 and badge = 'first_post'").bind(ana.id).run();
  const page = await get(ben, `/profile-page/${ana.handle}`);
  assert.deepEqual(page.body.profile.banner_badges, { featured: 'ambassador', all: ['ambassador'] });
  // null clears the choice.
  await post(ana, '/profile/banner-look', { featuredBadge: null });
  assert.equal((await one('select featured_badge from profiles where id = ?1', ana.id)).featured_badge, null);
});

test('the migration’s checks hold the same ranges, so nothing out of range can be stored', async () => {
  await assert.rejects(w.db.prepare('update profiles set banner_zoom = 251 where id = ?1').bind(ana.id).run());
  await assert.rejects(w.db.prepare('update profiles set picture_y = -1 where id = ?1').bind(ana.id).run());
  await assert.rejects(w.db.prepare("update profiles set featured_badge = '' where id = ?1").bind(ana.id).run());
});

test('title: optional, trimmed, up to 40 characters, saved with Edit profile; kept when a save leaves it out', async () => {
  await w.db.batch([
    w.db.prepare("insert or ignore into role_categories (id, label, sort_order) values ('pb-filmmaker', 'Filmmaker', 1)"),
    w.db.prepare(`insert or ignore into roles (id, label, category_id, department_id, aliases, display_labels, portfolio_sections, active)
      values ('pb-director', 'Director', 'pb-filmmaker', null, '[]', '[]', '[]', 1)`),
  ]);
  const base = { displayName: 'Ben Sample', handle: ben.handle, pronouns: '', location: 'Testville, Testlandia', bio: '', openToCollaborate: true,
    links: [], portfolio: {}, roles: [{ roleId: 'pb-director', rank: 1 }] };
  const saved = await post(ben, '/profile/save', { member: ben.id, profile: { ...base, title: '  Founder & Community Dir  ' } });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal((await one('select title from profiles where id = ?1', ben.id)).title, 'Founder & Community Dir');
  assert.equal((await get(ana, `/profile-page/${ben.handle}`)).body.profile.title, 'Founder & Community Dir');
  // A save without a title (an older screen) keeps it.
  assert.equal((await post(ben, '/profile/save', { member: ben.id, profile: base })).status, 200);
  assert.equal((await one('select title from profiles where id = ?1', ben.id)).title, 'Founder & Community Dir');
  // 40 characters is fine; 41 is refused; empty clears it.
  assert.equal((await post(ben, '/profile/save', { member: ben.id, profile: { ...base, title: 'x'.repeat(40) } })).status, 200);
  const long = await post(ben, '/profile/save', { member: ben.id, profile: { ...base, title: 'y'.repeat(41) } });
  assert.equal(long.status, 400);
  assert.deepEqual(long.body.errors, ['Keep your title to 40 characters or fewer.']);
  assert.equal((await one('select title from profiles where id = ?1', ben.id)).title, 'x'.repeat(40));
  assert.equal((await post(ben, '/profile/save', { member: ben.id, profile: { ...base, title: '   ' } })).status, 200);
  assert.equal((await one('select title from profiles where id = ?1', ben.id)).title, null);
  assert.equal((await post(ben, '/profile/save', { member: ben.id, profile: { ...base, title: 7 } })).status, 400);
  await assert.rejects(w.db.prepare('update profiles set title = ?2 where id = ?1').bind(ben.id, 'z'.repeat(41)).run(), 'the column check holds too');
});

// Member since (migrations/0042_member_since.sql): the Super Admin only, range checked, audited, shown on the profile.
test('member since: the Super Admin sets it for someone else, audited; the profile page carries it', async () => {
  const r = await post(boss, '/profile/member-since', { member: ana.id, year: 2011 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.memberSinceYear, 2011);
  assert.equal((await one('select member_since_year from profiles where id = ?1', ana.id)).member_since_year, 2011);
  const a = await one(`select actor_id, target_id, before, after from audit_log where target_id = ?1 and summary like '%member-since%' order by id desc limit 1`, ana.id);
  assert.equal(a.actor_id, boss.id);
  assert.deepEqual(JSON.parse(a.before), { member_since_year: null });
  assert.deepEqual(JSON.parse(a.after), { member_since_year: 2011 });
  assert.equal((await get(ben, `/profile-page/${ana.handle}`)).body.profile.member_since_year, 2011);
  // Clearing it puts the join year back.
  const c = await post(boss, '/profile/member-since', { member: ana.id, year: null });
  assert.equal(c.status, 200);
  assert.equal((await one('select member_since_year from profiles where id = ?1', ana.id)).member_since_year, null);
});

test('member since: members cannot change it, not even their own (403); signed-out visitors cannot either', async () => {
  const self = await post(ana, '/profile/member-since', { member: ana.id, year: 2005 });
  assert.equal(self.status, 403);
  const other = await post(ana, '/profile/member-since', { member: ben.id, year: 2005 });
  assert.equal(other.status, 403);
  const visitor = await post(null, '/profile/member-since', { member: ana.id, year: 2005 });
  assert.ok([401, 403].includes(visitor.status), String(visitor.status));
  assert.equal((await one('select member_since_year from profiles where id = ?1', ana.id)).member_since_year, null);
});

test('member since: the year is a whole number from 2000 to this year', async () => {
  const thisYear = new Date().getUTCFullYear();
  for (const bad of [1999, thisYear + 1, 2010.5, '2010', true, {}]) {
    const r = await post(boss, '/profile/member-since', { member: ben.id, year: bad });
    assert.equal(r.status, 400, `${JSON.stringify(bad)}: ${r.status}`);
  }
  assert.equal((await post(boss, '/profile/member-since', { member: ben.id })).status, 400);
  assert.equal((await post(boss, '/profile/member-since', { year: 2010 })).status, 400);
  for (const ok of [2000, thisYear]) assert.equal((await post(boss, '/profile/member-since', { member: ben.id, year: ok })).status, 200, String(ok));
  // The database refuses a year before 2000 even if something skipped the service's check.
  await assert.rejects(w.db.prepare('update profiles set member_since_year = 1990 where id = ?1').bind(ben.id).run());
});
