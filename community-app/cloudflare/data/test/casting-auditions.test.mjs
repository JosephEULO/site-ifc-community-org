// ifc auditions (Joey, Dec 13, 2026: "Community module"): self-tapes, open-call dates, call rules and sides, the fair-play
// card and the review room, as five features under Casting calls. All start OFF; each is refused or left out while off,
// and what was saved comes back when it is on again. Made-up people and calls only.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';

let w;
let n = 0;
async function person({ name = 'Test Person', handle, role = 'member', tier = 'community' } = {}) {
  const id = crypto.randomUUID();
  const token = 'tok' + String(++n).padStart(4, '0') + 'c'.repeat(40);
  handle ??= 'au' + n;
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
const SWITCHES = ['casting_self_tapes', 'casting_open_window', 'casting_rules_sides', 'casting_fair_play', 'casting_review_room'];
const allOn = async (on) => { for (const s of SWITCHES) await setModule(s, on); };
const call = (over = {}) => ({ title: 'Lead for a short', roleName: 'Mara', description: 'A quiet drama shot over two weekends.', paid: true, pay: '$200/day',
  shootDates: 'March', location: 'Testcity', remote: false, applyBy: null, audition: 'self_tape', roles: [{ id: 'r1', name: 'Mara' }, { id: 'r2', name: 'Caller' }], ...over });
const tape = 'https://youtu.be/dQw4w9WgXcQ';
const day = (n) => new Date(Date.now() + n * 86400e3).toISOString().slice(0, 10);

let admin; let fil; let fil2; let tal; let tal2; let tal3;
before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  admin = await person({ name: 'Sue Admin', handle: 'auadmin', role: 'super_admin' });
  fil = await person({ name: 'Fin Filmmaker', handle: 'aufil', tier: 'filmmaker' });
  fil2 = await person({ name: 'Flo Filmmaker', handle: 'aufil2', tier: 'filmmaker' });
  tal = await person({ name: 'Tia Talent', handle: 'autal', tier: 'talent' });
  tal2 = await person({ name: 'Tom Talent', handle: 'autal2', tier: 'talent' });
  tal3 = await person({ name: 'Tess Talent', handle: 'autal3', tier: 'talent' });
});
after(() => w?.mf.dispose());

test('all six switches start off (the five casting_* and audition_tracker)', async () => {
  for (const s of [...SWITCHES, 'audition_tracker']) assert.equal((await w.db.prepare('select enabled from community_modules where id = ?1').bind(s).first()).enabled, 0, s);
});

test('off: details are left out, saves change nothing, and applying works as before', async () => {
  await allOn(false);
  const id = (await post(fil, '/casting-calls/save', { call: null, d: call() })).body;
  const a = (await get(tal, `/casting-calls/${id}/audition`)).body;
  assert.equal(a.takesTapes, false);
  assert.equal('opensOn' in a, false);
  assert.equal('rules' in a, false);
  assert.equal('fairPlay' in a, false);
  assert.deepEqual(a.roles.r1, {});
  assert.equal((await post(fil, `/casting-calls/${id}/audition`, { opensOn: day(5), rules: 'Slate first.' })).body, true);
  assert.equal((await w.db.prepare('select opens_on, call_rules from casting_call_extras where call_id = ?1').bind(id).first())?.opens_on ?? null, null, 'nothing is saved while all switches are off');
  const app = await post(tal, '/applications', { call: id, role: 'r1', message: 'I would love to read for Mara.', link: '' });
  assert.equal(typeof app.body, 'string', JSON.stringify(app.body));
  assert.deepEqual((await get(fil, `/casting-calls/${id}/reviews`)).body, []);
  assert.deepEqual((await post(fil, `/applications/${app.body}/review`, { stars: 4 })).body.errors, ['The review room is switched off right now.']);
});

