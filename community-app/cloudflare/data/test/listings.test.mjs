// Piece 6 on the data service: casting calls, the Job board, applications and saved listings. Each test names the
// Supabase function or row rule it checks against.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';

let w;
let n = 0;

async function person({ name = 'Test Person', handle, role = 'member', tier = 'community' } = {}) {
  const id = crypto.randomUUID();
  const token = 'tok' + String(++n).padStart(4, '0') + 'l'.repeat(40);
  handle ??= 'ls' + n;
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
const setRule = async (module, rule) => {
  await w.db.prepare('insert or ignore into community_modules (id, enabled) values (?1, 1)').bind(module).run();
  await w.db.prepare('insert or replace into module_access (module_id, rule) values (?1, ?2)').bind(module, JSON.stringify(rule)).run();
};
const clearRule = (module) => w.db.prepare('delete from module_access where module_id = ?1').bind(module).run();
const audits = async (summary) => (await w.db.prepare('select * from audit_log where summary = ?1 order by id').bind(summary).all()).results;
const notices = async (who, kind) => (await w.db.prepare('select * from notifications where profile_id = ?1 and kind = ?2 order by id').bind(who.id, kind).all()).results;
const call = (over = {}) => ({ title: 'Lead for a short', roleName: 'Mara', description: 'A quiet drama shot over two weekends.', paid: true, pay: '$200/day',
  shootDates: 'March', location: 'Queens', remote: false, applyBy: null, ...over });
const job = (over = {}) => ({ title: 'Gaffer for a music video', kind: 'gig', department: 'Lighting', rate: '$350/day', dates: 'April 3', location: 'Newark', remote: false,
  description: 'One day, small package, we provide the truck.', applyBy: null, ...over });
const reel = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';

let mod; let fil; let tal; let ana; let admin;

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  admin = await person({ name: 'Sue Admin', handle: 'sueadmin', role: 'super_admin' });
  mod = await person({ name: 'Mo Moderator', handle: 'momod', role: 'moderator' });
  fil = await person({ name: 'Fin Filmmaker', handle: 'finfilm', tier: 'filmmaker' });
  tal = await person({ name: 'Tia Talent', handle: 'tiatalent', tier: 'talent' });
  ana = await person({ name: 'Ana Reyes', handle: 'anareyes' });
});
after(() => w?.mf.dispose());

let cid;

test('posting casting calls, with the tier words and the checks (save_casting_call, posting_problems, casting_extra_problems)', async () => {
  assert.deepEqual((await post(null, '/casting-calls/save', { call: null, d: call() })).body.errors, ['Sign in first.']);
  assert.deepEqual((await post(ana, '/casting-calls/save', { call: null, d: call() })).body.errors, ['Posting casting calls starts at Collective+ Creator.']);
  assert.deepEqual((await post(fil, '/casting-calls/save', { call: null, d: call({ title: 'ab', description: 'short', paid: true, pay: '', applyBy: 'soon' }) })).body.errors,
    ['Give it a title of 3 to 100 characters.', 'Describe it in 10 characters or more.', 'Pick a closing date.', 'Say what a paid role pays.']);
  assert.deepEqual((await post(fil, '/casting-calls/save', { call: null, d: call({ roles: [{ id: 'r1', name: 'X', kind: 'hero' }, { id: 'r1', name: 'Mara' }, 'oops'], unionStatus: 'guild' }) })).body.errors,
    ['Name the role (2 to 80 characters).', 'Role 1: give it a name of 2 to 80 characters.', 'Role 1: choose the kind of role.', 'Role 2 needs a fresh start: remove it and add it again.', "Role 3 isn't readable. Remove it and add it again.", 'Choose the union status.']);
  assert.deepEqual((await post(fil, '/casting-calls/save', { call: null, d: call({ projectId: crypto.randomUUID() }) })).body.errors, ['You can only add casting calls to your own projects.']);
  await setModule('casting', false);
  assert.deepEqual((await post(fil, '/casting-calls/save', { call: null, d: call() })).body.errors, ['Casting calls are switched off right now.']);
  await setModule('casting', true);

  const made = await post(fil, '/casting-calls/save', { call: null, d: call({ roles: [{ id: 'r1', name: ' Mara ', kind: 'lead', ageRange: '30s' }, { id: 'r2', name: 'Theo' }], unionStatus: 'non_union', applyBy: '2099-01-31' }) });
  assert.equal(made.status, 200);
  cid = made.body;
  const row = (await get(tal, `/casting-calls/${cid}`)).body;
  assert.equal(row.role_name, 'Mara', 'the first role names the call');
  assert.equal(row.paid, true);
  assert.equal(row.remote, false);
  assert.equal(row.apply_by, '2099-01-31');
  assert.deepEqual(row.roles, [{ id: 'r1', name: 'Mara', kind: 'lead', ageRange: '30s', gender: '', description: '' }, { id: 'r2', name: 'Theo', kind: null, ageRange: '', gender: '', description: '' }]);
  assert.deepEqual(row.poster, { id: fil.id, handle: 'finfilm', display_name: 'Fin Filmmaker', avatar: null });
  // An AI account's calls carry what its "AI" label needs; nobody else's card changes (GUIDES-002).
  await w.db.prepare('update profiles set is_ai = 1, ai_tag = 1 where id = ?1').bind(fil.id).run();
  assert.deepEqual((await get(tal, `/casting-calls/${cid}`)).body.poster, { id: fil.id, handle: 'finfilm', display_name: 'Fin Filmmaker', avatar: null, is_ai: true, ai_tag: true, is_demo: false });
  await w.db.prepare('update profiles set is_ai = 0, ai_tag = 0 where id = ?1').bind(fil.id).run();
  assert.equal(row.featured_at, null);

  const single = (await post(fil, '/casting-calls/save', { call: null, d: call({ title: 'Background extras' }) })).body;
  assert.deepEqual((await w.db.prepare('select roles from casting_calls where id = ?1').bind(single).first()).roles,
    JSON.stringify([{ id: 'r1', name: 'Mara', kind: null, ageRange: '', gender: '', description: '' }]));
});

