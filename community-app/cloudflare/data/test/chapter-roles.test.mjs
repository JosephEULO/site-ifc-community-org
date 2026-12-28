// Chapter leadership (migration 0037; switches chapter_roles and chapter_leadership_calls, both off to start; owner, Dec 13,
// 2026). Producer roles with titles from settings; the Chapter Producer is the existing coordinator role; applications
// with the Chapter Leadership Agreement; ONLY the Super Admin approves or declines (403 for coordinators, Chapter
// Producers, Room moderators and other admins); terms with a reminder; 2 per role; one-click step down; leadership calls
// once per threshold. Made-up chapters only (Testlandia), never NYC.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { runChapterRoles } from '../src/modules/chapterRoles.js';

let w, admin, moderator, ana, ben, cy, dee;
let n = 0;
const DAY = 86400e3;
async function person(role = 'member') {
  const id = crypto.randomUUID();
  const token = 'cr' + String(++n).padStart(4, '0') + 'z'.repeat(40);
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, tier, location) values (?1, ?2, ?3, ?4, ?5, ?6, ?7)')
      .bind(id, `cr${n}@example.test`, `Lead Person ${n}`, `crp${n}`, role, 'community', ''),
    w.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 20 * DAY).toISOString()),
  ]);
  return { id, token, name: `Lead Person ${n}` };
}
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const put = (who, path, body = {}) => w.call(path, { method: 'PUT', token: who?.token, body });
const get = (who, path) => w.call(path, { token: who?.token });
const setModule = (id, on) => w.db.prepare('insert into community_modules (id, enabled) values (?1, ?2) on conflict (id) do update set enabled = excluded.enabled').bind(id, on ? 1 : 0).run();
const one = (sql, ...b) => w.db.prepare(sql).bind(...b).first();
const allowAndJoin = async (c, ...people) => {
  for (const p of people) {
    await w.db.prepare('insert or ignore into chapter_access (chapter_id, profile_id, allowed, set_at, set_by) values (?1, ?2, 1, ?3, ?4)').bind(c, p.id, new Date().toISOString(), admin.id).run();
    assert.equal((await post(p, `/chapters/${c}/join`)).body, true);
  }
};
const application = { role: 'events', why: 'I run monthly meetups already.', availability: 'Weeknights', agreed: true };
const queue = async () => (await get(admin, '/admin/chapter-leadership/applications')).body;

let LAND;
before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  admin = await person('super_admin');
  moderator = await person('moderator');
  [ana, ben, cy, dee] = [await person(), await person(), await person(), await person()];
  await setModule('chapters', true);
  const r = await post(admin, '/chapters', { slug: 'testlandia', name: 'Testlandia', area: 'Testlandia', description: '', spaceId: null, timeZone: 'America/New_York', language: 'en', isOpen: true, guestPreview: false });
  LAND = r.body;
  await allowAndJoin(LAND, ana, ben, cy, dee, moderator);
});
after(() => w?.mf.dispose());

test('off to start: the panel and every route answer 404 module_off', async () => {
  assert.equal((await get(ana, `/chapters/${LAND}/leadership`)).body.error, 'module_off');
  assert.equal((await post(ana, `/chapters/${LAND}/leadership/apply`, application)).status, 404);
  await setModule('chapter_roles', true);
});

test('the panel: four roles with their titles from settings, two places each', async () => {
  const p = (await get(ana, `/chapters/${LAND}/leadership`)).body;
  assert.deepEqual(p.roles.map((r) => [r.role, r.title, r.max, r.holders.length]),
    [['chapter', 'Chapter Producer', 2, 0], ['events', 'Events Producer', 2, 0], ['outreach', 'Outreach Producer', 2, 0], ['challenge', 'Challenge Producer', 2, 0]]);
  assert.equal(p.can_apply, true);
});

