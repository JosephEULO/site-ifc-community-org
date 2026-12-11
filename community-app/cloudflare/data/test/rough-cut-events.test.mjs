// Rough Cuts Events (Joey, Nov 28, 2026): a Super Admin makes an event, members send one of their Rough Cuts shared with
// feedback (Insight), the Super Admin approves or declines, approved films make the lineup in the order set. Members can
// withdraw. Behind the rough_cut_events switch, which starts off.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { dropOldCover } from '../src/modules/roughCutEvents.js';

let w;
let n = 0;
const VIMEO = 'https://vimeo.com/76979871';

async function person({ name = 'Test Person', handle, role = 'member', tier = 'community' } = {}) {
  const id = crypto.randomUUID();
  const token = 'tok' + String(++n).padStart(4, '0') + 'b'.repeat(40);
  handle ??= 'rce' + n;
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, tier, location) values (?1, ?2, ?3, ?4, ?5, ?6, ?7)').bind(id, `${handle}@example.test`, name, handle, role, tier, ''),
    w.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return { id, token, handle };
}
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const get = (who, path) => w.call(path, { token: who?.token });
const setModule = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?1, ?2)').bind(id, on ? 1 : 0).run();
const days = (d) => new Date(Date.now() + d * 86400e3).toISOString();
const insightFilm = (over = {}) => ({
  title: 'Paper Moon', logline: 'Two sisters rebuild their late father’s cinema.', videoUrl: VIMEO, runtimeMinutes: 12, credits: '', audience: 'members',
  consentRights: true, consentPeople: true, genre: 'Drama', format: 'Short', stage: 'Rough cut', director: 'Ana Reyes', statement: '', versionLabel: 'V1',
  opensAt: null, closesAt: null, categories: [{ key: 'story', rating: true }, { key: 'pacing', rating: false }],
  questions: [{ categoryKey: null, text: 'Did the ending land?' }], ...over,
});
const event = (over = {}) => ({ title: 'Rough Cuts Night: Winter Shorts', description: 'Shorts in the edit.', startsAt: days(14), place: 'Online',
  submissionsCloseAt: days(7), slots: 2, maxMinutes: 15, coverUrl: '', status: 'open', ...over });
const notices = async (who) => (await w.db.prepare("select link, detail from notifications where profile_id = ?1 and kind = 'rough_cut_event' order by id").bind(who.id).all()).results;

let admin; let mod; let ana; let ben; let cy; let dee;
let ev; let anaFilm; let benFilm; let cyFilm; let deeFilm; let plainFilm;

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  admin = await person({ name: 'Sue Admin', handle: 'sueadm', role: 'super_admin' });
  mod = await person({ name: 'Mo Mod', handle: 'momo', role: 'moderator' });
  ana = await person({ name: 'Ana Reyes', handle: 'anar', tier: 'filmmaker' });
  ben = await person({ name: 'Ben Okafor', handle: 'beno', tier: 'filmmaker' });
  cy = await person({ name: 'Cy Lee', handle: 'cylee', tier: 'filmmaker' });
  dee = await person({ name: 'Dee Park', handle: 'deep', tier: 'filmmaker' });
  anaFilm = (await post(ana, '/insight-films', insightFilm())).body;
  benFilm = (await post(ben, '/insight-films', insightFilm({ title: 'Night Clerk' }))).body;
  cyFilm = (await post(cy, '/insight-films', insightFilm({ title: 'Tidewater' }))).body;
  deeFilm = (await post(dee, '/insight-films', insightFilm({ title: 'Ninety Days', runtimeMinutes: 22 }))).body;
  plainFilm = (await post(ana, '/films', { kind: 'rough_cut', title: 'Plain Cut', logline: 'A rough cut without the feedback form.', videoUrl: VIMEO,
    consentRights: true, consentPeople: true, audience: 'members' })).body;
});
after(() => w?.mf.dispose());