test('reading casting calls follows the row rules (members see casting calls, trashed members, demo rows, the switch)', async () => {
  assert.deepEqual((await get(null, '/casting-calls')).body, [], 'visitors see none');
  assert.equal((await get(ana, '/casting-calls')).body.length, 2);
  await w.db.prepare("update casting_calls set status = 'closed' where title = 'Background extras'").run();
  assert.equal((await get(ana, '/casting-calls')).body.length, 1, 'open ones by default');
  assert.equal((await get(ana, '/casting-calls?closed=1')).body.length, 2);
  await setRule('projects', { kind: 'min', tier: 'storyteller', below: 'locked' });
  assert.deepEqual((await get(ana, '/casting-calls')).body, [], 'Projects locked for the tier');
  assert.equal((await get(tal, '/casting-calls')).body.length, 1);
  await clearRule('projects');
  await setModule('casting', false);
  const off = await get(ana, '/casting-calls');
  assert.deepEqual([off.status, off.body.error], [404, 'module_off'], 'R-001: refused on the data service while off');
  assert.equal((await get(mod, '/casting-calls')).body.length, 1, 'moderators keep seeing them');
  await setModule('casting', true);
  await w.db.prepare('update casting_calls set is_demo = 1 where id = ?1').bind(cid).run();
  assert.equal((await get(ana, `/casting-calls/${cid}`)).body, null, 'demo rows only while Demo content is on');
  await setModule('demo_content', true);
  assert.equal((await get(ana, `/casting-calls/${cid}`)).body.id, cid);
  await setModule('demo_content', false);
  await w.db.prepare('update casting_calls set is_demo = 0 where id = ?1').bind(cid).run();
  await w.db.prepare('update profiles set trashed_at = ?2 where id = ?1').bind(fil.id, new Date().toISOString()).run();
  assert.equal((await get(ana, `/casting-calls/${cid}`)).body, null, "trashed members' casting calls are hidden");
  await w.db.prepare('update profiles set trashed_at = null where id = ?1').bind(fil.id).run();
});

