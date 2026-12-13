// Part F of chapters (migration 0041; owner, Dec 13, 2026), each feature off to start:
//   the production guide (members suggest, Producers decide, the area only for members), partner venues (the Events
//   Producer and the Super Admin), chapter vs chapter challenges (the chapter frozen at entry, counts only, names only
//   when chosen) and the monthly meetup rhythm (an idempotent daily job; off stops new dates, keeps old ones).
// Made-up chapters only (Testlandia…), never NYC.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { datesBetween, makeMeetups, nthWeekday, remindMeetups, zonedInstant } from '../src/modules/chapterMeetups.js';

let w, admin, events, challengeP, coordinator, ana, ben, outsider;
let n = 0;
const DAY = 86400e3;
async function person({ role = 'member', name, tier = 'community' } = {}) {
  const id = crypto.randomUUID();
  const token = 'pf' + String(++n).padStart(4, '0') + 'k'.repeat(40);
  name ??= `Part Person ${n}`;
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, tier, location) values (?1, ?2, ?3, ?4, ?5, ?6, ?7)')
      .bind(id, `pf${n}@example.test`, name, `pfp${n}`, role, tier, ''),
    w.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)')
      .bind(await sha256Hex(token), id, new Date(Date.now() + 20 * DAY).toISOString()),
  ]);
  return { id, token, name };
}
export const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
export const get = (who, path) => w.call(path, { token: who?.token });
const setModule = (id, on) => w.db.prepare('insert into community_modules (id, enabled) values (?1, ?2) on conflict (id) do update set enabled = excluded.enabled').bind(id, on ? 1 : 0).run();
const one = (sql, ...b) => w.db.prepare(sql).bind(...b).first();
async function chapter(slug, people, { space = false } = {}) {
  const r = await post(admin, '/chapters', { slug, name: slug[0].toUpperCase() + slug.slice(1), area: 'Testland', description: '', spaceId: null, timeZone: 'America/New_York', language: 'en', isOpen: true, guestPreview: false });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  for (const p of people) {
    await w.db.prepare('insert or ignore into chapter_access (chapter_id, profile_id, allowed, set_at, set_by) values (?1, ?2, 1, ?3, ?4)').bind(r.body, p.id, new Date().toISOString(), admin.id).run();
    assert.equal((await post(p, `/chapters/${r.body}/join`)).body, true);
  }
  if (space) {
    const sid = crypto.randomUUID();
    await w.db.batch([
      w.db.prepare("insert into spaces (id, slug, name, description, kind, visibility) values (?1, ?2, ?3, '', 'group', 'public')").bind(sid, `${slug}-room`, `${slug} Room`),
      w.db.prepare('update chapters set space_id = ?2 where id = ?1').bind(r.body, sid),
    ]);
  }
  return r.body;
}
const grant = (c, who, role) => w.db.prepare("insert into chapter_roles (id, chapter_id, profile_id, role, started_at, ends_at) values (?1, ?2, ?3, ?4, ?5, ?6)")
  .bind(crypto.randomUUID(), c, who.id, role, new Date().toISOString(), new Date(Date.now() + 180 * DAY).toISOString()).run();

let c1;
before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  admin = await person({ role: 'super_admin', name: 'Admin Test' });
  events = await person({ name: 'Evie Events' });
  challengeP = await person({ name: 'Chad Challenge' });
  coordinator = await person({ name: 'Cora Coordinator' });
  ana = await person({ name: 'Ana Member' });
  ben = await person({ name: 'Ben Member' });
  outsider = await person({ name: 'Otto Outsider' });
  await setModule('chapters', true);
  await setModule('chapter_roles', true);
  c1 = await chapter('testlandia', [events, challengeP, coordinator, ana, ben], { space: true });
  assert.equal((await post(admin, `/chapters/${c1}/coordinators`, { profileId: coordinator.id })).body, true);
  await grant(c1, events, 'events');
  await grant(c1, challengeP, 'challenge');
});
after(() => w?.mf.dispose());

const entry = { kind: 'permits', name: 'Testlandia Film Office', link: 'https://film.testlandia.example', area: 'Back of the old mill, Elm St', note: 'Ask for Pat.' };