test('the switch starts off: members see no events and cannot send films; the Super Admin can set one up', async () => {
  assert.equal((await w.db.prepare("select enabled from community_modules where id = 'rough_cut_events'").first()).enabled, 0);
  const made = await post(admin, '/rough-cut-events', event());
  assert.equal(made.status, 200);
  ev = made.body;
  assert.deepEqual((await get(ana, '/rough-cut-events')).body, []);
  assert.equal((await get(ana, `/rough-cut-events/${ev}`)).body, null);
  assert.deepEqual((await post(ana, `/rough-cut-events/${ev}/entries`, { filmId: anaFilm })).body.errors, ['Rough Cuts events are switched off right now.']);
  assert.equal((await get(admin, '/rough-cut-events')).body.length, 1);
});

test('only the Super Admin makes and changes events; the form is checked', async () => {
  assert.equal((await post(mod, '/rough-cut-events', event())).status, 403);
  assert.equal((await post(ana, `/rough-cut-events/${ev}/edit`, { title: 'Mine now' })).status, 403);
  const bad = await post(admin, '/rough-cut-events', event({ title: 'x', startsAt: '', slots: 0, coverUrl: 'http://x', submissionsCloseAt: days(30) }));
  assert.deepEqual(bad.body.errors, ['Give the event a name (3 to 120 characters).', 'Pick the date and time the event starts.', 'The lineup holds 1 to 50 films.', 'Use an https link for the cover image.']);
  const late = await post(admin, '/rough-cut-events', event({ submissionsCloseAt: days(30) }));
  assert.deepEqual(late.body.errors, ['Submissions have to close before the event starts.']);
  const draft = (await post(admin, '/rough-cut-events', event({ title: 'January Features', status: 'draft' }))).body;
  await setModule('rough_cut_events', true);
  const seen = (await get(ana, '/rough-cut-events')).body;
  assert.deepEqual(seen.map((e) => e.id), [ev], 'drafts stay with the Super Admin');
  assert.equal((await get(ana, `/rough-cut-events/${draft}`)).body, null);
  assert.equal(seen[0].accepting, true);
  assert.equal('waiting_count' in seen[0], false);
});

test('a member sends only their own Rough Cut shared with feedback, once, within the length limit', async () => {
  assert.deepEqual((await post(ana, `/rough-cut-events/${ev}/entries`, { filmId: plainFilm })).body.errors, ['Send one of your own Rough Cuts shared with feedback.']);
  assert.deepEqual((await post(ana, `/rough-cut-events/${ev}/entries`, { filmId: benFilm })).body.errors, ['Send one of your own Rough Cuts shared with feedback.']);
  assert.deepEqual((await post(dee, `/rough-cut-events/${ev}/entries`, { filmId: deeFilm })).body.errors, ['This event takes films up to 15 minutes.']);
  await w.db.prepare('update films set runtime_minutes = null where id = ?1').bind(deeFilm).run();
  assert.deepEqual((await post(dee, `/rough-cut-events/${ev}/entries`, { filmId: deeFilm })).body.errors,
    ["Add your film's runtime first. This event takes films up to 15 minutes."], 'a limit needs the runtime (code check L1)');
  await w.db.prepare('update films set runtime_minutes = 22 where id = ?1').bind(deeFilm).run();
  const mine = (await get(ana, '/rough-cut-events/my-films')).body;
  assert.deepEqual(mine.map((f) => f.id), [anaFilm]);
  assert.equal(mine[0].feedback, undefined, 'feedback questions stay on the film’s own page, not in events');
  const sent = await post(ana, `/rough-cut-events/${ev}/entries`, { filmId: anaFilm });
  assert.equal(sent.status, 200);
  const second = (await post(ana, '/insight-films', insightFilm({ title: 'Second Try' }))).body;
  assert.deepEqual((await post(ana, `/rough-cut-events/${ev}/entries`, { filmId: second })).body.errors,
    ["You've already sent a film to this event. Withdraw it first to send a different one."]);
  const card = (await get(ana, '/rough-cut-events')).body[0];
  assert.equal(card.my_entry.status, 'waiting');
  assert.equal(card.my_entry.film_title, 'Paper Moon');
  assert.equal(card.approved_count, 0);
  const page = (await get(ben, `/rough-cut-events/${ev}`)).body;
  assert.deepEqual(page.lineup, [], 'waiting films are not in the lineup');
  assert.equal(page.entries, undefined, 'only the Super Admin sees every entry');
});