test('applying, the role pick and the poster’s answers (apply, set_application_status, the applications row rule)', async () => {
  assert.deepEqual((await post(null, '/applications', { call: cid, message: 'I would love to read for Mara.' })).body.errors, ['Sign in to apply.']);
  assert.deepEqual((await post(tal, '/applications', { call: cid, job: cid, message: 'x' })).body.errors, ['Apply to one casting call or job at a time.']);
  assert.deepEqual((await post(ana, '/applications', { call: cid, message: 'I would love to read for Mara.' })).body.errors, ['Applying to casting calls starts at Collective+ Talent.']);
  assert.deepEqual((await post(tal, '/applications', { call: cid, message: 'I would love to read for Mara.', link: 'https://example.com/me' })).body.errors,
    ['Add a YouTube or Vimeo link to your reel, or leave it empty.']);
  assert.deepEqual((await post(tal, '/applications', { call: crypto.randomUUID(), message: 'I would love to read for Mara.' })).body.errors, ["That listing isn't here."]);
  assert.deepEqual((await post(fil, '/applications', { call: cid, message: 'I would love to read for Mara.' })).body.errors, ["That's your own listing."]);
  assert.deepEqual((await post(tal, '/applications', { call: cid, message: 'I would love to read for Mara.' })).body.errors, ["Pick the role you're applying for."]);
  assert.deepEqual((await post(tal, '/applications', { call: cid, role: 'r9', message: 'I would love to read for Mara.' })).body.errors, ['Pick one of the roles in this call.']);
  assert.deepEqual((await post(tal, '/applications', { call: cid, role: 'r1', message: 'Hi' })).body.errors, ["Write a few words about why you're right for it (10 characters or more)."]);
  const a = await post(tal, '/applications', { call: cid, role: 'r1', message: ' I would love to read for Mara. ', link: reel });
  assert.equal(a.status, 200);
  assert.deepEqual((await post(tal, '/applications', { call: cid, role: 'r2', message: 'I would love to read for Theo.' })).body.errors, ['You already applied.']);
  assert.deepEqual((await notices(fil, 'application')).map((x) => [x.actor_id, x.link]), [[tal.id, `/casting/${cid}`]]);

  const forPoster = (await get(fil, `/applications?call=${cid}`)).body;
  assert.deepEqual(forPoster.map((x) => [x.message, x.link, x.status, x.role_key, x.applicant.handle]), [['I would love to read for Mara.', reel, 'submitted', 'r1', 'tiatalent']]);
  assert.equal((await get(tal, `/applications?call=${cid}`)).body.length, 1, 'the applicant sees their own');
  assert.equal((await get(ana, `/applications?call=${cid}`)).body.length, 0, 'others don’t');
  assert.equal((await get(admin, `/applications?call=${cid}`)).body.length, 1, 'the Super Admin does');

  // Taking off a role someone applied for is refused; a moderator's edit is logged as a staff edit.
  assert.deepEqual((await post(fil, '/casting-calls/save', { call: cid, d: call({ roles: [{ id: 'r2', name: 'Theo' }] }) })).body.errors,
    ['Someone applied for a role you took off. Close that role in its notes instead.']);
  assert.deepEqual((await post(ana, '/casting-calls/save', { call: cid, d: call() })).body.errors, ["That casting call isn't yours to edit."]);
  assert.equal((await post(mod, '/casting-calls/save', { call: cid, d: call({ roles: [{ id: 'r1', name: 'Mara' }, { id: 'r2', name: 'Theo' }], pay: '$250/day', remote: true, applyBy: '2099-01-31', status: 'open' }) })).body, cid);
  const staff = (await audits('Edited the casting call Lead for a short')).at(-1);
  assert.equal(staff.area, 'content');
  assert.equal(staff.target_kind, 'casting_call');
  assert.equal(JSON.parse(staff.detail), 'Changed the pay, roles, remote');
  assert.deepEqual(JSON.parse(staff.before).remote, false);
  assert.deepEqual(JSON.parse(staff.after).remote, true);
  assert.equal('union_status' in JSON.parse(staff.after), false, 'a key left out of the form is kept as it was');
  assert.equal((await post(fil, '/casting-calls/save', { call: cid, d: call({ title: 'Lead for a short', roles: [{ id: 'r1', name: 'Mara' }, { id: 'r2', name: 'Theo' }], applyBy: '2099-01-31' }) })).status, 200);
  assert.equal((await audits('Edited the casting call Lead for a short')).length, 1, 'the poster’s own edits aren’t staff edits');

  assert.deepEqual((await post(ana, `/applications/${a.body}/status`, { status: 'shortlisted' })).body.errors, ['Only the person who posted it can answer applications.']);
  assert.deepEqual((await post(fil, `/applications/${a.body}/status`, { status: 'hired' })).body.errors, ['Casting calls use shortlisted and declined.']);
  assert.deepEqual((await post(fil, `/applications/${a.body}/status`, { status: 'maybe' })).body.errors, ['Choose a status.']);
  assert.equal((await post(fil, `/applications/${a.body}/status`, { status: 'shortlisted' })).body, true);
  assert.equal((await post(fil, `/applications/${a.body}/status`, { status: 'shortlisted' })).body, true);
  assert.deepEqual((await notices(tal, 'application_update')).map((x) => [x.detail, x.link]), [['shortlisted', `/casting/${cid}`]], 'one notice per change');
  assert.deepEqual((await post(fil, `/applications/${a.body}/status`, { status: 'withdrawn' })).body.errors, ['Only the applicant can withdraw.']);
  assert.deepEqual((await post(null, `/applications/${a.body}/status`, { status: 'withdrawn' })).body.errors, ['Only the applicant can withdraw.']);
  assert.equal((await post(tal, `/applications/${a.body}/status`, { status: 'withdrawn' })).body, true);
  assert.deepEqual((await post(fil, `/applications/${a.body}/status`, { status: 'declined' })).body.errors, ['That application was withdrawn.']);

  await w.db.prepare("update casting_calls set apply_by = '2001-01-01' where id = ?1").bind(cid).run();
  const tal2 = await person({ name: 'Tom Talent', handle: 'tomtalent', tier: 'studio' });
  assert.deepEqual((await post(tal2, '/applications', { call: cid, role: 'r1', message: 'I would love to read for Mara.' })).body.errors, ['Applications are closed.']);
  await w.db.prepare("update casting_calls set apply_by = null where id = ?1").bind(cid).run();
});

