// The Members page extras, connections and member location on the data service. Each test names the Supabase rule or
// function it checks against (20261116140000_members_directory.sql, 20261117730000_role_group_counts.sql,
// 20261117120000_connections_module.sql, 20261117710000_member_places.sql).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { placeDisplay, countryName, placeProblem } from '../src/rules/places.js';

let w;
let n = 0;

async function person({ name = 'Test Person', handle, role = 'member', extra = {}, settings = {} } = {}) {
  const id = crypto.randomUUID();
  const token = 'ppl' + String(++n).padStart(4, '0') + 'z'.repeat(40);
  handle ??= 'person' + n;
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, ?5, ?6)').bind(id, `${handle}@example.test`, name, handle, role, ''),
    w.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  for (const [k, v] of Object.entries(extra)) await w.db.prepare(`update profiles set ${k} = ?2 where id = ?1`).bind(id, v).run();
  for (const [k, v] of Object.entries(settings)) await w.db.prepare(`update account_settings set ${k} = ?2 where profile_id = ?1`).bind(id, v).run();
  return { id, token, handle, name };
}
/** Many plain profiles at once (no sessions), for the limits. */
async function crowd(count) {
  const ids = Array.from({ length: count }, () => crypto.randomUUID());
  await w.db.batch(ids.map((id, i) => w.db.prepare('insert into profiles (id, email, display_name, handle) values (?1, ?2, ?3, ?4)')
    .bind(id, `crowd${n}-${i}@example.test`, `Crowd ${i}`, `crowd${n}x${i}`)));
  n++;
  return ids;
}
const post = (path, who, body) => w.call(path, { method: 'POST', token: who?.token, body });
const get = (path, who) => w.call(path, { token: who?.token });
const refused = (r, words) => { assert.equal(r.status, 400, JSON.stringify(r.body)); assert.deepEqual(r.body.errors, [words]); };
const audits = async (summary) => (await w.db.prepare('select * from audit_log where summary = ?1').bind(summary).all()).results;
const notices = async (who, kind) => (await w.db.prepare('select * from notifications where profile_id = ?1 and kind = ?2').bind(who.id, kind).all()).results;
const setModule = (id, on) => w.db.prepare('insert into community_modules (id, enabled) values (?1, ?2) on conflict (id) do update set enabled = excluded.enabled').bind(id, on ? 1 : 0).run();
const connect = (a, b) => post('/connections/request', a, { member: b.id });

let admin; let mod; let ana; let ben; let guide;

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  // These tests start from switches with no row (0007_module_rows.sql now seeds them), as the private.*_on rules read it.
  await w.db.prepare("delete from community_modules where id in ('connections')").run();
  await w.db.batch([
    w.db.prepare("insert into role_categories (id, label, sort_order) values ('filmmaker', 'Filmmaker', 1), ('actor', 'Actor', 2)"),
    w.db.prepare(`insert into roles (id, label, category_id) values ('director', 'Director', 'filmmaker'), ('writer', 'Writer', 'filmmaker'), ('actor', 'Actor', 'actor')`),
  ]);
  admin = await person({ name: 'Joey Admin', handle: 'joeyadmin', role: 'super_admin' });
  mod = await person({ name: 'Mo Moderator', handle: 'momod', role: 'moderator' });
  ana = await person({ name: 'Ana Reyes', handle: 'anareyes' });
  ben = await person({ name: 'Ben Ito', handle: 'benito' });
  guide = await person({ name: 'Gia Guide', handle: 'giaguide', extra: { is_ai: 1 } });
});
after(() => w?.mf.dispose());

// Directory ---------------------------------------------------------------------------------------------------