test('the Super Admin approves into a numbered lineup, declines with a note, and the members hear about it', async () => {
  await post(ben, `/rough-cut-events/${ev}/entries`, { filmId: benFilm });
  await post(cy, `/rough-cut-events/${ev}/entries`, { filmId: cyFilm });
  const all = (await get(admin, `/rough-cut-events/${ev}`)).body.entries;
  assert.equal(all.length, 3);
  assert.equal(all[0].feedback, undefined);
  const entry = (who) => all.find((x) => x.member.id === who.id).id;
  assert.equal((await post(mod, `/rough-cut-event-entries/${entry(ana)}/decide`, { decision: 'approved' })).status, 403);
  await post(admin, `/rough-cut-event-entries/${entry(ana)}/decide`, { decision: 'approved' });
  await post(admin, `/rough-cut-event-entries/${entry(ben)}/decide`, { decision: 'approved', note: 'Second slot.' });
  assert.deepEqual((await post(admin, `/rough-cut-event-entries/${entry(cy)}/decide`, { decision: 'approved' })).body.errors,
    ['The lineup is full (2 films). Raise the number of films or take one out first.']);
  await post(admin, `/rough-cut-event-entries/${entry(cy)}/decide`, { decision: 'declined', note: 'Send it for the next night.' });
  const lineup = (await get(dee, `/rough-cut-events/${ev}`)).body.lineup;
  assert.deepEqual(lineup.map((x) => [x.position, x.film.title]), [[1, 'Paper Moon'], [2, 'Night Clerk']]);
  assert.equal(lineup[0].feedback, undefined);
  assert.deepEqual(await notices(ben), [{ link: `/rough-cuts/events/${ev}`, detail: '"Night Clerk" is in the lineup for Rough Cuts Night: Winter Shorts. Second slot.' }]);
  assert.deepEqual(await notices(cy), [{ link: `/rough-cuts/events/${ev}`, detail: '"Tidewater" wasn\'t picked for Rough Cuts Night: Winter Shorts. Send it for the next night.' }]);
  assert.equal((await get(cy, '/rough-cut-events')).body[0].my_entry.host_note, 'Send it for the next night.');
  assert.deepEqual((await post(admin, `/rough-cut-events/${ev}/edit`, { slots: 1 })).body.errors, ['The lineup already has 2 films. Remove some before lowering the number.']);
});

test('the Super Admin reorders the lineup; withdrawing closes the gap; a declined film can be sent again', async () => {
  const all = (await get(admin, `/rough-cut-events/${ev}`)).body.entries;
  const approved = all.filter((x) => x.status === 'approved').map((x) => x.id);
  assert.deepEqual((await post(admin, `/rough-cut-events/${ev}/lineup`, { order: [approved[0]] })).body.errors, ['The lineup changed. Reload and try again.']);
  await post(admin, `/rough-cut-events/${ev}/lineup`, { order: [approved[1], approved[0]] });
  assert.deepEqual((await get(ana, `/rough-cut-events/${ev}`)).body.lineup.map((x) => x.film.title), ['Night Clerk', 'Paper Moon']);
  const benEntry = all.find((x) => x.member.id === ben.id).id;
  assert.equal((await post(ana, `/rough-cut-event-entries/${benEntry}/withdraw`)).body.errors[0], "That entry isn't here.");
  await post(ben, `/rough-cut-event-entries/${benEntry}/withdraw`);
  const after1 = (await get(ana, `/rough-cut-events/${ev}`)).body.lineup;
  assert.deepEqual(after1.map((x) => [x.position, x.film.title]), [[1, 'Paper Moon']]);
  assert.deepEqual((await post(admin, `/rough-cut-event-entries/${benEntry}/decide`, { decision: 'approved' })).body.errors, ['The filmmaker withdrew this film.']);
  const again = await post(cy, `/rough-cut-events/${ev}/entries`, { filmId: cyFilm });
  assert.equal(again.status, 200);
  assert.equal((await get(cy, '/rough-cut-events')).body[0].my_entry.status, 'waiting');
});

