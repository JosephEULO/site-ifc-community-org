// Chapter elections (migration 0039; switch chapter_elections, off to start; owner, Dec 13, 2026). Eligibility by the
// Super Admin only; one eligible → the role; two → a co-producing offer; three or more (or a declined offer) → a 7-day
// vote by active members with accounts 30+ days old; secret ballot; ties and low turnout go to the Super Admin.
// Made-up chapters only (Testlandia…), never NYC.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { advanceOpening } from '../src/modules/chapterElections.js';

let w, admin, moderator;
let n = 0;
const DAY = 86400e3;
const env = () => ({ DB: w.db });
async function person({ role = 'member', ageDays = 60, active = true, name } = {}) {
  const id = crypto.randomUUID();
  const token = 'el' + String(++n).padStart(4, '0') + 'z'.repeat(40);
  name ??= `Vote Person ${n}`;
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, tier, location, created_at) values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)')
      .bind(id, `el${n}@example.test`, name, `elp${n}`, role, 'community', '', new Date(Date.now() - ageDays * DAY).toISOString()),
    w.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)')
      .bind(await sha256Hex(token), id, new Date(Date.now() + (active ? 20 : -70) * DAY).toISOString()),
  ]);
  return { id, token, name };
}
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const get = (who, path) => w.call(path, { token: who?.token });
const setModule = (id, on) => w.db.prepare('insert into community_modules (id, enabled) values (?1, ?2) on conflict (id) do update set enabled = excluded.enabled').bind(id, on ? 1 : 0).run();
const one = (sql, ...b) => w.db.prepare(sql).bind(...b).first();
async function chapter(slug, people) {
  const r = await post(admin, '/chapters', { slug, name: slug[0].toUpperCase() + slug.slice(1), area: 'Testland', description: '', spaceId: null, timeZone: 'America/New_York', language: 'en', isOpen: true, guestPreview: false });
  for (const p of people) {
    await w.db.prepare('insert or ignore into chapter_access (chapter_id, profile_id, allowed, set_at, set_by) values (?1, ?2, 1, ?3, ?4)').bind(r.body, p.id, new Date().toISOString(), admin.id).run();
    // A member whose session has run out can't join through the app; the idle voter is put in directly.
    if (p === idle) await w.db.prepare('insert into chapter_members (chapter_id, profile_id, joined_at) values (?1, ?2, ?3)').bind(r.body, p.id, new Date().toISOString()).run();
    else assert.equal((await post(p, `/chapters/${r.body}/join`)).body, true);
  }
  return r.body;
}
const applyAs = (who, c, role) => post(who, `/chapters/${c}/leadership/apply`, { role, why: `${who.name} has run meetups for years.`, availability: 'Weeknights', agreed: true });
const appOf = async (who, c, role) => one('select * from chapter_role_applications where chapter_id = ?1 and profile_id = ?2 and role = ?3', c, who.id, role);
const opening = (c, role) => one("select * from chapter_role_openings where chapter_id = ?1 and role = ?2 order by opened_at desc", c, role);
const eligible = async (who, c, role) => assert.equal((await post(admin, `/admin/chapter-leadership/applications/${(await appOf(who, c, role)).id}/eligible`, { eligible: true })).body, true);
const holds = async (who, c, role) => Boolean(await one('select 1 from chapter_roles where chapter_id = ?1 and profile_id = ?2 and role = ?3 and ended_at is null', c, who.id, role));
const later = (days) => new Date(Date.now() + days * DAY);
const ballot = async (who, c, role) => (await get(who, `/chapters/${c}/leadership/elections`)).body.find((o) => o.role === role);