test('production guide: off to start; then members suggest, Producers decide, only approved entries show', async () => {
  assert.equal((await get(ana, `/chapters/${c1}/guide`)).status, 404);
  await setModule('chapter_production_guide', true);
  assert.equal((await post(outsider, `/chapters/${c1}/guide`, entry)).status, 403, 'not a member');
  const id = (await post(ana, `/chapters/${c1}/guide`, entry)).body;
  assert.match(id, /^[0-9a-f-]{36}$/);
  assert.deepEqual((await post(ana, `/chapters/${c1}/guide`, { ...entry, kind: 'pizza' })).body.errors, ['Pick what kind of place it is.']);
  // Pending: the suggester and the deciders see it; another member doesn't.
  assert.deepEqual((await get(ben, `/chapters/${c1}/guide`)).body.entries, []);
  assert.equal((await get(ana, `/chapters/${c1}/guide`)).body.entries[0].status, 'pending');
  const queue = (await get(coordinator, `/chapters/${c1}/guide`)).body;
  assert.equal(queue.can_decide, true);
  assert.equal(queue.entries[0].suggested_by_name, 'Ana Member');
  // A plain member can't decide; any of the chapter's Producers can.
  assert.equal((await post(ben, `/chapters/${c1}/guide/${id}/decide`, { approve: true })).status, 403);
  assert.equal((await post(events, `/chapters/${c1}/guide/${id}/decide`, { approve: true })).body, true);
  assert.deepEqual((await post(admin, `/chapters/${c1}/guide/${id}/decide`, { approve: false })).body.errors, ['That entry was already answered.']);
  assert.equal((await get(ben, `/chapters/${c1}/guide`)).body.entries[0].name, 'Testlandia Film Office');
  // A declined one never shows.
  const no = (await post(ben, `/chapters/${c1}/guide`, { ...entry, name: 'Nope Rentals', kind: 'gear' })).body;
  assert.equal((await post(admin, `/chapters/${c1}/guide/${no}/decide`, { approve: false })).body, true);
  assert.deepEqual((await get(ben, `/chapters/${c1}/guide`)).body.entries.map((e) => e.name), ['Testlandia Film Office']);
  // The audit names who decided.
  assert.ok(await one("select 1 from audit_log where actor_id = ?1 and summary like 'Approved Testlandia Film Office%'", events.id));
});

test('production guide: the area shows only to signed-in members of the chapter', async () => {
  const shown = async (who) => (await get(who, `/chapters/${c1}/guide`)).body.entries.find((e) => e.name === 'Testlandia Film Office');
  assert.equal((await shown(ana)).area, entry.area);
  assert.equal((await shown(outsider)).area, null, 'signed in, not a member');
  assert.equal((await shown(null)).area, null, 'a visitor');
  assert.equal((await shown(admin)).area, entry.area);
  // Leaving the chapter hides it again.
  assert.equal((await post(ben, `/chapters/${c1}/leave`)).status, 200);
  assert.equal((await shown(ben)).area, null);
  await post(ben, `/chapters/${c1}/join`);
});

test('partner venues: the Events Producer and the Super Admin keep them; others get 403', async () => {
  assert.equal((await get(ana, `/chapters/${c1}/venues`)).status, 404, 'off to start');
  await setModule('chapter_venues', true);
  const card = { name: 'The Testlandia Mill', address: '1 Elm St, Testlandia', kind: 'Bar', notes: 'Back room seats 40.', contactLink: 'mailto:mill@example.test' };
  for (const who of [ana, coordinator, challengeP]) assert.equal((await post(who, `/chapters/${c1}/venues`, card)).status, 403, who.name);
  const id = (await post(events, `/chapters/${c1}/venues`, card)).body;
  assert.equal((await post(admin, `/chapters/${c1}/venues`, { ...card, id, notes: 'Back room seats 45.' })).body, id);
  assert.deepEqual((await post(events, `/chapters/${c1}/venues`, { ...card, contactLink: 'javascript:alert(1)' })).body.errors, ['A contact link starts with https:// or mailto:']);
  const seen = (await get(outsider, `/chapters/${c1}/venues`)).body;
  assert.deepEqual([seen.can_edit, seen.venues[0].notes], [false, 'Back room seats 45.']);
  assert.equal((await get(events, `/chapters/${c1}/venues`)).body.can_edit, true);
  // The event form in the chapter's Room offers them to their keepers only.
  const room = (await one('select space_id from chapters where id = ?1', c1)).space_id;
  assert.equal((await get(events, `/spaces/${room}/chapter-venues`)).body[0].name, 'The Testlandia Mill');
  assert.deepEqual((await get(ana, `/spaces/${room}/chapter-venues`)).body, []);
  // An ended Events Producer term, or chapter leadership off, takes it away.
  await setModule('chapter_roles', false);
  assert.equal((await post(events, `/chapters/${c1}/venues`, card)).status, 403);
  await setModule('chapter_roles', true);
  assert.equal((await post(ana, `/chapters/${c1}/venues/${id}/remove`)).status, 403);
  assert.equal((await post(admin, `/chapters/${c1}/venues/${id}/remove`)).body, true);
});

