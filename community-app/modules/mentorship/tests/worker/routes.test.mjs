// mentorship's routes in the real Worker (Miniflare), with every migration applied.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';

let w;
const session = async (role, tier = 'community', name) => {
  const id = crypto.randomUUID();
  await w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, tier) values (?1, ?2, ?3, ?4, ?5, ?6)')
    .bind(id, `${role}.${id.slice(0, 6)}@example.test`, name ?? 'Test ' + role, 'h' + id.slice(0, 8), role, tier).run();
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();
  return { id, token };
};
const setSwitch = (on) => w.db.prepare("insert into community_modules (id, enabled) values ('mentorship', ?1) on conflict (id) do update set enabled = excluded.enabled").bind(on ? 1 : 0).run();
const B = '/m/mentorship';
const post = (path, token, body = {}) => w.call(`${B}${path}`, { method: 'POST', token, body });

/** A mentor the team has approved. */
async function mentor(admin, capacity = 2, name = 'Mara Okafor') {
  const m = await session('member', 'studio', name);
  assert.equal((await post('/mentors/me', m.token, { topics: ['Directing', 'Casting'], roles: ['Director'], bio: 'Indie director', capacity })).body.status, 'pending');
  assert.equal((await post(`/manage/mentors/${m.id}`, admin.token, { status: 'approved' })).status, 200);
  return m;
}

before(async () => { w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } }); });
after(() => w?.mf.dispose());

test('with no switch row everyone gets module_off, the team too; Community is refused once it is on', async () => {
  const m = await session('member', 'talent');
  const admin = await session('super_admin');
  assert.equal((await w.call(`${B}/mentors`, { token: m.token })).body.error, 'module_off');
  assert.equal((await w.call(`${B}/manage`, { token: admin.token })).body.error, 'module_off');
  await setSwitch(true);
  assert.equal((await w.call(`${B}/mentors`, { token: m.token })).status, 200);
  const c = await session('member', 'community');
  assert.equal((await w.call(`${B}/mentors`, { token: c.token })).body.error, 'level_needed');
});

test('a new mentor waits for the team; once approved they are listed (with topic search); approval is audited', async () => {
  await setSwitch(true);
  const admin = await session('moderator');
  const m = await session('member', 'studio', 'Pending Mentor');
  const viewer = await session('member', 'storyteller');
  await post('/mentors/me', m.token, { topics: ['Editing'], capacity: 1 });
  assert.ok(!(await w.call(`${B}/mentors`, { token: viewer.token })).body.mentors.some((x) => x.id === m.id), 'not listed while pending');
  await post(`/manage/mentors/${m.id}`, admin.token, { status: 'approved' });
  assert.ok((await w.call(`${B}/mentors?topic=edit`, { token: viewer.token })).body.mentors.some((x) => x.id === m.id));
  assert.ok(!(await w.call(`${B}/mentors?topic=sound`, { token: viewer.token })).body.mentors.some((x) => x.id === m.id));
  assert.equal((await post('/mentors/me', m.token, { topics: ['Editing', 'Color'] })).body.status, 'approved', 'an edit keeps the approval');
  assert.ok((await w.db.prepare("select count(*) as n from audit_log where area = 'mentorship'").first()).n >= 1);
  assert.equal((await post(`/manage/mentors/${m.id}`, viewer.token, { status: 'removed' })).status, 403, 'members can’t manage');
});

test('request, accept, shared thread, check-in, end: the full pairing', async () => {
  await setSwitch(true);
  const admin = await session('super_admin');
  const m = await mentor(admin, 1);
  const rosa = await session('member', 'storyteller', 'Rosa Vega');
  const sam = await session('member', 'talent', 'Sam Lee');
  assert.equal((await post('/requests', rosa.token, { mentorId: m.id, note: '' })).body.error, 'note_needed');
  const r = await post('/requests', rosa.token, { mentorId: m.id, note: 'Prepping my first short' });
  assert.equal(r.status, 201);
  assert.equal((await post('/requests', rosa.token, { mentorId: m.id, note: 'Again' })).body.error, 'already_asked');
  const samReq = await post('/requests', sam.token, { mentorId: m.id, note: 'Me too' });
  assert.equal((await post(`/requests/${r.body.id}/accept`, rosa.token)).status, 404, 'only the mentor accepts');
  const accepted = await post(`/requests/${r.body.id}/accept`, m.token);
  assert.equal(accepted.body.status, 'accepted');
  assert.equal((await post(`/requests/${samReq.body.id}/accept`, m.token)).body.error, 'mentor_full');
  assert.ok(!(await w.call(`${B}/mentors`, { token: sam.token })).body.mentors.some((x) => x.id === m.id), 'a full mentor is not listed');

  const pair = accepted.body.pairId;
  const thread = await w.call(`${B}/pairs/${pair}`, { token: m.token });
  assert.deepEqual([thread.body.you, thread.body.canWrite, thread.body.messages[0].body], ['mentor', true, 'Prepping my first short']);
  assert.equal((await post(`/pairs/${pair}/messages`, rosa.token, { body: 'Thank you!' })).status, 201);
  assert.equal((await w.call(`${B}/pairs/${pair}`, { token: sam.token })).status, 404, 'outsiders can’t read it');
  const ci = await post(`/pairs/${pair}/checkin`, rosa.token, { everyDays: 7 });
  assert.equal(ci.body.checkinEveryDays, 7);
  const me = await w.call(`${B}/me`, { token: rosa.token });
  assert.deepEqual([me.body.pairs[0].you, me.body.pairs[0].mentor.name], ['mentee', 'Mara Okafor']);
  assert.equal((await post(`/pairs/${pair}/end`, rosa.token, { reason: 'Finished the script' })).body.status, 'ended');
  assert.equal((await post(`/pairs/${pair}/messages`, rosa.token, { body: 'One more' })).body.error, 'pair_ended');
});