let ana, ben, cy, dee, eve, fay, gus, young, idle, outsider;
before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  admin = await person({ role: 'super_admin' });
  moderator = await person({ role: 'moderator' });
  [ana, ben, cy, dee, eve, fay, gus] = [await person({ name: 'Ana Test' }), await person({ name: 'Ben Test' }), await person({ name: 'Cy Test' }),
    await person({ name: 'Dee Test' }), await person({ name: 'Eve Test' }), await person({ name: 'Fay Test' }), await person({ name: 'Gus Test' })];
  young = await person({ ageDays: 3, name: 'Young Test' });
  idle = await person({ active: false, name: 'Idle Test' });
  outsider = await person({ name: 'Outsider Test' });
  await setModule('chapters', true);
  await setModule('chapter_roles', true);
});
after(() => w?.mf.dispose());

test('off to start: the election routes answer 404, and the Super Admin approves directly as before', async () => {
  const c = await chapter('testoff', [ana]);
  assert.equal((await get(ana, `/chapters/${c}/leadership/elections`)).status, 404);
  assert.equal((await get(ana, `/chapters/${c}/leadership`)).body.elections, false, 'the panel shows no ballot and no candidates’ point');
  await applyAs(ana, c, 'events');
  assert.equal((await post(admin, `/admin/chapter-leadership/applications/${(await appOf(ana, c, 'events')).id}/decide`, { approve: true })).body, true);
  assert.equal(await holds(ana, c, 'events'), true);
  await setModule('chapter_elections', true);
});

test('one eligible applicant gets the role when applications close; approving directly is refused meanwhile', async () => {
  const c = await chapter('testone', [ana, ben]);
  await applyAs(ana, c, 'outreach');
  await applyAs(ben, c, 'outreach');
  const o = await opening(c, 'outreach');
  assert.equal(o.state, 'applying');
  assert.ok(Math.abs(Date.parse(o.applications_close_at) - Date.parse(o.opened_at) - 7 * DAY) < 1000, 'open 7 days');
  assert.deepEqual((await post(admin, `/admin/chapter-leadership/applications/${(await appOf(ana, c, 'outreach')).id}/decide`, { approve: true })).body.errors,
    ['This role is filled by election: mark them eligible instead.']);
  await eligible(ana, c, 'outreach');
  assert.equal((await get(ana, `/chapters/${c}/leadership`)).body.elections, true);
  const queue = (await get(admin, '/admin/chapter-leadership/applications')).body.filter((a) => a.chapter_id === c);
  assert.deepEqual(queue.map((a) => [a.name, a.opening_id === o.id, a.eligible]).sort(), [['Ana Test', true, true], ['Ben Test', true, false]]);
  assert.equal(await advanceOpening(env(), o.id, later(1)), 'applying', 'still open');
  assert.equal(await advanceOpening(env(), o.id, later(8)), 'done');
  assert.equal(await holds(ana, c, 'outreach'), true);
  assert.equal(await holds(ben, c, 'outreach'), false, 'never made eligible: never chosen');
  assert.equal((await appOf(ben, c, 'outreach')).status, 'declined');
});

test('two eligible: both offered co-producing; both accept, no election', async () => {
  const c = await chapter('testtwo', [ana, ben]);
  for (const p of [ana, ben]) { await applyAs(p, c, 'challenge'); await eligible(p, c, 'challenge'); }
  const o = await opening(c, 'challenge');
  assert.equal(await advanceOpening(env(), o.id, later(8)), 'offer');
  assert.equal((await ballot(ana, c, 'challenge')).my_offer, 'pre');
  assert.equal((await post(ana, `/chapters/${c}/leadership/offers/${o.id}`, { accept: true })).body, true);
  assert.equal(await holds(ana, c, 'challenge'), false, 'waits for both');
  assert.equal((await post(ben, `/chapters/${c}/leadership/offers/${o.id}`, { accept: true })).body, true);
  assert.deepEqual([await holds(ana, c, 'challenge'), await holds(ben, c, 'challenge')], [true, true]);
  assert.equal((await opening(c, 'challenge')).state, 'done');
});