test('applying needs a note, availability and the agreement; once per role', async () => {
  const r = await post(ana, `/chapters/${LAND}/leadership/apply`, { role: 'events', why: 'x', availability: '', agreed: false });
  assert.deepEqual(r.body.errors, ['Say why you (10 to 600 characters).', 'Say when you’re available (up to 200 characters).', 'Read and accept the Chapter Leadership Agreement.']);
  assert.equal((await post(ana, `/chapters/${LAND}/leadership/apply`, application)).status, 200);
  assert.deepEqual((await post(ana, `/chapters/${LAND}/leadership/apply`, application)).body.errors, ['You’ve already applied. The Super Admin will answer.']);
  const outsider = await person();
  assert.deepEqual((await post(outsider, `/chapters/${LAND}/leadership/apply`, application)).body.errors, ['Join the chapter first.']);
  const a = await one("select agreement, agreed_at from chapter_role_applications where profile_id = ?1", ana.id);
  assert.ok(a.agreement && a.agreed_at, 'the agreement is recorded');
});

test('ONLY the Super Admin approves or declines: a Chapter Producer, a moderator and other admins get 403', async () => {
  // Make Ben the Chapter Producer the normal way: apply, then the Super Admin approves.
  await post(ben, `/chapters/${LAND}/leadership/apply`, { ...application, role: 'chapter' });
  const benApp = (await queue()).find((a) => a.profile_id === ben.id);
  assert.equal((await post(admin, `/admin/chapter-leadership/applications/${benApp.id}/decide`, { approve: true })).body, true);
  assert.ok(await one('select 1 from chapter_coordinators where chapter_id = ?1 and profile_id = ?2', LAND, ben.id), 'the Chapter Producer is the coordinator role');
  const anaApp = (await queue()).find((a) => a.profile_id === ana.id);
  // A Room moderator of the chapter's own Room who isn't a coordinator (the platform's roles are member, moderator and
  // super_admin, so the site moderator stands for "other admin roles").
  const roomMod = await person();
  await w.db.prepare('insert into space_moderators (space_id, profile_id) values (?1, ?2)').bind((await one('select space_id from chapters where id = ?1', LAND)).space_id, roomMod.id).run();
  for (const who of [ben, moderator, roomMod, ana]) {
    assert.equal((await post(who, `/admin/chapter-leadership/applications/${anaApp.id}/decide`, { approve: true })).status, 403, 'refused');
    assert.equal((await get(who, '/admin/chapter-leadership/applications')).status, 403);
    assert.equal((await put(who, '/admin/chapter-leadership/settings', { term_months: 1 })).status, 403);
  }
  assert.equal((await one('select status from chapter_role_applications where id = ?1', anaApp.id)).status, 'pending');
  assert.equal((await post(admin, `/admin/chapter-leadership/applications/${anaApp.id}/decide`, { approve: true })).body, true);
  const line = await one('select actor_id, summary from audit_log where summary = ?1', `Approved ${ana.name} as Events Producer of the Testlandia chapter`);
  assert.equal(line.actor_id, admin.id, 'the audit records the approver');
  const notice = await one("select detail from notifications where profile_id = ?1 and kind = 'chapter_role'", ana.id);
  assert.equal(notice.detail, 'approved:events');
  const term = await one("select started_at, ends_at from chapter_roles where profile_id = ?1 and role = 'events' and ended_at is null", ana.id);
  const months = (Date.parse(term.ends_at) - Date.parse(term.started_at)) / (30.44 * DAY);
  assert.ok(Math.abs(months - 6) < 0.01, 'a six-month term');
});

test('declining is logged with the Super Admin as actor; the applicant hears', async () => {
  await post(cy, `/chapters/${LAND}/leadership/apply`, { ...application, role: 'outreach' });
  const a = (await queue()).find((x) => x.profile_id === cy.id);
  assert.equal((await post(admin, `/admin/chapter-leadership/applications/${a.id}/decide`, { approve: false })).body, true);
  assert.equal((await one('select actor_id from audit_log where summary = ?1', `Declined ${cy.name} as Outreach Producer of the Testlandia chapter`)).actor_id, admin.id);
  assert.equal((await post(admin, `/admin/chapter-leadership/applications/${a.id}/decide`, { approve: true })).body.errors[0], 'That application was already answered.');
});