test('saved members: own list only, newest first, with toggle_member_bookmark\'s checks and its 500 limit', async () => {
  refused(await post('/directory/saved/toggle', null, { member: ben.id }), 'Sign in to save members.');
  refused(await post('/directory/saved/toggle', ana, { member: ana.id }), 'You can\'t save yourself.');
  refused(await post('/directory/saved/toggle', ana, { member: crypto.randomUUID() }), 'That member isn\'t here.');
  assert.equal((await post('/directory/saved/toggle', ana, { member: ben.id })).body, true);
  await new Promise((r) => setTimeout(r, 5));
  assert.equal((await post('/directory/saved/toggle', ana, { member: mod.id })).body, true);
  assert.deepEqual((await get('/directory/saved', ana)).body, [{ member_id: mod.id }, { member_id: ben.id }]);
  assert.deepEqual((await get('/directory/saved', ben)).body, [], '"members see their own saved members"');
  assert.deepEqual((await get('/directory/saved', null)).body, []);
  assert.equal((await post('/directory/saved/toggle', ana, { member: ben.id })).body, false, 'saving again unsaves');
  const many = await crowd(500);
  const cy = await person({ name: 'Cy Park' });
  await w.db.batch(many.map((id) => w.db.prepare('insert into member_bookmarks (owner_id, member_id) values (?1, ?2)').bind(cy.id, id)));
  refused(await post('/directory/saved/toggle', cy, { member: ben.id }), 'You can save up to 500 members.');
  assert.equal((await post('/directory/saved/toggle', cy, { member: many[0] })).body, false, 'unsaving still works at the limit');
  await w.db.prepare('update profiles set trashed_at = ?2 where id = ?1').bind(cy.id, new Date().toISOString()).run();
  refused(await post('/directory/saved/toggle', cy, { member: ben.id }), 'Sign in to save members.', 'private.is_active_member');
});

test('Member Spotlight: signed-in readers, team picks, the 200-character line and the audit lines (save/remove_member_spotlight)', async () => {
  refused(await post('/directory/spotlight', ana, { member: ben.id, blurb: 'Great DP' }), 'Only the team can choose the spotlight.');
  refused(await post('/directory/spotlight', mod, { member: guide.id, blurb: 'Hi' }), 'That member isn\'t here.');
  refused(await post('/directory/spotlight', mod, { member: ben.id, blurb: 'x'.repeat(201) }), 'Keep the line under 200 characters.');
  assert.equal((await post('/directory/spotlight', mod, { member: ben.id, blurb: '  Shot three shorts this fall  ' })).status, 200);
  assert.equal((await post('/directory/spotlight', admin, { member: ana.id, blurb: '' })).status, 200);
  assert.equal((await post('/directory/spotlight', mod, { member: ben.id, blurb: 'New line' })).status, 200, 'saving again changes the line');
  assert.deepEqual((await get('/directory/spotlight', ana)).body, [{ member_id: ben.id, blurb: 'New line' }, { member_id: ana.id, blurb: '' }]);
  assert.deepEqual((await get('/directory/spotlight', null)).body, [], '"members see the spotlight"');
  const put = await audits('Put Ben Ito in the Member Spotlight');
  assert.equal(put.length, 2);
  assert.equal(put[0].area, 'site');
  assert.equal(put[0].target_kind, 'member');
  assert.equal(put[0].target_id, ben.id);
  refused(await post('/directory/spotlight/remove', ana, { member: ben.id }), 'Only the team can choose the spotlight.');
  await post('/directory/spotlight/remove', mod, { member: ben.id });
  await post('/directory/spotlight/remove', mod, { member: ben.id });
  assert.equal((await audits('Took a member out of the Member Spotlight')).length, 1, 'only a real removal is logged');
});