test('submissions close at their time or when the event closes; archived events leave the page', async () => {
  await post(admin, `/rough-cut-events/${ev}/edit`, { status: 'closed' });
  assert.deepEqual((await post(dee, `/rough-cut-events/${ev}/entries`, { filmId: deeFilm })).body.errors, ['Submissions for this event are closed.']);
  assert.equal((await get(dee, '/rough-cut-events')).body[0].accepting, false);
  await post(admin, `/rough-cut-events/${ev}/edit`, { status: 'archived' });
  assert.deepEqual((await get(dee, '/rough-cut-events')).body, []);
  assert.deepEqual((await get(admin, '/rough-cut-events?archived=1')).body.map((e) => e.id), [ev]);
  assert.equal((await w.db.prepare('select count(*) as n from rough_cut_event_entries where event_id = ?1').bind(ev).first()).n > 0, true, 'nothing is deleted');
});

test('a film the viewer may not watch stays out of the lineup', async () => {
  const ev2 = (await post(admin, '/rough-cut-events', event({ title: 'Team Night', slots: 5 }))).body;
  const team = (await post(dee, '/insight-films', insightFilm({ title: 'Team Only', audience: 'team' }))).body;
  await post(dee, `/rough-cut-events/${ev2}/entries`, { filmId: team });
  const id = (await get(admin, `/rough-cut-events/${ev2}`)).body.entries[0].id;
  await post(admin, `/rough-cut-event-entries/${id}/decide`, { decision: 'approved' });
  assert.deepEqual((await get(ana, `/rough-cut-events/${ev2}`)).body.lineup, []);
  assert.equal((await get(dee, `/rough-cut-events/${ev2}`)).body.lineup.length, 1);
  const cardFor = async (who) => (await get(who, '/rough-cut-events')).body.find((e) => e.id === ev2);
  assert.deepEqual((await cardFor(ana)).lineup_people, [], 'no faces on the card for films the reader may not watch (code check L2)');
  assert.equal((await cardFor(ana)).approved_count, 1);
  assert.deepEqual((await cardFor(dee)).lineup_people.map((p) => p.id), [dee.id]);
});