test('on: the poster saves the details; every reader of the call sees them; nobody else may edit', async () => {
  await allOn(true);
  const id = (await post(fil, '/casting-calls/save', { call: null, d: call() })).body;
  const fair = { comp: ['day_rate', 'credit'], rate: '$200/day', workCopy: '45 days after release', credit: 'On screen and IMDb', abor: true };
  assert.equal((await post(fil, `/casting-calls/${id}/audition`, {
    rules: 'One tape per role.', fairPlay: fair, roles: { r1: { tapeSeconds: 45, sides: 'MARA: Not tonight.' } },
  })).body, true);
  const a = (await get(tal, `/casting-calls/${id}/audition`)).body;
  assert.equal(a.takesTapes, true);
  assert.equal(a.rules, 'One tape per role.');
  assert.deepEqual(a.fairPlay, fair);
  assert.deepEqual(a.roles.r1, { tapeSeconds: 45, sides: 'MARA: Not tonight.' });
  assert.deepEqual(a.roles.r2, { tapeSeconds: 30, sides: '' });
  assert.deepEqual((await post(fil2, `/casting-calls/${id}/audition`, { rules: 'Mine now.' })).body.errors, ["That casting call isn't yours to edit."]);
  assert.deepEqual((await post(fil, `/casting-calls/${id}/audition`, { roles: { r9: { tapeSeconds: 30 } }, fairPlay: { comp: ['cash'] } })).body.errors,
    ['Pick how the role is paid from the list.', "One of those roles isn't in this call."]);
  assert.deepEqual((await post(fil, `/casting-calls/${id}/audition`, { roles: { r1: { tapeSeconds: 31 } } })).body.errors, ['Pick a tape length from the list.']);
  // Turning one switch off hides its part and keeps it.
  await setModule('casting_fair_play', false);
  assert.equal('fairPlay' in (await get(tal, `/casting-calls/${id}/audition`)).body, false);
  await setModule('casting_fair_play', true);
  assert.deepEqual((await get(tal, `/casting-calls/${id}/audition`)).body.fairPlay, fair);
  // Casting calls off holds all five (the feature switches' own settings are kept).
  await setModule('casting', false);
  await setModule('casting', true);
  assert.equal((await get(tal, `/casting-calls/${id}/audition`)).body.rules, 'One tape per role.');
});

test('on: a self-tape needs the link, a slate, 18+ and the rules; an open call that opens later takes nothing yet', async () => {
  await allOn(true);
  const id = (await post(fil, '/casting-calls/save', { call: null, d: call() })).body;
  await post(fil, `/casting-calls/${id}/audition`, { rules: 'One tape per role.', opensOn: day(3) });
  const msg = 'I would love to read for Mara.';
  assert.deepEqual((await post(tal, '/applications', { call: id, role: 'r1', message: msg, link: tape, slated: true, adult: true, agreedRules: true })).body.errors,
    [`This open call opens on ${day(3)}.`]);
  await post(fil, `/casting-calls/${id}/audition`, { opensOn: null });
  assert.deepEqual((await post(tal, '/applications', { call: id, role: 'r1', message: msg, link: '' })).body.errors, ['Add a link to your self-tape on YouTube, Vimeo, Google Drive or Dropbox.']);
  assert.deepEqual((await post(tal, '/applications', { call: id, role: 'r1', message: msg, link: tape })).body.errors, ['Slate your name and the role at the start of your tape.']);
  assert.deepEqual((await post(tal, '/applications', { call: id, role: 'r1', message: msg, link: tape, slated: true })).body.errors, ['Auditions are for members 18 and over.']);
  assert.deepEqual((await post(tal, '/applications', { call: id, role: 'r1', message: msg, link: tape, slated: true, adult: true })).body.errors, ["Agree to this call's rules to send your tape."]);
  const appId = (await post(tal, '/applications', { call: id, role: 'r1', message: msg, link: tape, slated: true, adult: true, agreedRules: true })).body;
  assert.equal(typeof appId, 'string');
  const t = await w.db.prepare('select slated, adult, agreed_rules from application_tapes where application_id = ?1').bind(appId).first();
  assert.deepEqual({ ...t }, { slated: 1, adult: 1, agreed_rules: 1 });
  // An in-person call asks for no tape.
  const live = (await post(fil, '/casting-calls/save', { call: null, d: call({ audition: 'in_person' }) })).body;
  assert.equal(typeof (await post(tal, '/applications', { call: live, role: 'r1', message: msg, link: '' })).body, 'string');
});