let jid;

test('the Job board: posting, reading and applying (save_job, job_extra_problems, members see the job board, apply)', async () => {
  assert.deepEqual((await post(ana, '/jobs/save', { job: null, d: job() })).body.errors, ['Posting on the Job board starts at Collective+ Creator.']);
  assert.deepEqual((await post(fil, '/jobs/save', { job: null, d: job({ kind: 'favor', rate: 'Deferred', positions: 0, payType: 'beer' }) })).body.errors,
    ['Choose paid gig or crew call.', 'The Job board is for paid work. Post unpaid roles as a project instead.', 'Hire for 1 to 50 people in one post.', 'Choose how it pays.']);
  await setModule('jobs', false);
  assert.deepEqual((await post(fil, '/jobs/save', { job: null, d: job() })).body.errors, ['The job board is switched off right now.']);
  await setModule('jobs', true);
  jid = (await post(fil, '/jobs/save', { job: null, d: job({ positions: 2, experience: 'mid' }) })).body;
  const row = (await get(ana, `/jobs/${jid}`)).body;
  assert.deepEqual({ positions: row.positions, experience: row.experience, pay_type: row.pay_type, remote: row.remote, kind: row.kind, poster: row.poster.handle },
    { positions: 2, experience: 'mid', pay_type: null, remote: false, kind: 'gig', poster: 'finfilm' });
  assert.equal((await get(ana, '/jobs')).body.length, 1);
  assert.deepEqual((await get(null, '/jobs')).body, []);

  assert.equal((await post(mod, '/jobs/save', { job: jid, d: job({ status: 'filled' }) })).body, jid);
  assert.equal(JSON.parse((await audits('Edited the job Gaffer for a music video')).at(-1).detail), 'Changed the status');
  assert.equal((await get(ana, '/jobs')).body.length, 0, 'filled jobs leave the open list');
  assert.equal((await get(ana, '/jobs?closed=1')).body.length, 1);
  assert.deepEqual((await post(ana, '/applications', { job: jid, message: 'I have a full grip truck.' })).body.errors, ['Applications are closed.']);
  await post(fil, '/jobs/save', { job: jid, d: job({ status: 'open' }) });

  assert.deepEqual((await post(ana, '/applications', { job: jid, message: 'I have a full grip truck.', link: 'http://insecure.example' })).body.errors,
    ['Add a link that starts with https://, or leave it empty.']);
  const a = await post(ana, '/applications', { job: jid, message: 'I have a full grip truck.', link: 'https://ana.example/work', role: 'r1' });
  assert.equal(a.status, 200);
  assert.equal((await w.db.prepare('select role_key from applications where id = ?1').bind(a.body).first()).role_key, null, 'jobs have no roles');
  assert.equal((await post(fil, `/applications/${a.body}/status`, { status: 'hired' })).body, true);
  assert.equal((await notices(ana, 'application_update')).at(-1).link, `/jobs/${jid}`);

  await setRule('jobs', { kind: 'min', tier: 'talent', below: 'locked' });
  const cy = await person({ name: 'Cy Ward', handle: 'cyward' });
  assert.deepEqual((await post(cy, '/applications', { job: jid, message: 'I have a full grip truck.' })).body.errors, ["The Job board isn't part of your membership."]);
  assert.deepEqual((await get(cy, '/jobs')).body, []);
  await clearRule('jobs');
});