test('chapter vs chapter: the chapter is frozen at entry; the board shows chapters and counts, names only when chosen', async () => {
  await setModule('challenges', true);
  const c2 = await chapter('testburg', [ana]);
  await w.db.batch([
    w.db.prepare("insert into chapter_areas (id, chapter_id, country_code, region, city) values (?1, ?2, 'US', 'Test State', 'Testburg')").bind(crypto.randomUUID(), c2),
    w.db.prepare("insert into member_places (profile_id, country_code, region, city) values (?1, 'US', 'Test State', 'Testburg')").bind(ana.id),
  ]);
  const ch = crypto.randomUUID();
  const t = (d) => new Date(Date.now() + d * DAY).toISOString();
  await w.db.prepare(`insert into challenges (id, slug, title, kind, summary, kickoff_at, production_starts_at, production_ends_at, deadline_at)
    values (?1, 'test-vs', 'Testlandia Cup', 'weekly', 'A test challenge.', ?2, ?2, ?3, ?3)`).bind(ch, t(-1), t(5)).run();
  const enter = (who, extra = {}) => post(who, `/challenges/${ch}/entry`, { title: `${who.name}’s film`, filmUrl: 'https://video.example/x', rightsConfirmed: true, ...extra });
  const chapterOf = async (who) => (await one('select chapter_id from challenge_entries where challenge_id = ?1 and entrant_id = ?2', ch, who.id)).chapter_id;

  // Off, or not marked inter-chapter: entries count toward no chapter.
  assert.equal((await enter(ben)).status, 200);
  assert.equal(await chapterOf(ben), null);
  assert.equal((await get(ben, `/challenges/${ch}/chapter-board`)).status, 404, 'off to start');
  await setModule('chapter_challenges_vs', true);
  assert.equal((await post(challengeP, `/challenges/${ch}/inter-chapter`, { on: true })).status, 403, 'the Super Admin only');
  assert.equal((await post(admin, `/challenges/${ch}/inter-chapter`, { on: true })).body, true);
  assert.equal((await get(null, '/challenges')).body.find((x) => x.id === ch).inter_chapter, true);

  // Ana joined Testlandia first, but Testburg covers her place: it counts for Testburg. Ben's only chapter is Testlandia.
  assert.equal((await enter(ana)).status, 200);
  assert.equal(await chapterOf(ana), c2);
  assert.equal((await enter(ben, { showOnChapterBoard: true })).status, 200);
  assert.equal(await chapterOf(ben), c1);
  // Frozen: leaving the chapter (or editing the entry) doesn't move it.
  assert.equal((await post(ana, `/chapters/${c2}/leave`)).status, 200);
  assert.equal((await enter(ana, { logline: 'Edited.' })).status, 200);
  assert.equal(await chapterOf(ana), c2);

  const board = (await get(null, `/challenges/${ch}/chapter-board`)).body;
  assert.deepEqual(board.map((r) => [r.chapter_name, r.entries, r.shown_names]).sort(), [['Testburg', 1, []], ['Testlandia', 1, ['Ben Member']]]);
  assert.ok(!JSON.stringify(board).includes('Ana'), 'no names unless chosen');
  // Ana chooses to show hers.
  const anaEntry = (await one('select id from challenge_entries where challenge_id = ?1 and entrant_id = ?2', ch, ana.id)).id;
  assert.equal((await post(ben, `/challenges/entries/${anaEntry}/board`, { show: true })).status, 400, 'only the entrant');
  assert.equal((await post(ana, `/challenges/entries/${anaEntry}/board`, { show: true })).body, true);
  assert.deepEqual((await get(null, `/challenges/${ch}/chapter-board`)).body.find((r) => r.chapter_id === c2).shown_names, ['Ana Member']);
  // Editing the entry without the box keeps her choice; unticking it hides her name again.
  assert.equal((await enter(ana, { logline: 'Edited again.' })).status, 200);
  assert.deepEqual((await get(null, `/challenges/${ch}/chapter-board`)).body.find((r) => r.chapter_id === c2).shown_names, ['Ana Member']);
  assert.equal((await enter(ana, { showOnChapterBoard: false })).status, 200);
  assert.deepEqual((await get(null, `/challenges/${ch}/chapter-board`)).body.find((r) => r.chapter_id === c2).shown_names, []);
});