test('on: the review room is the poster\'s own; the actor sees only the callback', async () => {
  await allOn(true);
  const id = (await post(fil, '/casting-calls/save', { call: null, d: call() })).body;
  const appId = (await post(tal2, '/applications', { call: id, role: 'r2', message: 'A voice I know well.', link: tape, slated: true, adult: true })).body;
  assert.deepEqual((await post(fil2, `/applications/${appId}/review`, { stars: 5 })).body.errors, ["That tape isn't yours to review."]);
  assert.deepEqual((await post(fil, `/applications/${appId}/review`, { stars: 7, callbackAt: 'tomorrow' })).body.errors, ['Rate from 0 to 5 stars.', 'Pick a day and time for the callback.']);
  assert.equal((await post(fil, `/applications/${appId}/review`, { stars: 4, note: 'Lovely stillness.', callbackAt: `${day(4)}T19:00` })).body, true);
  const r = (await get(fil, `/casting-calls/${id}/reviews`)).body.find((x) => x.application_id === appId);
  assert.equal(r.stars, 4);
  assert.equal(r.note, 'Lovely stillness.');
  assert.equal(r.callback_at, `${day(4)}T19:00`);
  assert.equal(r.slated, true);
  assert.deepEqual((await get(tal2, `/casting-calls/${id}/reviews`)).body, [], 'the actor never sees the poster\'s ratings or notes');
  assert.deepEqual((await get(tal2, '/auditions/mine')).body, [{ application_id: appId, callback_at: `${day(4)}T19:00` }]);
  assert.deepEqual((await get(tal3, '/auditions/mine')).body, []);
  // The Super Admin may review any call.
  assert.equal((await post(admin, `/applications/${appId}/review`, { stars: 3 })).body, true);
  await setModule('casting_review_room', false);
  assert.deepEqual((await get(tal2, '/auditions/mine')).body, []);
  assert.deepEqual((await get(fil, `/casting-calls/${id}/reviews`)).body, []);
  await setModule('casting_review_room', true);
  assert.equal((await get(fil, `/casting-calls/${id}/reviews`)).body.find((x) => x.application_id === appId).note, 'Lovely stillness.');
});

// AUD-001 (Dec 18, 2026): links first, uploads later; the actor's own "My auditions" list; safe before migration 0080.
import { isTapeLink, TAPE_HOSTS } from '../src/modules/auditions.js';

test('tape links: http(s) on the short list of video hosts only', () => {
  for (const ok of ['https://youtu.be/dQw4w9WgXcQ', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://vimeo.com/123456789/abcdef1234',
    'https://player.vimeo.com/video/123456789', 'https://drive.google.com/file/d/1AbCdEfGh/view?usp=sharing', 'https://www.dropbox.com/s/abc123/tape.mp4?dl=0',
    'http://vimeo.com/123456789']) assert.equal(isTapeLink(ok), true, ok);
  for (const bad of ['', 'youtu.be/dQw4w9WgXcQ', 'javascript:alert(1)', 'data:text/html,hi', 'ftp://vimeo.com/1', 'https://evil.example/vimeo.com/1',
    'https://vimeo.com.evil.example/1', 'https://drive.google.com.evil.example/x', 'https://user:pw@vimeo.com/123456789', 'https://vimeo.com:8443/123456789',
    'https://vimeo.com/', 'https://docs.google.com/document/d/1', 'https://vimeo.com/1 2', `https://vimeo.com/${'1'.repeat(600)}`, null, 42])
    assert.equal(isTapeLink(bad), false, String(bad));
  assert.ok(TAPE_HOSTS.every((h) => !h.includes('*')));
});

