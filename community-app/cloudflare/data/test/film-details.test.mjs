// Film details on the Screening Room's Submit a film form (Joey, Nov 28, 2026: "add a optional Synopsis, poster image,
// and Genre Dropdown", then "Add all of them"), behind the screening_film_details switch (migrations/0022_film_details.sql).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';

let w;
let n = 0;
const VIMEO = 'https://vimeo.com/76979871';
const YT = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';

async function person({ name = 'Test Person', handle, role = 'member', tier = 'community' } = {}) {
  const id = crypto.randomUUID();
  const token = 'tfd' + String(++n).padStart(4, '0') + 'e'.repeat(40);
  handle ??= 'fd' + n;
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, location, tier) values (?1, ?2, ?3, ?4, ?5, ?6, ?7)').bind(id, `${handle}@example.test`, name, handle, role, '', tier),
    w.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return { id, token, handle };
}
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const get = (who, path) => w.call(path, { token: who?.token });
const setModule = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?1, ?2)').bind(id, on ? 1 : 0).run();
const canRead = async (who, path) => (await post(who, '/media/can-read', { bucket: 'post-images', path })).body.allowed;
const screening = (over = {}) => ({ kind: 'screening', title: 'Late Shift', logline: 'A diner waitress has one night to decide whether to leave town.', videoUrl: VIMEO,
  runtimeMinutes: 11, credits: '', feedbackWanted: '', audience: 'members', challengeId: null, consentRights: true, consentPeople: true, ...over });

let mod; let ana; let ben; let cy;
const poster = (who) => `${who.id}/abcdef0123456789.webp`;
const details = (who) => ({
  synopsis: 'Nadia has one night to decide.', posterPath: poster(who), genre: 'drama', format: 'short', releaseYear: 2025,
  people: [{ role: 'director', name: '', memberId: who.id }, { role: 'dop', name: 'Jo Marsh', memberId: null }],
  laurels: [{ festival: 'Hudson Shorts Night', award: 'Official Selection', year: 2025 }],
  trailerUrl: YT, language: 'English', subtitles: 'Spanish', contentAdvisory: 'Brief strong language',
});

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  mod = await person({ name: 'Mo Moderator', handle: 'fdmod', role: 'moderator' });
  ana = await person({ name: 'Ana Reyes', handle: 'fdana', tier: 'filmmaker' });
  ben = await person({ name: 'Ben Ito', handle: 'fdben' });
  cy = await person({ name: 'Cy Ward', handle: 'fdcy' });
});
after(() => w?.mf.dispose());

test('the switch starts off (0022 adds its row off)', async () => {
  const row = await w.db.prepare("select enabled from community_modules where id = 'screening_film_details'").first();
  assert.equal(row?.enabled, 0);
});

test('off: details are not saved or shown; the synopsis is kept for any film', async () => {
  await setModule('screening_film_details', false);
  const r = await post(ana, '/films', screening({ ...details(ana) }));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const row = await w.db.prepare('select * from films where id = ?1').bind(r.body).first();
  assert.equal(row.poster_path, null);
  assert.equal(row.genre, '');
  assert.equal(row.film_people, '[]');
  assert.equal(row.synopsis, 'Nadia has one night to decide.', 'the synopsis column is shared with Rough Cuts (Nov 26)');
  const read = (await get(ana, `/films/${r.body}`)).body;
  assert.equal(read.details, undefined);
  assert.equal(read.synopsis, 'Nadia has one night to decide.');
  // Rough Cuts' synopsis box finally saves (Joey, Nov 26), switch or not.
  const rc = await post(ana, '/films', { ...screening({ kind: 'rough_cut', title: 'Night Bus' }), synopsis: 'A longer synopsis.' });
  assert.equal(rc.status, 200, JSON.stringify(rc.body));
  assert.equal((await get(ana, `/films/${rc.body}`)).body.synopsis, 'A longer synopsis.');
});

test('on: a Screening Room film saves and reads back every detail, with linked members as cards', async () => {
  await setModule('screening_film_details', true);
  const r = await post(ana, '/films', screening({ title: 'Late Shift 2', ...details(ana) }));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  await post(mod, `/films/${r.body}/review`, { decision: 'listed', note: '' });
  const f = (await get(ben, `/films/${r.body}`)).body;
  assert.equal(f.synopsis, 'Nadia has one night to decide.');
  assert.deepEqual(f.details.poster, { bucket: 'post-images', path: poster(ana) });
  assert.equal(f.details.genre, 'drama');
  assert.equal(f.details.format, 'short');
  assert.equal(f.details.release_year, 2025);
  assert.equal(f.details.people[0].name, 'Ana Reyes', 'a linked credit with no name takes the member’s own');
  assert.equal(f.details.people[0].member.handle, 'fdana');
  assert.deepEqual(f.details.people[1], { role: 'dop', name: 'Jo Marsh', member: null });
  assert.deepEqual(f.details.laurels, [{ festival: 'Hudson Shorts Night', award: 'Official Selection', year: 2025 }]);
  assert.equal(f.details.trailer_url, YT);
  assert.equal(f.details.subtitles, 'Spanish');
  assert.equal(f.details.content_advisory, 'Brief strong language');
  const list = (await get(ben, '/films?kind=screening')).body;
  assert.ok(list.find((x) => x.id === r.body).details);
});