test('film lookups go in batches D1 accepts (at most 100 bound values; code check M1)', async () => {
  const { readableIn, FILM_BATCH } = await import('../src/modules/roughCutEvents.js');
  const calls = [];
  const fake = async (_env, _c, extra, binds) => { calls.push({ extra, n: binds.length }); return binds.map((id) => ({ id })); };
  const ids = Array.from({ length: 205 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`);
  const got = await readableIn({}, {}, [...ids, ids[0]], fake);
  assert.equal(got.length, 205, 'every film once');
  assert.deepEqual(calls.map((x) => x.n), [FILM_BATCH, FILM_BATCH, 45]);
  assert.ok(calls.every((x) => 7 + x.n <= 100), 'each query stays within 100 values');
  assert.match(calls[1].extra, /^f\.id in \(\?8, /);
});

test('the Super Admin uploads and changes an event cover picture; members cannot (migration 0024)', async () => {
  const ev3 = (await post(admin, '/rough-cut-events', event({ title: 'Cover Night' }))).body;
  const FILE = 'a1b2c3d4e5f6.webp';
  const can = async (who, kind = 'rough_cut_event', owner = ev3) => (await post(who, '/media/can-upload', { path: `${who.id}/picture/${kind}/${owner}/banner/${FILE}` })).body.allowed;
  assert.equal(await can(admin), true, 'the Super Admin may upload a cover');
  assert.equal(await can(mod), false, 'moderators may not');
  assert.equal(await can(ana), false, 'members may not');
  assert.equal(await can(admin, 'rough_cut_event', '00000000-0000-4000-8000-000000000000'), false, 'only for an event that exists');

  const cover = { path: `rough_cut_event/${ev3}/banner/1200/${FILE}`, focusX: 30, focusY: 60, zoom: 1.4 };
  assert.equal((await post(ana, `/rough-cut-events/${ev3}/cover`, { cover })).status, 403);
  assert.deepEqual((await post(admin, `/rough-cut-events/${ev3}/cover`, { cover: { path: '../x' } })).body.errors, ['That picture can’t be used.']);
  // Only this event's own pictures: another event's or another kind's path is refused.
  for (const path of [`rough_cut_event/${crypto.randomUUID()}/banner/1200/${FILE}`, `space/${ev3}/banner/1200/${FILE}`, `x/rough_cut_event/${ev3}/banner/${FILE}`]) {
    assert.deepEqual((await post(admin, `/rough-cut-events/${ev3}/cover`, { cover: { path } })).body.errors, ['That picture can’t be used.'], path);
  }
  assert.deepEqual((await post(admin, `/rough-cut-events/${ev3}/cover`, { cover: { url: 'http://insecure.example/x.jpg' } })).body.errors, ['That picture can’t be used.']);
  assert.equal((await post(admin, `/rough-cut-events/${ev3}/cover`, { cover: { ...cover, zoom: 9, extra: 'dropped' } })).status, 200);
  const card = (await get(ana, '/rough-cut-events')).body.find((e) => e.id === ev3);
  assert.deepEqual(card.cover, { ...cover, zoom: 3 }, 'the crop is kept and limited; nothing else is stored');
  assert.deepEqual((await get(ana, `/rough-cut-events/${ev3}`)).body.cover, { ...cover, zoom: 3 });

  // An event that only has an older cover link shows it as its cover; removing the cover clears both.
  await w.db.prepare('update rough_cut_events set cover = null, cover_url = ?2 where id = ?1').bind(ev3, 'https://pictures.example/old.jpg').run();
  assert.deepEqual((await get(ana, `/rough-cut-events/${ev3}`)).body.cover, { url: 'https://pictures.example/old.jpg', focusX: 50, focusY: 50, zoom: 1 });
  await post(admin, `/rough-cut-events/${ev3}/cover`, { cover: null });
  const row = await w.db.prepare('select cover, cover_url from rough_cut_events where id = ?1').bind(ev3).first();
  assert.deepEqual(row, { cover: null, cover_url: null });
  assert.equal((await get(ana, `/rough-cut-events/${ev3}`)).body.cover, null);
});

test('a replaced or removed cover takes its old files out of the pictures bucket; other files stay', async () => {
  const id = crypto.randomUUID();
  const store = new Set([
    `pictures/rough_cut_event/${id}/banner/1200/oldfile12.webp`, `pictures/rough_cut_event/${id}/banner/600/oldfile12.webp`,
    `originals/pictures/rough_cut_event/${id}/banner/oldfile12.jpg`,
    `pictures/rough_cut_event/${id}/banner/1200/newfile34.webp`, `originals/pictures/rough_cut_event/${id}/banner/newfile34.jpg`,
    `pictures/rough_cut_event/${crypto.randomUUID()}/banner/1200/oldfile12.webp`,
  ]);
  const MEDIA = {
    list: async ({ prefix }) => ({ objects: [...store].filter((k) => k.startsWith(prefix)).map((key) => ({ key })), truncated: false }),
    delete: async (keys) => { for (const k of [].concat(keys)) store.delete(k); },
  };
  const old = `rough_cut_event/${id}/banner/1200/oldfile12.webp`;
  assert.equal(await dropOldCover({}, id, old, null), 0, 'without the bucket binding nothing happens');
  assert.equal(await dropOldCover({ MEDIA }, id, old, old), 0, 'the same picture with a new crop keeps its files');
  assert.equal(await dropOldCover({ MEDIA }, id, `rough_cut_event/${crypto.randomUUID()}/banner/1200/oldfile12.webp`, null), 0, 'only this event’s own files');
  assert.equal(await dropOldCover({ MEDIA }, id, 'https://pictures.example/old.jpg', null), 0, 'an older cover link has no files here');
  assert.equal(await dropOldCover({ MEDIA }, id, old, `rough_cut_event/${id}/banner/1200/newfile34.webp`), 3);
  assert.deepEqual([...store].filter((k) => k.includes(id)).sort(), [`originals/pictures/rough_cut_event/${id}/banner/newfile34.jpg`, `pictures/rough_cut_event/${id}/banner/1200/newfile34.webp`]);
  assert.equal(store.size, 3, 'another event’s file with the same name stays');
  const broken = { list: async () => { throw new Error('R2 down'); }, delete: async () => {} };
  assert.equal(await dropOldCover({ MEDIA: broken }, id, `rough_cut_event/${id}/banner/1200/newfile34.webp`, null), 0, 'a bucket error never stops the save');
});