test('two eligible and one declines: an election between the two', async () => {
  const c = await chapter('testdecline', [ana, ben, cy, dee]);
  for (const p of [ana, ben]) { await applyAs(p, c, 'events'); await eligible(p, c, 'events'); }
  const o = await opening(c, 'events');
  await advanceOpening(env(), o.id, later(8));
  await post(ana, `/chapters/${c}/leadership/offers/${o.id}`, { accept: true });
  await post(ben, `/chapters/${c}/leadership/offers/${o.id}`, { accept: false });
  assert.equal((await opening(c, 'events')).state, 'voting');
  assert.deepEqual((await ballot(cy, c, 'events')).ballot.map((b) => b.name), ['Ana Test', 'Ben Test']);
});

let VOTE_C, VOTE_O;
test('three or more: voting; only eligible applicants are on the ballot, with name, craft and note', async () => {
  VOTE_C = await chapter('testvote', [ana, ben, cy, dee, eve, fay, gus, young, idle]);
  for (const p of [ana, ben, cy, dee]) await applyAs(p, VOTE_C, 'chapter');
  for (const p of [ana, ben, cy]) await eligible(p, VOTE_C, 'chapter');
  VOTE_O = (await opening(VOTE_C, 'chapter')).id;
  assert.equal(await advanceOpening(env(), VOTE_O, later(8)), 'voting');
  const b = await ballot(eve, VOTE_C, 'chapter');
  assert.deepEqual(b.ballot.map((x) => x.name), ['Ana Test', 'Ben Test', 'Cy Test'], 'Dee was never made eligible');
  assert.equal(b.ballot[0].why, 'Ana Test has run meetups for years.');
  assert.ok('craft' in b.ballot[0]);
  assert.equal(b.can_vote, true);
  const notices = (await one("select count(*) as n from notifications where kind = 'chapter_role' and detail = 'vote_open:chapter'")).n;
  assert.equal(notices, 7, 'each member who may vote: the 7 active, old-enough members, not the new or idle ones');
});

test('who may vote: active members of the chapter with accounts 30+ days old; candidates too; once each', async () => {
  const pick = async (who, name) => post(who, `/chapters/${VOTE_C}/leadership/elections/${VOTE_O}/vote`,
    { application: (await ballot(admin, VOTE_C, 'chapter')).ballot.find((x) => x.name === name).application_id });
  const rule = 'Voting is for active members of this chapter whose accounts are at least 30 days old.';
  assert.equal((await ballot(young, VOTE_C, 'chapter')).can_vote, false);
  assert.deepEqual((await pick(young, 'Ana Test')).body.errors, [rule], 'too new');
  // An idle member (no session used in 90 days) is signed out, so can't reach the vote at all; signing in again counts as
  // being active. Idle members aren't told voting opened (the notice count in the test above leaves them out).
  assert.equal((await pick(idle, 'Ana Test')).status, 401, 'idle: signed out');
  assert.deepEqual((await pick(outsider, 'Ana Test')).body.errors, [rule], 'not in the chapter');
  assert.equal((await pick(ana, 'Ana Test')).body, true, 'a candidate can vote');
  assert.deepEqual((await pick(ana, 'Ben Test')).body.errors, ['You’ve already voted in this election.']);
  assert.equal((await pick(eve, 'Ana Test')).body, true);
  assert.equal((await pick(fay, 'Ben Test')).body, true);
  assert.equal((await ballot(eve, VOTE_C, 'chapter')).has_voted, true);
  assert.deepEqual((await post(gus, `/chapters/${VOTE_C}/leadership/elections/${VOTE_O}/vote`, { application: crypto.randomUUID() })).body.errors, ['Pick someone on the ballot.']);
});