test('on: a self-tape call takes a Drive or Dropbox link; other calls and other hosts are refused', async () => {
  await allOn(true);
  const id = (await post(fil, '/casting-calls/save', { call: null, d: call() })).body;
  const msg = 'I would love to read for Mara.';
  const tal4 = await person({ name: 'Theo Talent', tier: 'talent' });
  const drive = 'https://drive.google.com/file/d/1AbCdEfGh/view';
  const ok = (await post(tal4, '/applications', { call: id, role: 'r1', message: msg, link: drive, slated: true, adult: true })).body;
  assert.equal(typeof ok, 'string', JSON.stringify(ok));
  assert.equal((await w.db.prepare('select link from applications where id = ?1').bind(ok).first()).link, drive);
  assert.deepEqual((await post(tal3, '/applications', { call: id, role: 'r1', message: msg, link: 'https://evil.example/tape.mp4', slated: true, adult: true })).body.errors,
    ['Add a YouTube or Vimeo link to your reel, or leave it empty.']);
  // Self-tapes off: back to the reel rule (YouTube or Vimeo).
  await setModule('casting_self_tapes', false);
  const id2 = (await post(fil, '/casting-calls/save', { call: null, d: call() })).body;
  assert.deepEqual((await post(tal3, '/applications', { call: id2, role: 'r1', message: msg, link: drive })).body.errors,
    ['Add a YouTube or Vimeo link to your reel, or leave it empty.']);
  // An in-person call never takes a Drive link as a tape.
  await setModule('casting_self_tapes', true);
  const live = (await post(fil, '/casting-calls/save', { call: null, d: call({ audition: 'in_person' }) })).body;
  assert.deepEqual((await post(tal3, '/applications', { call: live, role: 'r1', message: msg, link: drive })).body.errors,
    ['Add a YouTube or Vimeo link to your reel, or leave it empty.']);
});

test('My auditions: off reads empty; on lists only my own, with tape link, stage and dates, never stars or notes', async () => {
  await allOn(true);
  const actor = await person({ name: 'Ada Actor', tier: 'talent' });
  const other = await person({ name: 'Oli Other', tier: 'talent' });
  const id = (await post(fil, '/casting-calls/save', { call: null, d: call({ title: 'Night bus' }) })).body;
  const id2 = (await post(fil2, '/casting-calls/save', { call: null, d: call({ title: 'Harbour lights', audition: 'in_person' }) })).body;
  const a1 = (await post(actor, '/applications', { call: id, role: 'r2', message: 'A voice I know well.', link: tape, slated: true, adult: true, agreedRules: true })).body;
  const a2 = (await post(actor, '/applications', { call: id2, role: 'r1', message: 'Ready to read in person.', link: '' })).body;
  await post(other, '/applications', { call: id, role: 'r1', message: 'Someone else applies.', link: tape, slated: true, adult: true });
  await post(fil, `/applications/${a1}/review`, { stars: 2, note: 'Secret note.', callbackAt: `${day(6)}T10:30` });
  // Off (the row says 0): nothing.
  assert.deepEqual((await get(actor, '/auditions/me')).body, []);
  await setModule('audition_tracker', true);
  const list = (await get(actor, '/auditions/me')).body;
  assert.equal(list.length, 2);
  const one = list.find((x) => x.id === a1);
  assert.equal(one.title, 'Night bus');
  assert.equal(one.role_name, 'Caller');
  assert.equal(one.tape_link, tape);
  assert.equal(one.stage, 'callback');
  assert.equal(one.callback_at, `${day(6)}T10:30`);
  assert.equal(typeof one.sent_at, 'string');
  assert.equal(typeof one.updated_at, 'string');
  const text = JSON.stringify(list);
  assert.equal(text.includes('Secret note.'), false);
  assert.equal('stars' in one || 'note' in one, false);
  const two = list.find((x) => x.id === a2);
  assert.equal(two.stage, 'sent');
  assert.equal(two.tape_link, null);
  // Status changes show as stages; the review room off hides the callback.
  await post(fil2, `/applications/${a2}/status`, { status: 'declined' });
  await setModule('casting_review_room', false);
  const after = (await get(actor, '/auditions/me')).body;
  assert.equal(after.find((x) => x.id === a2).stage, 'passed');
  assert.equal(after.find((x) => x.id === a1).callback_at, null);
  assert.equal(after.find((x) => x.id === a1).stage, 'sent');
  // Signed out: nothing. Casting calls off: the route is closed with the module.
  assert.deepEqual((await get(null, '/auditions/me')).body, []);
  await setModule('casting', false);
  assert.equal((await get(actor, '/auditions/me')).status, 404);
  await setModule('casting', true);
  await setModule('audition_tracker', false);
});