test('verified checks: the team only, people only, logged both ways (set_member_verified)', async () => {
  refused(await post('/directory/verified', ana, { member: ben.id, verified: true }), 'Only the team can verify members.');
  refused(await post('/directory/verified', mod, { member: guide.id, verified: true }), 'That member isn\'t here.');
  await post('/directory/verified', mod, { member: ben.id, verified: true });
  await post('/directory/verified', mod, { member: ben.id, verified: true });
  assert.equal((await w.db.prepare('select count(*) as n from member_verifications where member_id = ?1').bind(ben.id).first()).n, 1);
  assert.equal((await audits('Verified Ben Ito')).length, 2);
  await post('/directory/verified', admin, { member: ben.id, verified: false });
  assert.equal(await w.db.prepare('select 1 from member_verifications where member_id = ?1').bind(ben.id).first(), null);
  assert.equal((await audits('Removed the verified check from Ben Ito')).length, 1);
});

test('availability: your own, one of three values or none (save_my_availability and the profiles read)', async () => {
  refused(await post('/directory/availability', null, { availability: 'open' }), 'Sign in to set your availability.');
  refused(await post('/directory/availability', ana, { availability: 'busy' }), 'Choose Available for work, Open to collaborate or Not available.');
  assert.equal((await post('/directory/availability', ana, { availability: 'open' })).status, 200);
  assert.deepEqual((await get('/directory/availability', ana)).body, { availability: 'open' });
  await post('/directory/availability', ana, { availability: null });
  assert.deepEqual((await get('/directory/availability', ana)).body, { availability: null });
  assert.equal((await get('/directory/availability', null)).body, null);
});

test('stats threshold: the Super Admin only, 0 to 1,000,000 (save_directory_settings)', async () => {
  refused(await post('/directory/settings', mod, { stats_min: 10 }), 'Only the Super Admin can change this.');
  refused(await post('/directory/settings', admin, { stats_min: -1 }), 'Choose a number from 0 up.');
  refused(await post('/directory/settings', admin, { stats_min: 2.5 }), 'Choose a number from 0 up.');
  refused(await post('/directory/settings', admin, {}), 'Choose a number from 0 up.');
  assert.equal((await post('/directory/settings', admin, { stats_min: 75 })).status, 200);
  assert.equal((await w.db.prepare('select stats_min from directory_settings where id = 1').first()).stats_min, 75);
});

test('role group counts: signed in, each person once per group, no AI guides, demo people only when they count (role_group_counts)', async () => {
  assert.equal((await post('/directory/role-group-counts', null, { groups: {} })).status, 401);
  refused(await post('/directory/role-group-counts', ana, { groups: ['director'] }), 'Send the groups as an object of role lists.');
  refused(await post('/directory/role-group-counts', ana, { groups: Object.fromEntries(Array.from({ length: 41 }, (_, i) => ['g' + i, []])) }), 'Ask for 40 groups at most.');
  refused(await post('/directory/role-group-counts', ana, { groups: { a: Array(81).fill('director') } }), 'Each group is a list of at most 80 roles.');
  refused(await post('/directory/role-group-counts', ana, { groups: { a: 'director' } }), 'Each group is a list of at most 80 roles.');
  const both = await person({ name: 'Dee Both' });
  const gone = await person({ name: 'Tess Trash', extra: { trashed_at: '2026-11-01T00:00:00.000Z' } });
  const demo = await person({ name: 'Demo Dan', extra: { is_demo: 1 } });
  const role = (p, id, rank) => w.db.prepare('insert into profile_roles (profile_id, role_id, rank) values (?1, ?2, ?3)').bind(p.id, id, rank);
  await w.db.batch([role(both, 'director', 1), role(both, 'writer', 2), role(ana, 'writer', 1), role(guide, 'director', 1), role(gone, 'director', 1), role(demo, 'director', 1)]);
  const counts = async () => (await post('/directory/role-group-counts', ana, { groups: { filmmakers: ['director', 'writer'], actors: ['actor'] } })).body;
  assert.deepEqual(await counts(), { filmmakers: 2, actors: 0 });
  await setModule('demo_content', true);
  assert.deepEqual(await counts(), { filmmakers: 2, actors: 0 }, 'demo people count only when the Super Admin says so');
  await w.db.prepare('insert or replace into demo_settings (id, count_in_stats) values (1, 1)').run();
  assert.deepEqual(await counts(), { filmmakers: 3, actors: 0 }, 'private.demo_counts');
  await setModule('demo_content', false);
  assert.deepEqual(await counts(), { filmmakers: 2, actors: 0 });
});