test('up to 2 per role', async () => {
  for (const who of [cy, dee]) await post(who, `/chapters/${LAND}/leadership/apply`, { ...application });
  const [first, second] = (await queue()).filter((a) => a.status === 'pending' && a.role === 'events');
  assert.equal((await post(admin, `/admin/chapter-leadership/applications/${first.id}/decide`, { approve: true })).body, true);
  assert.deepEqual((await post(admin, `/admin/chapter-leadership/applications/${second.id}/decide`, { approve: true })).body.errors,
    ['Events Producer already has 2 people. Someone has to step down first.']);
});

test('one-click step down; the Chapter Producer stops coordinating', async () => {
  assert.equal((await post(ben, `/chapters/${LAND}/leadership/chapter/step-down`)).body, true);
  assert.equal(await one('select 1 from chapter_coordinators where chapter_id = ?1 and profile_id = ?2', LAND, ben.id), null);
  assert.equal((await one("select ended_reason from chapter_roles where profile_id = ?1 and role = 'chapter'", ben.id)).ended_reason, 'stepped_down');
  assert.deepEqual((await post(ben, `/chapters/${LAND}/leadership/chapter/step-down`)).body.errors, ['You don’t hold this role.']);
});

test('the Super Admin can rename the roles and change the values; others can’t', async () => {
  assert.equal((await put(admin, '/admin/chapter-leadership/settings', { title_events: 'Meetup Producer', call_producer_at: 3, call_others_at: 6 })).body, true);
  assert.equal((await get(ana, `/chapters/${LAND}/leadership`)).body.roles.find((r) => r.role === 'events').title, 'Meetup Producer');
  assert.deepEqual((await put(admin, '/admin/chapter-leadership/settings', { term_months: 99 })).body.errors, ['Terms are 1 to 36 months.']);
  await put(admin, '/admin/chapter-leadership/settings', { title_events: 'Events Producer' });
});

test('leadership calls: one notice per threshold, never again after a dip', async () => {
  // Thresholds are 3 and 6 (set above); the chapter has 5 active members (ana, ben, cy, dee, the moderator).
  const count = async () => (await one("select count(*) as n from notifications where kind = 'chapter_call'")).n;
  assert.equal((await get(ana, `/chapters/${LAND}/leadership`)).body.roles.find((r) => r.role === 'chapter').call, false, 'calls are off');
  await setModule('chapter_leadership_calls', true);
  const p = (await get(ana, `/chapters/${LAND}/leadership`)).body;
  assert.equal(p.roles.find((r) => r.role === 'chapter').call, true, 'no Chapter Producer since Ben stepped down');
  assert.equal(p.roles.find((r) => r.role === 'outreach').call, false, '6 not reached');
  const first = await count();
  assert.equal(first, 5, 'each member once');
  await get(ana, `/chapters/${LAND}/leadership`);
  assert.equal(await count(), first, 'not again');
  // Dip below (members lose their sessions), then come back: still no second notice.
  await w.db.prepare("update sessions set expires_at = '2000-01-01T00:00:00.000Z'").run();
  await get(admin, `/chapters/${LAND}/leadership`);
  await w.db.prepare('update sessions set expires_at = ?1').bind(new Date(Date.now() + 20 * DAY).toISOString()).run();
  await get(ana, `/chapters/${LAND}/leadership`);
  assert.equal(await count(), first);
  // Reaching 6: the other three roles' call, once.
  const eve = await person();
  await allowAndJoin(LAND, eve);
  assert.equal(await count(), first + 6);
  await setModule('chapter_leadership_calls', false);
});

test('the daily job: a reminder before the term ends (once), then the term ends', async () => {
  const at = new Date();
  await w.db.prepare("update chapter_roles set ends_at = ?2 where profile_id = ?1 and role = 'events' and ended_at is null").bind(ana.id, new Date(at.getTime() + 10 * DAY).toISOString()).run();
  await runChapterRoles({ DB: w.db }, at);
  await runChapterRoles({ DB: w.db }, at);
  assert.equal((await one("select count(*) as n from notifications where profile_id = ?1 and kind = 'chapter_role' and detail like 'renew:events:%'", ana.id)).n, 1);
  await runChapterRoles({ DB: w.db }, new Date(at.getTime() + 11 * DAY));
  assert.equal((await one("select ended_reason from chapter_roles where profile_id = ?1 and role = 'events'", ana.id)).ended_reason, 'expired');
});