const auditsFor = async (kind, target) => (await w.db.prepare('select * from audit_log where target_kind = ?1 and target_id = ?2 order by id').bind(kind, target).all()).results;

test('R-003: the Super Admin editing someone else\'s audition details is audited with before and after; the poster\'s own edits are not', async () => {
  await allOn(true);
  const id = (await post(fil, '/casting-calls/save', { call: null, d: call({ title: 'Audit test call' }) })).body;
  assert.equal((await post(fil, `/casting-calls/${id}/audition`, { rules: 'One tape per role.', roles: { r1: { tapeSeconds: 45 } } })).body, true);
  assert.equal((await auditsFor('casting_call', id)).filter((r) => /audition details/.test(r.summary)).length, 0, 'the poster\'s own edit leaves no line');
  assert.equal((await post(admin, `/casting-calls/${id}/audition`, { rules: 'Two tapes per role.', roles: { r1: { tapeSeconds: 60 } } })).body, true);
  const lines = (await auditsFor('casting_call', id)).filter((r) => /audition details/.test(r.summary));
  assert.equal(lines.length, 1);
  const [line] = lines;
  assert.equal(line.actor_id, admin.id);
  assert.equal(line.area, 'content');
  assert.equal(line.summary, 'Edited the audition details of the casting call Audit test call');
  assert.deepEqual(JSON.parse(line.before), { call_rules: 'One tape per role.', role_extras: { r1: { tapeSeconds: 45 } } });
  assert.deepEqual(JSON.parse(line.after), { call_rules: 'Two tapes per role.', role_extras: { r1: { tapeSeconds: 60 } } });
  // Saving the same values again changes nothing, so no second line.
  assert.equal((await post(admin, `/casting-calls/${id}/audition`, { rules: 'Two tapes per role.' })).body, true);
  assert.equal((await auditsFor('casting_call', id)).filter((r) => /audition details/.test(r.summary)).length, 1);
});

test('R-003: the Super Admin rating or noting another poster\'s tape is audited with before and after; the poster\'s own reviews are not', async () => {
  await allOn(true);
  const id = (await post(fil, '/casting-calls/save', { call: null, d: call({ title: 'Review audit call', audition: 'in_person' }) })).body;
  const appId = (await post(tal3, '/applications', { call: id, role: 'r2', message: 'I would love to read for the caller.', link: '' })).body;
  assert.equal(typeof appId, 'string', JSON.stringify(appId));
  assert.equal((await post(fil, `/applications/${appId}/review`, { stars: 4, note: 'Warm read.' })).body, true);
  assert.equal((await auditsFor('audition_review', appId)).length, 0, 'the poster\'s own review leaves no line');
  assert.equal((await post(admin, `/applications/${appId}/review`, { stars: 2, note: 'Needs a second look.' })).body, true);
  const lines = await auditsFor('audition_review', appId);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].actor_id, admin.id);
  assert.equal(lines[0].summary, 'Reviewed a tape on the casting call Review audit call');
  assert.deepEqual(JSON.parse(lines[0].before), { note: 'Warm read.', stars: 4 });
  assert.deepEqual(JSON.parse(lines[0].after), { note: 'Needs a second look.', stars: 2 });
  // The review itself was saved.
  const r = (await get(fil, `/casting-calls/${id}/reviews`)).body.find((x) => x.application_id === appId);
  assert.equal(r.stars, 2);
  assert.equal(r.note, 'Needs a second look.');
});