test('blocks: a blocked member can’t find or ask the mentor, and a block mid-pairing stops the thread', async () => {
  await setSwitch(true);
  const admin = await session('super_admin');
  const m = await mentor(admin, 3, 'Block Tester');
  const a = await session('member', 'storyteller');
  const b = await session('member', 'storyteller');
  await w.db.prepare('insert into member_blocks (blocker_id, blocked_id) values (?1, ?2)').bind(m.id, a.id).run();
  assert.ok(!(await w.call(`${B}/mentors`, { token: a.token })).body.mentors.some((x) => x.id === m.id));
  assert.equal((await post('/requests', a.token, { mentorId: m.id, note: 'Hi' })).status, 404);
  const r = await post('/requests', b.token, { mentorId: m.id, note: 'Hi' });
  const { body: { pairId } } = await post(`/requests/${r.body.id}/accept`, m.token);
  await w.db.prepare('insert into member_blocks (blocker_id, blocked_id) values (?1, ?2)').bind(b.id, m.id).run();
  assert.equal((await post(`/pairs/${pairId}/messages`, m.token, { body: 'Hello?' })).body.error, 'blocked');
  assert.equal((await w.call(`${B}/pairs/${pairId}`, { token: b.token })).body.canWrite, false);
});

test('hidden members never appear; "nobody can message me" stops requests; at most three requests wait at once', async () => {
  await setSwitch(true);
  const admin = await session('super_admin');
  const quiet = await mentor(admin, 2, 'Quiet Mentor');
  const away = await mentor(admin, 2, 'Away Mentor');
  const asker = await session('member', 'storyteller');
  await w.db.prepare("insert into account_settings (profile_id, who_can_message) values (?1, 'nobody') on conflict (profile_id) do update set who_can_message = 'nobody'").bind(quiet.id).run();
  assert.equal((await post('/requests', asker.token, { mentorId: quiet.id, note: 'Hi' })).body.error, 'not_accepting');
  await w.db.prepare('update profiles set trashed_at = ?2 where id = ?1').bind(away.id, new Date().toISOString()).run();
  assert.ok(!(await w.call(`${B}/mentors`, { token: asker.token })).body.mentors.some((x) => x.id === away.id));
  assert.equal((await post('/requests', asker.token, { mentorId: away.id, note: 'Hi' })).status, 404);
  const many = [];
  for (let i = 0; i < 4; i += 1) many.push(await mentor(admin, 2, `Mentor ${i}`));
  for (let i = 0; i < 3; i += 1) assert.equal((await post('/requests', asker.token, { mentorId: many[i].id, note: 'Hi' })).status, 201);
  assert.equal((await post('/requests', asker.token, { mentorId: many[3].id, note: 'Hi' })).body.error, 'too_many_requests');
});

test('reports reach the team, who can read the thread only while it is reported, end the pairing and close the report; all audited', async () => {
  await setSwitch(true);
  const admin = await session('super_admin');
  const mod = await session('moderator', 'community');
  const m = await mentor(admin, 2, 'Reported Mentor');
  const mentee = await session('member', 'storyteller');
  const r = await post('/requests', mentee.token, { mentorId: m.id, note: 'Hi' });
  const { body: { pairId } } = await post(`/requests/${r.body.id}/accept`, m.token);
  const early = await w.call(`${B}/pairs/${pairId}`, { token: mod.token });
  assert.deepEqual([early.status, early.body.error], [403, 'report_needed'], 'the team can’t read a thread nobody reported');
  assert.equal((await post(`/pairs/${pairId}/report`, mentee.token, { reason: 'Rude messages' })).status, 201);
  const managed = await w.call(`${B}/manage`, { token: mod.token });
  const report = managed.body.reports.find((x) => x.pairId === pairId);
  assert.equal(report.reason, 'Rude messages');
  const read = await w.call(`${B}/pairs/${pairId}`, { token: mod.token });
  assert.deepEqual([read.body.you, read.body.canWrite], ['team', false]);
  assert.equal((await post(`/pairs/${pairId}/end`, mod.token, { reason: 'Report upheld' })).body.status, 'ended');
  assert.equal((await post(`/manage/reports/${report.id}/close`, mod.token)).status, 200);
  const audit = await w.db.prepare("select summary from audit_log where area = 'mentorship' and actor_id = ?1 order by id").bind(mod.id).all();
  assert.deepEqual(audit.results.map((x) => x.summary), ['Read a reported mentorship thread', 'Ended a mentorship pairing', 'Closed a mentorship report']);
});

test('once the report is closed, the team can no longer read the thread', async () => {
  await setSwitch(true);
  const admin = await session('super_admin');
  const m = await mentor(admin, 2, 'Closed Report Mentor');
  const mentee = await session('member', 'storyteller');
  const r = await post('/requests', mentee.token, { mentorId: m.id, note: 'Hi' });
  const { body: { pairId } } = await post(`/requests/${r.body.id}/accept`, m.token);
  await post(`/pairs/${pairId}/report`, m.token, { reason: 'Check please' });
  assert.equal((await w.call(`${B}/pairs/${pairId}`, { token: admin.token })).status, 200);
  const report = (await w.call(`${B}/manage`, { token: admin.token })).body.reports.find((x) => x.pairId === pairId);
  await post(`/manage/reports/${report.id}/close`, admin.token);
  assert.equal((await w.call(`${B}/pairs/${pairId}`, { token: admin.token })).status, 403);
  assert.equal((await post(`/pairs/${pairId}/end`, admin.token, { reason: 'Team ended it' })).body.status, 'ended', 'the team can still end a pairing');
});