test('SECRET BALLOT: no API, Admin view, audit line or table links a voter to a candidate', async () => {
  const cols = async (t) => (await w.db.prepare(`select name from pragma_table_info('${t}')`).all()).results.map((r) => r.name).sort();
  assert.deepEqual(await cols('chapter_election_voters'), ['opening_id', 'profile_id'], 'who voted: no candidate, no time');
  assert.deepEqual(await cols('chapter_election_tallies'), ['application_id', 'opening_id', 'votes'], 'the counts: no voter');
  const member = JSON.stringify(await ballot(eve, VOTE_C, 'chapter'));
  assert.ok(!/votes|voter|tall/i.test(member.replace(/"has_voted":(true|false)|"can_vote":(true|false)/g, '')), 'a member sees no counts while voting');
  const adminView = (await get(admin, '/admin/chapter-leadership/openings')).body.find((o) => o.id === VOTE_O);
  assert.equal(adminView.votes_cast, 3, 'Admin sees how many voted, while voting');
  assert.ok(adminView.candidates.every((x) => x.votes === null), 'and no counts until voting closes');
  assert.ok(!JSON.stringify(adminView).includes(eve.id) && !JSON.stringify(adminView).includes(fay.id), 'no voter in the Admin view');
  const lines = (await w.db.prepare("select summary, detail from audit_log where summary like 'Voted in%'").all()).results;
  assert.equal(lines.length, 3);
  assert.ok(lines.every((l) => (l.detail === null || l.detail === '{}') && !/Ana|Ben|Cy/.test(l.summary)), 'the audit says only that a vote was cast');
});

test('the reminder goes once, in the last 24 hours, to those who haven’t voted', async () => {
  const closes = Date.parse((await opening(VOTE_C, 'chapter')).voting_closes_at);
  await advanceOpening(env(), VOTE_O, new Date(closes - 2 * DAY));
  assert.equal((await one("select count(*) as n from notifications where detail = 'vote_remind:chapter'")).n, 0, 'not yet');
  await advanceOpening(env(), VOTE_O, new Date(closes - 12 * 3600e3));
  await advanceOpening(env(), VOTE_O, new Date(closes - 6 * 3600e3));
  assert.equal((await one("select count(*) as n from notifications where detail = 'vote_remind:chapter'")).n, 4, 'the 7 voters less the 3 who voted, once');
});

test('the result: the top candidate waits for the Super Admin; then the runner-up is offered co-producing', async () => {
  const closes = Date.parse((await opening(VOTE_C, 'chapter')).voting_closes_at);
  assert.equal(await advanceOpening(env(), VOTE_O, new Date(closes + 1000)), 'confirm');
  assert.ok(await one("select 1 from audit_log where summary = 'Voting closed for Chapter Producer of the Testvote chapter: Ana Test 2, Ben Test 1, Cy Test 0 (3 votes)'"));
  const view = (await get(admin, '/admin/chapter-leadership/openings')).body.find((o) => o.id === VOTE_O);
  assert.deepEqual(view.candidates.filter((x) => x.eligible).map((x) => [x.name, x.votes]), [['Ana Test', 2], ['Ben Test', 1], ['Cy Test', 0]]);
  assert.equal(await holds(ana, VOTE_C, 'chapter'), false, 'not before the Super Admin confirms');
  for (const who of [moderator, ana]) assert.equal((await post(who, `/admin/chapter-leadership/openings/${VOTE_O}/confirm`, { application: view.winner_application })).status, 403);
  assert.equal((await post(admin, `/admin/chapter-leadership/openings/${VOTE_O}/confirm`, { application: view.winner_application })).body, true);
  assert.equal(await holds(ana, VOTE_C, 'chapter'), true);
  assert.ok(await one('select 1 from chapter_coordinators where chapter_id = ?1 and profile_id = ?2', VOTE_C, ana.id), 'Chapter Producer = coordinator');
  assert.equal((await one("select actor_id from audit_log where summary like 'Confirmed the election: Ana Test%'")).actor_id, admin.id);
  assert.equal((await ballot(ben, VOTE_C, 'chapter')).my_offer, 'runner_up');
  await post(ben, `/chapters/${VOTE_C}/leadership/offers/${VOTE_O}`, { accept: true });
  assert.equal(await holds(ben, VOTE_C, 'chapter'), true);
  assert.equal((await opening(VOTE_C, 'chapter')).state, 'done');
  assert.equal((await appOf(cy, VOTE_C, 'chapter')).status, 'declined');
});