// Connections -------------------------------------------------------------------------------------------------

test('connections are off until switched on: a missing row means off (private.connections_on)', async () => {
  assert.deepEqual((await get('/connections/on')).body, { on: false });
  refused(await connect(ana, ben), 'Connections are switched off right now.');
  await w.db.prepare("insert into connections (requester_id, addressee_id, pair_key) values (?1, ?2, ?3)").bind(mod.id, admin.id, [mod.id, admin.id].sort().join(':')).run();
  assert.deepEqual((await get('/connections', mod)).body, [], 'nothing shows while the module is off');
  assert.deepEqual((await get('/connections/mine', mod)).body, { connections: [], received: [], sent: [] });
  await setModule('connections', true);
  assert.deepEqual((await get('/connections/on')).body, { on: true });
  assert.equal((await get('/connections', mod)).body.length, 1);
});

test('asking: the checks in send_connection_request\'s order, one notice, asking twice changes nothing, asking back connects', async () => {
  refused(await post('/connections/request', null, { member: ben.id }), 'Sign in to connect with members.');
  refused(await connect(ana, ana), 'You can\'t connect with yourself.');
  refused(await post('/connections/request', ana, {}), 'You can\'t connect with yourself.');
  refused(await post('/connections/request', ana, { member: crypto.randomUUID() }), 'That member isn\'t here.');
  refused(await connect(ana, guide), 'Guides don\'t take connection requests.');
  const rex = await person({ name: 'Rex Blocked' });
  await w.db.prepare('insert into member_blocks (blocker_id, blocked_id) values (?1, ?2)').bind(rex.id, ana.id).run();
  refused(await connect(ana, rex), 'You can\'t connect with this member.');

  assert.equal((await connect(ana, ben)).body, 'sent');
  const sent = await notices(ben, 'connection_request');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].actor_id, ana.id);
  assert.equal(sent[0].link, '/connections/received', 'private.notify_link');
  assert.equal((await connect(ana, ben)).body, 'sent');
  assert.equal((await notices(ben, 'connection_request')).length, 1, 'asking twice sends nothing new');
  assert.equal((await w.db.prepare('select count(*) as n from connection_sends where requester_id = ?1').bind(ana.id).first()).n, 1);
  const row = (await get('/connections', ben)).body.find((r) => r.requester_id === ana.id);
  assert.deepEqual(Object.keys(row).sort(), ['addressee_id', 'id', 'requester_id', 'status']);
  assert.equal(row.status, 'pending');
  assert.deepEqual((await get('/connections/pending-count', ben)).body, { count: 1 });
  assert.deepEqual((await get('/connections/pending-count', ana)).body, { count: 0 });
  assert.equal((await connect(ben, ana)).body, 'connected', 'they asked you first: asking back accepts');
  const accepted = await notices(ana, 'connection_accepted');
  assert.equal(accepted.length, 1);
  assert.equal(accepted[0].link, '/connections');
  assert.equal((await connect(ana, ben)).body, 'connected');
  assert.equal(await w.db.prepare('select pair_key from connections where requester_id = ?1 and addressee_id = ?2').bind(ana.id, ben.id).first().then((r) => r.pair_key),
    [ana.id, ben.id].sort().join(':'));
});