test('the Spotlight, saved listings and your own lists (set_listing_featured, toggle_saved_listing, listMyApplications, listMyPostings)', async () => {
  assert.deepEqual((await post(fil, '/listings/featured', { call: cid, featured: true })).body.errors, ['Only the team can choose the Spotlight.']);
  assert.deepEqual((await post(mod, '/listings/featured', { featured: true })).body.errors, ['Choose one casting call or job.']);
  assert.deepEqual((await post(mod, '/listings/featured', { job: crypto.randomUUID(), featured: true })).body.errors, ["That job isn't here."]);
  assert.equal((await post(mod, '/listings/featured', { call: cid, featured: true })).body, true);
  assert.ok((await get(ana, `/casting-calls/${cid}`)).body.featured_at);
  const line = (await audits('Put the casting call Lead for a short in the Spotlight')).at(-1);
  assert.deepEqual([line.target_kind, line.target_id], ['casting_call', cid]);
  assert.equal((await post(mod, '/listings/featured', { call: cid, featured: false })).body, true);
  assert.equal((await get(ana, `/casting-calls/${cid}`)).body.featured_at, null);
  assert.equal((await audits('Took the casting call Lead for a short out of the Spotlight')).length, 1);

  assert.deepEqual((await post(null, '/saved-listings/toggle', { call: cid })).body.errors, ['Sign in to save listings.']);
  assert.deepEqual((await post(ana, '/saved-listings/toggle', { call: cid, job: jid })).body.errors, ['Save one casting call or job at a time.']);
  assert.deepEqual((await post(ana, '/saved-listings/toggle', { job: crypto.randomUUID() })).body.errors, ["That listing isn't here."]);
  assert.equal((await post(ana, '/saved-listings/toggle', { call: cid })).body, true);
  assert.equal((await post(ana, '/saved-listings/toggle', { job: jid })).body, true);
  assert.deepEqual((await get(ana, '/saved-listings')).body, [{ casting_call_id: cid, job_id: null }, { casting_call_id: null, job_id: jid }]);
  assert.equal((await post(ana, '/saved-listings/toggle', { job: jid })).body, false);
  assert.deepEqual((await get(ana, '/saved-listings')).body, [{ casting_call_id: cid, job_id: null }]);
  assert.deepEqual((await get(null, '/saved-listings')).body, []);

  const mine = (await get(ana, '/applications/mine')).body;
  assert.deepEqual(mine.map((x) => [x.status, x.call, x.job]), [['hired', null, { id: jid, title: 'Gaffer for a music video' }]]);
  const tals = (await get(tal, '/applications/mine')).body;
  assert.deepEqual(tals.map((x) => [x.status, x.role_key, x.call.id, x.call.roles.length]), [['withdrawn', 'r1', cid, 2]]);

  const postings = (await get(fil, '/my-postings')).body;
  assert.deepEqual(postings.calls.map((c) => c.title).sort(), ['Background extras', 'Lead for a short']);
  assert.deepEqual(postings.jobs.map((j) => j.id), [jid]);
  assert.deepEqual(postings.applicants, { [jid]: 1 }, 'withdrawn applications don’t count');
  assert.deepEqual((await get(null, '/my-postings')).body, { calls: [], jobs: [], applicants: {} });
});

// Joey, Nov 28: "when the original casting call, job, project is deleted it's removed from saved". There is no delete
// button for these today; they go when a Room, a demo set or an account is removed. The saves go with them.
test('a deleted casting call or job leaves Saved with it (saved_listings on delete cascade)', async () => {
  const c2 = (await post(fil, '/casting-calls/save', { call: null, d: call({ title: 'Gone soon', applyBy: '2099-01-31' }) })).body;
  const j2 = (await post(fil, '/jobs/save', { job: null, d: job({ title: 'Also gone soon' }) })).body;
  assert.equal((await post(ana, '/saved-listings/toggle', { call: c2 })).body, true);
  assert.equal((await post(ana, '/saved-listings/toggle', { job: j2 })).body, true);
  await w.db.prepare('delete from casting_calls where id = ?1').bind(c2).run();
  await w.db.prepare('delete from jobs where id = ?1').bind(j2).run();
  const left = (await get(ana, '/saved-listings')).body;
  assert.ok(!left.some((r) => r.casting_call_id === c2 || r.job_id === j2), 'no save points at a deleted listing');
  assert.equal((await w.db.prepare('select count(*) as n from saved_listings where casting_call_id = ?1 or job_id = ?2').bind(c2, j2).first()).n, 0);
});