test('a tie: the tied candidates are offered co-producing; one declines, so the Super Admin decides', async () => {
  const c = await chapter('testtie', [ana, ben, cy, dee, eve, fay]);
  for (const p of [ana, ben, cy]) { await applyAs(p, c, 'events'); await eligible(p, c, 'events'); }
  const o = (await opening(c, 'events')).id;
  await advanceOpening(env(), o, later(8));
  const b = (await ballot(dee, c, 'events')).ballot;
  const id = (name) => b.find((x) => x.name === name).application_id;
  for (const [who, name] of [[dee, 'Ana Test'], [eve, 'Ben Test'], [fay, 'Ana Test'], [cy, 'Ben Test']]) {
    assert.equal((await post(who, `/chapters/${c}/leadership/elections/${o}/vote`, { application: id(name) })).body, true);
  }
  assert.equal(await advanceOpening(env(), o, later(16)), 'offer');
  assert.equal((await ballot(ana, c, 'events')).my_offer, 'tie');
  await post(ana, `/chapters/${c}/leadership/offers/${o}`, { accept: true });
  await post(ben, `/chapters/${c}/leadership/offers/${o}`, { accept: false });
  assert.equal((await opening(c, 'events')).state, 'deciding');
  assert.equal((await opening(c, 'events')).outcome, 'tie');
  assert.equal((await post(admin, `/admin/chapter-leadership/openings/${o}/confirm`, { application: id('Ben Test') })).body, true);
  assert.equal(await holds(ben, c, 'events'), true);
});

test('fewer than 3 votes: no automatic winner; the Super Admin decides', async () => {
  const c = await chapter('testlow', [ana, ben, cy, dee]);
  for (const p of [ana, ben, cy]) { await applyAs(p, c, 'outreach'); await eligible(p, c, 'outreach'); }
  const o = (await opening(c, 'outreach')).id;
  await advanceOpening(env(), o, later(8));
  const b = (await ballot(dee, c, 'outreach')).ballot;
  await post(dee, `/chapters/${c}/leadership/elections/${o}/vote`, { application: b[0].application_id });
  await post(ana, `/chapters/${c}/leadership/elections/${o}/vote`, { application: b[0].application_id });
  assert.equal(await advanceOpening(env(), o, later(16)), 'deciding');
  assert.equal((await opening(c, 'outreach')).outcome, 'low_turnout');
  assert.equal(await holds(ana, c, 'outreach'), false, 'no automatic winner, even with the most votes');
  assert.equal((await post(admin, `/admin/chapter-leadership/openings/${o}/confirm`, { application: b[2].application_id })).body, true);
  assert.equal((await one('select status from chapter_role_applications where id = ?1', b[2].application_id)).status, 'approved');
});

test('only the Super Admin marks eligible or reads the openings: a Chapter Producer and a moderator get 403', async () => {
  const c = await chapter('testonly', [ana, ben]);
  await applyAs(ben, c, 'events');
  const a = await appOf(ben, c, 'events');
  // Ana is a Chapter Producer (coordinator) of Testvote; make her one here too.
  await post(admin, `/chapters/${c}/coordinators`, { profileId: ana.id });
  for (const who of [ana, moderator, ben]) {
    assert.equal((await post(who, `/admin/chapter-leadership/applications/${a.id}/eligible`, { eligible: true })).status, 403);
    assert.equal((await get(who, '/admin/chapter-leadership/openings')).status, 403);
  }
  assert.equal((await one('select eligible_at from chapter_role_applications where id = ?1', a.id)).eligible_at, null);
  await eligible(ben, c, 'events');
  assert.equal((await one("select actor_id from audit_log where summary like 'Made Ben Test eligible%'")).actor_id, admin.id);
});