test('declining is quiet: the asker still sees it waiting, asking again within 30 days sends nothing (answer_connection_request)', async () => {
  const kim = await person({ name: 'Kim Asker' });
  const lou = await person({ name: 'Lou Asked' });
  await connect(kim, lou);
  const req = (await get('/connections', lou)).body.find((r) => r.requester_id === kim.id);
  refused(await post('/connections/answer', null, { request: req.id, accept: true }), 'Sign in to answer requests.');
  refused(await post('/connections/answer', kim, { request: req.id, accept: true }), 'That request isn\'t waiting any more.', 'only the person asked can answer');
  refused(await post('/connections/answer', lou, { request: 'nope', accept: true }), 'That request isn\'t waiting any more.');
  assert.equal((await post('/connections/answer', lou, { request: req.id, accept: false })).body, 'none');
  assert.equal((await notices(lou, 'connection_request')).length, 0, 'the notice has nothing left to answer');
  assert.equal((await get('/connections', kim)).body.find((r) => r.id === req.id).status, 'declined');
  assert.equal((await get('/connections', lou)).body.find((r) => r.id === req.id), undefined);
  assert.deepEqual((await get('/connections/mine', kim)).body.sent.map((e) => e.requestId), [req.id]);
  assert.deepEqual((await get('/connections/mine', lou)).body.received, []);
  assert.equal((await connect(kim, lou)).body, 'sent');
  assert.equal((await notices(lou, 'connection_request')).length, 0);
  assert.equal((await w.db.prepare('select count(*) as n from connection_sends where requester_id = ?1').bind(kim.id).first()).n, 1, 'nothing is sent');
  refused(await post('/connections/answer', lou, { request: req.id, accept: true }), 'That request isn\'t waiting any more.');
  // After 30 days, asking again is a new request with a new notice.
  await w.db.prepare('update connections set declined_at = ?2 where id = ?1').bind(req.id, new Date(Date.now() - 31 * 86400e3).toISOString()).run();
  await w.db.prepare('update connections set last_notice_at = ?2 where id = ?1').bind(req.id, new Date(Date.now() - 31 * 86400e3).toISOString()).run();
  assert.equal((await connect(kim, lou)).body, 'sent');
  assert.equal((await notices(lou, 'connection_request')).length, 1);
  assert.equal((await post('/connections/answer', lou, { request: req.id, accept: true })).body, 'connected');
  assert.equal((await notices(kim, 'connection_accepted')).length, 1);
});

test('withdrawing and removing (remove_connection): withdrawn stays on record, asking again soon stays quiet', async () => {
  refused(await post('/connections/remove', null, { member: ben.id }), 'Sign in to manage your connections.');
  const max = await person({ name: 'Max Withdraw' });
  const ned = await person({ name: 'Ned Target' });
  assert.equal((await post('/connections/remove', max, { member: ned.id })).body, false, 'nothing to remove');
  await connect(max, ned);
  assert.equal((await post('/connections/remove', ned, { member: max.id })).body, false, 'the person asked can\'t withdraw it');
  assert.equal((await post('/connections/remove', max, { member: ned.id })).body, true);
  assert.equal((await w.db.prepare('select status from connections where requester_id = ?1').bind(max.id).first()).status, 'withdrawn');
  assert.equal((await notices(ned, 'connection_request')).length, 0);
  assert.deepEqual((await get('/connections', ned)).body.filter((r) => r.requester_id === max.id), [], 'withdrawn requests show to no one');
  assert.equal((await connect(max, ned)).body, 'sent');
  assert.equal((await notices(ned, 'connection_request')).length, 0, 'one notice per person asking, per 30 days');
  assert.equal((await post('/connections/answer', ned, { request: (await get('/connections', ned)).body.find((r) => r.requester_id === max.id).id, accept: true })).body, 'connected');
  assert.equal((await post('/connections/remove', ned, { member: max.id })).body, true, 'either person can end a connection');
  assert.equal(await w.db.prepare('select 1 from connections where requester_id = ?1').bind(max.id).first(), null);
});