test('before migration 0080: no rows and no tables, every audition route is 404 module_off (SEEDED_OFF) and casting still works, never a 500', async () => {
  // A Worker of its own: moduleGate remembers a switch row it has seen, so the rows must be gone before any request reads them.
  const main = w;
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  try {
    const ids = [...SWITCHES, 'audition_tracker'];
    await w.db.prepare(`delete from community_modules where id in (${ids.map(() => '?').join(',')})`).bind(...ids).run();
    for (const t of ['casting_call_extras', 'application_tapes', 'audition_reviews']) await w.db.prepare(`drop table ${t}`).run();
    const fil = await person({ name: 'Fen Filmmaker', handle: 'pmfil', tier: 'filmmaker' });
    const tal = await person({ name: 'Tal Talent', handle: 'pmtal', tier: 'talent' });
    const admin = await person({ name: 'Ada Admin', handle: 'pmadmin', role: 'super_admin' });
    const id = (await post(fil, '/casting-calls/save', { call: null, d: call() })).body;
    assert.equal(typeof id, 'string');
    const tal5 = await person({ name: 'Pia Talent', tier: 'talent' });
    // Casting itself: the list, the call and applying all work.
    assert.equal((await get(tal5, '/casting-calls')).status, 200);
    assert.equal((await get(tal5, `/casting-calls/${id}`)).status, 200);
    const app = await post(tal5, '/applications', { call: id, role: 'r1', message: 'Before the update.', link: tape });
    assert.equal(app.status, 200, JSON.stringify(app.body));
    assert.equal(typeof app.body, 'string');
    // Every audition route, for the poster, an applicant and the Super Admin: 404 module_off.
    const routes = [['GET', `/casting-calls/${id}/audition`], ['POST', `/casting-calls/${id}/audition`], ['GET', `/casting-calls/${id}/reviews`],
      ['POST', `/applications/${app.body}/review`], ['GET', '/auditions/mine'], ['GET', '/auditions/me']];
    for (const who of [fil, tal5, admin]) {
      for (const [method, path] of routes) {
        const r = method === 'GET' ? await get(who, path) : await post(who, path, { stars: 3, rules: 'x' });
        assert.equal(r.status, 404, `${method} ${path}`);
        assert.equal(r.body.error, 'module_off', `${method} ${path}`);
      }
    }
    // Even switched on by hand before the update: refusals, never a 500.
    for (const s of ids) await setModule(s, true);
    assert.equal((await get(tal, `/casting-calls/${id}/audition`)).status, 200);
    const save = await post(fil, `/casting-calls/${id}/audition`, { rules: 'One tape.' });
    assert.notEqual(save.status, 500);
    assert.deepEqual(save.body.errors, ['Auditions need their database update first (migration 0080).']);
    const tal6 = await person({ name: 'Rae Talent', tier: 'talent' });
    const sent = await post(tal6, '/applications', { call: id, role: 'r1', message: 'Switched on early.', link: tape, slated: true, adult: true });
    assert.equal(sent.status, 200, JSON.stringify(sent.body));
    for (const path of [`/casting-calls/${id}/reviews`, '/auditions/mine']) assert.equal((await get(fil, path)).status, 200, path);
    const me = await get(tal6, '/auditions/me');
    assert.equal(me.status, 200);
    assert.equal(me.body.length, 1);
    assert.deepEqual((await post(fil, `/applications/${sent.body}/review`, { stars: 3 })).body.errors, ['Auditions need their database update first (migration 0080).']);
  } finally {
    await w.mf.dispose();
    w = main;
  }
});