test('chapter vs chapter: the chapter’s Challenge Producer (or the Super Admin) takes an entry out of the count', async () => {
  const ch = (await one("select id from challenges where slug = 'test-vs'")).id;
  const benEntry = (await one('select id from challenge_entries where challenge_id = ?1 and entrant_id = ?2', ch, ben.id)).id;
  const anaEntry = (await one('select id from challenge_entries where challenge_id = ?1 and entrant_id = ?2', ch, ana.id)).id;
  assert.equal((await post(ben, `/challenges/entries/${benEntry}/chapter-count`, { counted: false })).status, 403, 'a plain member');
  assert.equal((await post(events, `/challenges/entries/${benEntry}/chapter-count`, { counted: false })).status, 403, 'another Producer role');
  assert.equal((await post(challengeP, `/challenges/entries/${anaEntry}/chapter-count`, { counted: false })).status, 403, 'another chapter’s entry');
  assert.equal((await get(challengeP, `/chapters/${c1}/challenge-entries`)).body[0].entrant_name, 'Ben Member');
  assert.equal((await get(ben, `/chapters/${c1}/challenge-entries`)).status, 403);
  assert.equal((await post(challengeP, `/challenges/entries/${benEntry}/chapter-count`, { counted: false })).body, true);
  assert.deepEqual((await get(null, `/challenges/${ch}/chapter-board`)).body.map((r) => r.chapter_name), ['Testburg']);
  assert.equal((await post(admin, `/challenges/entries/${benEntry}/chapter-count`, { counted: true })).body, true);
  assert.equal((await get(null, `/challenges/${ch}/chapter-board`)).body.length, 2);
});

test('meetup dates: the nth or last weekday, in the chapter’s time zone across daylight saving', () => {
  assert.equal(nthWeekday(2027, 1, 1, 4), '2027-01-07', 'first Thursday');
  assert.equal(nthWeekday(2027, 1, -1, 5), '2027-01-29', 'last Friday');
  assert.equal(nthWeekday(2027, 2, 4, 0), '2027-02-28', 'fourth Sunday');
  assert.deepEqual(datesBetween({ week: 1, weekday: 4 }, '2027-01-05'), ['2027-01-07', '2027-02-04']);
  assert.equal(zonedInstant('2027-01-07', '19:00', 'America/New_York').toISOString(), '2027-01-08T00:00:00.000Z', 'EST');
  assert.equal(zonedInstant('2027-03-18', '19:00', 'America/New_York').toISOString(), '2027-03-18T23:00:00.000Z', 'EDT');
  assert.equal(zonedInstant('2027-07-01', '20:30', 'Europe/London').toISOString(), '2027-07-01T19:30:00.000Z', 'BST');
});

test('meetup rhythm: off to start; the Events Producer or the Super Admin sets it; others get 403', async () => {
  assert.equal((await get(ana, `/chapters/${c1}/meetup`)).status, 404);
  assert.equal(await makeMeetups({ DB: w.db }, new Date('2027-01-05T12:00:00Z')), 0, 'off: makes nothing');
  await setModule('chapter_meetup_rhythm', true);
  const venue = (await post(admin, `/chapters/${c1}/venues`, { name: 'The Testlandia Mill', address: '1 Elm St' })).body;
  const rule = { week: 1, weekday: 4, time: '19:00', title: 'Testlandia First Thursday', venueId: venue };
  for (const who of [ana, coordinator, challengeP]) assert.equal((await post(who, `/chapters/${c1}/meetup`, rule)).status, 403, who.name);
  assert.deepEqual((await post(events, `/chapters/${c1}/meetup`, { ...rule, time: '25:00' })).body.errors, ['Pick a start time.']);
  assert.equal((await post(events, `/chapters/${c1}/meetup`, rule)).body, true);
  const got = (await get(ana, `/chapters/${c1}/meetup`)).body;
  assert.deepEqual([got.rule.location, got.can_edit, got.has_room], ['The Testlandia Mill, 1 Elm St', false, true]);
  assert.equal((await get(events, `/chapters/${c1}/meetup`)).body.can_edit, true);
});