test('limits: 100 waiting, 50 a day, 3 to one person in 30 days (send_connection_request)', async () => {
  const busy = await person({ name: 'Busy Bea' });
  const them = await crowd(101);
  await w.db.batch(them.slice(0, 100).map((id, i) => w.db.prepare('insert into connections (requester_id, addressee_id, pair_key, status) values (?1, ?2, ?3, ?4)')
    .bind(busy.id, id, [busy.id, id].sort().join(':'), i % 2 ? 'pending' : 'declined')));
  refused(await post('/connections/request', busy, { member: them[100] }), 'You have 100 requests waiting. Withdraw some under Connections, Sent, before you send more.');

  const keen = await person({ name: 'Keen Kai' });
  await w.db.batch(them.slice(0, 50).map((id) => w.db.prepare('insert into connection_sends (requester_id, addressee_id, created_at) values (?1, ?2, ?3)').bind(keen.id, id, new Date().toISOString())));
  refused(await post('/connections/request', keen, { member: them[100] }), 'That\'s a lot of requests for one day. Try again tomorrow.');
  await w.db.prepare('update connection_sends set created_at = ?2 where requester_id = ?1').bind(keen.id, new Date(Date.now() - 2 * 86400e3).toISOString()).run();
  assert.equal((await post('/connections/request', keen, { member: them[100] })).body, 'sent', 'yesterday\'s sends don\'t count');

  const fond = await person({ name: 'Fond Fay' });
  const dear = await person({ name: 'Dear Dot' });
  await w.db.batch([1, 2, 3].map(() => w.db.prepare('insert into connection_sends (requester_id, addressee_id, created_at) values (?1, ?2, ?3)').bind(fond.id, dear.id, new Date(Date.now() - 86400e3).toISOString())));
  refused(await connect(fond, dear), 'You\'ve asked Dear Dot a few times lately. Try again in a few weeks.');
});

test('demo people accept at once and hide with demo content (private.connection_shows)', async () => {
  const dana = await person({ name: 'Demo Dana', extra: { is_demo: 1 } });
  const eve = await person({ name: 'Eve Real' });
  refused(await connect(eve, dana), 'That member isn\'t here.');
  await setModule('demo_content', true);
  assert.equal((await connect(eve, dana)).body, 'connected');
  const note = await notices(eve, 'connection_accepted');
  assert.equal(note.length, 1);
  assert.equal(note[0].actor_id, dana.id);
  assert.equal((await get('/connections/mine', eve)).body.connections[0].member.isDemo, true);
  await setModule('demo_content', false);
  assert.deepEqual((await get('/connections/mine', eve)).body.connections, []);
  assert.deepEqual((await get('/connections', eve)).body, []);
});

test('blocks and the trash hide a connection from both people (private.connection_shows)', async () => {
  const fay = await person({ name: 'Fay One' });
  const gus = await person({ name: 'Gus Two' });
  await connect(fay, gus);
  await connect(gus, fay);
  assert.equal((await get('/connections', fay)).body.length, 1);
  await w.db.prepare('insert into member_blocks (blocker_id, blocked_id) values (?1, ?2)').bind(gus.id, fay.id).run();
  assert.deepEqual((await get('/connections', fay)).body, []);
  await w.db.prepare('delete from member_blocks where blocker_id = ?1').bind(gus.id).run();
  await w.db.prepare('update profiles set trashed_at = ?2 where id = ?1').bind(gus.id, new Date().toISOString()).run();
  assert.deepEqual((await get('/connections/mine', fay)).body.connections, []);
});

