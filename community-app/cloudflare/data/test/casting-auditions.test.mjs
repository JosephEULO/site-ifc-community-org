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

test('all five switches start off', async () => {
  for (const s of SWITCHES) assert.equal((await w.db.prepare('select enabled from community_modules where id = ?1').bind(s).first()).enabled, 0, s);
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
  assert.equal((await w.db.prepare('select opens_on, call_rules from casting_call_extras where call_id = ?1').bind(id).first()).opens_on, null);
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
  assert.deepEqual((await post(tal, '/applications', { call: id, role: 'r1', message: msg, link: '' })).body.errors, ['Add the YouTube or Vimeo link to your self-tape.']);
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