test('meetup rhythm: the daily job makes ordinary events ahead, never two for the same date, even when run at once', async () => {
  const env = { DB: w.db };
  assert.equal(await makeMeetups(env, new Date('2027-01-05T12:00:00Z')), 2);
  assert.equal(await makeMeetups(env, new Date('2027-01-05T12:00:00Z')), 0, 'the same day again');
  assert.equal(await makeMeetups(env, new Date('2027-01-06T12:00:00Z')), 0, 'the next day');
  const evs = (await w.db.prepare("select e.* from events e join chapter_meetup_occurrences o on o.event_id = e.id where o.chapter_id = ?1 order by e.starts_at").bind(c1).all()).results;
  assert.deepEqual(evs.map((e) => [e.starts_at, e.kind, e.approval, e.status]), [
    ['2027-01-08T00:00:00.000Z', 'meetup', 'approved', 'scheduled'], ['2027-02-05T00:00:00.000Z', 'meetup', 'approved', 'scheduled']]);
  assert.equal(evs[0].space_id, (await one('select space_id from chapters where id = ?1', c1)).space_id, 'in the chapter’s Room');
  assert.equal(evs[0].location, 'The Testlandia Mill, 1 Elm St');
  // Two runs at the same moment: March's date is made once.
  const at = new Date('2027-02-10T12:00:00Z');
  const made = await Promise.all([makeMeetups(env, at), makeMeetups(env, at), makeMeetups(env, at)]);
  assert.equal(made.reduce((a, b) => a + b, 0), 1);
  assert.equal((await one("select count(*) as n from events where title = 'Testlandia First Thursday'")).n, 3);
  assert.equal((await one('select count(*) as n from chapter_meetup_occurrences where chapter_id = ?1', c1)).n, 3);
});

test('meetup rhythm: one reminder to members going, about a day before', async () => {
  const env = { DB: w.db };
  const jan = (await one("select event_id from chapter_meetup_occurrences where chapter_id = ?1 and occurs_on = '2027-01-07'", c1)).event_id;
  await w.db.batch([
    w.db.prepare("insert into event_rsvps (event_id, profile_id, status) values (?1, ?2, 'going')").bind(jan, ana.id),
    w.db.prepare("insert into event_rsvps (event_id, profile_id, status) values (?1, ?2, 'interested')").bind(jan, ben.id),
  ]);
  assert.equal(await remindMeetups(env, new Date('2027-01-05T12:00:00Z')), 0, 'too early');
  const at = new Date('2027-01-07T09:00:00Z');
  const sent = await Promise.all([remindMeetups(env, at), remindMeetups(env, at)]);
  assert.equal(sent.reduce((a, b) => a + b, 0), 1, 'once, even when run twice at once');
  const notes = (await w.db.prepare("select profile_id, link from notifications where kind = 'chapter_meetup'").all()).results;
  assert.deepEqual(notes, [{ profile_id: ana.id, link: `/events/${jan}` }], 'going only, not interested');
  assert.equal((await get(ana, `/chapters/${c1}/meetup`)).status, 200);
});

test('meetup rhythm: off stops new dates and reminders, and leaves the events already made', async () => {
  await setModule('chapter_meetup_rhythm', false);
  assert.equal(await makeMeetups({ DB: w.db }, new Date('2027-03-10T12:00:00Z')), 0);
  assert.equal(await remindMeetups({ DB: w.db }, new Date('2027-02-04T09:00:00Z')), 0);
  assert.equal((await one("select count(*) as n from events where title = 'Testlandia First Thursday' and trashed_at is null and status = 'scheduled'")).n, 3);
  // Back on: removing the rule stops new dates too; made events stay.
  await setModule('chapter_meetup_rhythm', true);
  assert.equal((await post(admin, `/chapters/${c1}/meetup/remove`)).body, true);
  assert.equal(await makeMeetups({ DB: w.db }, new Date('2027-03-10T12:00:00Z')), 0);
  assert.equal((await one("select count(*) as n from events where title = 'Testlandia First Thursday'")).n, 3);
});