test('my_connections: three lists, newest first, in the shape the app maps (hidden locations stay hidden)', async () => {
  const hub = await person({ name: 'Hub Person' });
  const a = await person({ name: 'Ada Friend', extra: { location: 'Newark, NJ', avatar: JSON.stringify({ url: 'https://x.test/a.jpg', focusX: 50, focusY: 50, zoom: 1 }) } });
  const b = await person({ name: 'Bo Asks', extra: { location: 'Queens, NY' }, settings: { show_location: 0 } });
  const c = await person({ name: 'Cal Asked' });
  await w.db.prepare('insert into profile_roles (profile_id, role_id, rank) values (?1, ?2, 2), (?1, ?3, 1)').bind(a.id, 'writer', 'actor').run();
  await connect(hub, a); await connect(a, hub);
  await connect(b, hub);
  await connect(hub, c);
  const mine = (await get('/connections/mine', hub)).body;
  assert.equal(mine.connections.length, 1);
  assert.deepEqual(mine.connections[0].member, {
    id: a.id, handle: a.handle, displayName: 'Ada Friend', avatar: { url: 'https://x.test/a.jpg', focusX: 50, focusY: 50, zoom: 1 },
    location: 'Newark, NJ', isDemo: false, roles: ['actor', 'writer'],
  });
  assert.ok(mine.connections[0].requestId && mine.connections[0].at);
  // A connection that is an AI account carries what its "AI" label needs; nobody else's card changes (GUIDES-002).
  await w.db.prepare('update profiles set is_ai = 1, ai_tag = 1 where id = ?1').bind(a.id).run();
  const [labelled] = (await get('/connections/mine', hub)).body.connections;
  await w.db.prepare('update profiles set is_ai = 0, ai_tag = 0 where id = ?1').bind(a.id).run();
  assert.deepEqual([labelled?.member.isAi, labelled?.member.aiTag], [true, true]);
  assert.deepEqual(mine.received.map((e) => e.member.id), [b.id]);
  assert.equal(mine.received[0].member.location, '', 'a location its owner hid stays hidden');
  assert.deepEqual(mine.sent.map((e) => e.member.id), [c.id]);
  assert.deepEqual((await get('/connections/mine', null)).body, { connections: [], received: [], sent: [] });
});

// Member location ---------------------------------------------------------------------------------------------

test('places: the display line, the country list and the checks (place_display, country_name)', () => {
  assert.equal(placeDisplay('US', 'New York', 'Brooklyn'), 'Brooklyn, New York');
  assert.equal(placeDisplay('FR', '', 'Paris'), 'Paris, France');
  assert.equal(placeDisplay('SG', 'singapore', 'Singapore'), 'Singapore, Singapore');
  assert.equal(countryName('CI'), 'Côte d’Ivoire');
  assert.equal(countryName('XX'), null);
  assert.equal(placeProblem('ZZ', '', 'Town'), 'Choose a country.');
});

test('a member\'s place: themselves and the team (member_place)', async () => {
  await post(`/places/${ana.id}`, ana, { country: 'us', region: ' New Jersey ', city: ' Elizabeth ', from_list: false });
  assert.deepEqual((await get(`/places/${ana.id}`, ana)).body, { countryCode: 'US', region: 'New Jersey', city: 'Elizabeth', fromList: false });
  assert.deepEqual((await get(`/places/${ana.id}`, mod)).body, { countryCode: 'US', region: 'New Jersey', city: 'Elizabeth', fromList: false });
  assert.equal((await get(`/places/${ana.id}`, ben)).body, null);
  assert.equal((await get(`/places/${ana.id}`, null)).body, null);
  assert.equal((await get(`/places/${ben.id}`, ben)).body, null, 'no place saved yet');
});