test('on: the checks', async () => {
  await setModule('screening_film_details', true);
  const refused = async (extra, words) => {
    const r = await post(ana, '/films', screening({ title: 'Checked ' + (++n), ...extra }));
    assert.equal(r.status, 400, JSON.stringify(extra));
    assert.ok(r.body.errors.some((e) => e.includes(words)), `${words} in ${JSON.stringify(r.body.errors)}`);
  };
  await refused({ genre: 'noir' }, 'genre from the list');
  await refused({ format: 'tv movie' }, 'format from the list');
  await refused({ releaseYear: 1700 }, 'The year is 1888');
  await refused({ posterPath: `${ben.id}/abcdef0123456789.webp` }, "That poster can't be used");
  await refused({ posterPath: '../x.webp' }, "That poster can't be used");
  await refused({ trailerUrl: 'https://example.com/t.mp4' }, 'YouTube or Vimeo');
  await refused({ people: [{ role: 'gaffer', name: 'X', memberId: null }] }, 'director, writer or DoP');
  await refused({ people: [{ role: 'writer', name: '', memberId: null }] }, 'Give each credit a name');
  await refused({ people: [{ role: 'writer', name: 'Ghost', memberId: crypto.randomUUID() }] }, "isn't in the community");
  await refused({ laurels: [{ festival: 'X', award: '', year: null }] }, 'Name each festival');
  await refused({ laurels: Array.from({ length: 13 }, () => ({ festival: 'Fest', award: '', year: null })) }, 'up to 12 festivals');
  await refused({ synopsis: 'x'.repeat(4001) }, '4,000');
  await refused({ contentAdvisory: 'x'.repeat(301) }, 'up to 300');
});

test('on: editing changes only what is sent, a staff edit is logged, and off an edit leaves the details alone', async () => {
  await setModule('screening_film_details', true);
  const id = (await post(ana, '/films', screening({ title: 'Edit Me', ...details(ana) }))).body;
  const base = { title: 'Edit Me', logline: 'A diner waitress has one night to decide whether to leave town.', runtimeMinutes: 11, credits: '', feedbackWanted: '' };
  let r = await post(ana, `/films/${id}/edit`, { ...base, genre: 'thriller', laurels: [] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  let row = await w.db.prepare('select * from films where id = ?1').bind(id).first();
  assert.equal(row.genre, 'thriller');
  assert.equal(row.laurels, '[]');
  assert.equal(row.poster_path, poster(ana), 'left out, the poster stays');
  assert.equal(row.trailer_url, YT);
  r = await post(mod, `/films/${id}/edit`, { ...base, posterPath: poster(ana), format: 'feature' });
  assert.equal(r.status, 200, 'staff may keep the film’s own poster: ' + JSON.stringify(r.body));
  row = await w.db.prepare('select film_format from films where id = ?1').bind(id).first();
  assert.equal(row.film_format, 'feature');
  const log = (await w.db.prepare("select detail from audit_log where summary = 'Edited the film Edit Me' order by id desc").first());
  assert.match(log.detail, /film format/);
  // Off, an edit leaves the details alone.
  await setModule('screening_film_details', false);
  r = await post(ana, `/films/${id}/edit`, { ...base, genre: 'comedy' });
  assert.equal(r.status, 200);
  assert.equal((await w.db.prepare('select genre from films where id = ?1').bind(id).first()).genre, 'thriller');
});

test('the poster is read by whoever may watch the film, only while the switch is on', async () => {
  await setModule('screening_film_details', true);
  const id = (await post(cy, '/films', screening({ title: 'Poster Film', posterPath: poster(cy) }))).body;
  assert.equal(await canRead(cy, poster(cy)), true, 'the uploader');
  assert.equal(await canRead(ben, poster(cy)), false, 'not while the film waits for review');
  await post(mod, `/films/${id}/review`, { decision: 'listed', note: '' });
  assert.equal(await canRead(ben, poster(cy)), true, 'a member, once it is listed');
  assert.equal(await canRead(null, poster(cy)), false, 'not a visitor');
  await setModule('screening_film_details', false);
  assert.equal(await canRead(ben, poster(cy)), false, 'off: not read through the film');
  assert.equal(await canRead(cy, poster(cy)), true, 'off: the uploader still reads their own file');
});