test('saving a place: checks in save_member_place\'s order, the profile line, and the team\'s audit line', async () => {
  refused(await post(`/places/${ana.id}`, null, { country: 'US', region: '', city: 'Newark' }), 'Sign in first.');
  refused(await post(`/places/${crypto.randomUUID()}`, ana, { country: 'US', region: '', city: 'Newark' }), 'Profile not found.');
  refused(await post(`/places/${ben.id}`, ana, { country: 'US', region: '', city: 'Newark' }), 'You can only change your own location.');
  refused(await post(`/places/${admin.id}`, mod, { country: 'US', region: '', city: 'Newark' }), 'You can only change your own location.');
// An AI account's session counts as signed out (AI and demo accounts never sign in).
  refused(await post(`/places/${guide.id}`, guide, { country: 'US', region: '', city: 'Newark' }), 'Sign in first.');
  refused(await post(`/places/${ben.id}`, ben, { country: 'XX', region: '', city: 'Newark' }), 'Choose a country.');
  refused(await post(`/places/${ben.id}`, ben, { country: 'US', region: '', city: '  ' }), 'Add your city or town.');
  refused(await post(`/places/${ben.id}`, ben, { country: 'US', region: '', city: 'x'.repeat(81) }), 'Keep the city to 80 characters.');
  refused(await post(`/places/${ben.id}`, ben, { country: 'US', region: 'x'.repeat(81), city: 'Newark' }), 'Keep the state or region to 80 characters.');
  const r = await post(`/places/${ben.id}`, ben, { country: 'US', region: 'New York', city: 'Brooklyn' });
  assert.equal(r.body, 'Brooklyn, New York');
  assert.equal((await w.db.prepare('select location from profiles where id = ?1').bind(ben.id).first()).location, 'Brooklyn, New York');
  assert.equal((await audits('Edited Ben Ito\'s profile')).length, 0, 'your own change isn\'t logged');
  const long = await post(`/places/${ben.id}`, ben, { country: 'US', region: 'r'.repeat(70), city: 'Brooklyn' });
  assert.equal([...long.body].length, 60, 'the line is cut to 60 characters');
  assert.equal((await post(`/places/${ben.id}`, mod, { country: 'US', region: 'New Jersey', city: 'Newark' })).body, 'Newark, New Jersey');
  await post(`/places/${ben.id}`, mod, { country: 'US', region: 'New Jersey', city: 'Newark' });
  const lines = await audits('Edited Ben Ito\'s profile');
  assert.equal(lines.length, 1, 'only a real change is logged');
  assert.equal(lines[0].area, 'member');
  assert.equal(lines[0].target_id, ben.id);
  assert.equal(JSON.parse(lines[0].detail), 'Corrected the location');
  assert.deepEqual(JSON.parse(lines[0].before), { country: 'US', region: 'r'.repeat(70), city: 'Brooklyn' });
  assert.deepEqual(JSON.parse(lines[0].after), { country: 'US', region: 'New Jersey', city: 'Newark' });
  const fresh = await person({ name: 'Fresh Face' });
  await post(`/places/${fresh.id}`, admin, { country: 'GB', region: '', city: 'London' });
  assert.equal((await audits('Edited Fresh Face\'s profile'))[0].before, null, 'no before when there was no place');
});

test('asking where you are based (my_place_needed) and Admin\'s "Where members are" (location_stats)', async () => {
  const newbie = await person({ name: 'New Bie' });
  assert.equal((await get('/places/needed', newbie)).body, true);
  assert.equal((await get('/places/needed', null)).body, false);
  assert.equal((await get('/places/needed', guide)).body, false, 'AI guides are never asked');
  await setModule('member_location', false);
  assert.equal((await get('/places/needed', newbie)).body, false);
  await setModule('member_location', true);
  await post(`/places/${newbie.id}`, newbie, { country: 'US', region: 'New Jersey', city: 'Elizabeth' });
  assert.equal((await get('/places/needed', newbie)).body, false);

  const demo = await person({ name: 'Demo Place', extra: { is_demo: 1 } });
  await w.db.prepare("insert into member_places (profile_id, country_code, region, city) values (?1, 'US', 'New Jersey', 'Elizabeth')").bind(demo.id).run();
  assert.equal((await get('/places/stats', ben)).body, null);
  assert.equal((await get('/places/stats', null)).body, null);
  const stats = (await get('/places/stats', mod)).body;
  assert.deepEqual(stats.find((s) => s.city === 'Elizabeth'), { countryCode: 'US', region: 'New Jersey', city: 'Elizabeth', members: 2 }, 'demo people aren\'t counted');
  const keys = stats.map((s) => `${s.countryCode}|${s.region}|${s.city}`);
  assert.deepEqual(keys, [...keys].sort());
});
