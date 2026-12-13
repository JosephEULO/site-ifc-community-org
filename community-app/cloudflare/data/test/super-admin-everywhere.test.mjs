// The owner's rule (Joseph, Dec 13, 2026): "Super Admin has god rights all over the Indie Film Collective ecosystem, I do
// not need to be member or admin of a group, room, space, event, challenge to be able to modify it."
//
// For each area: a Super Admin who is NOT a member (host, author, owner, crew member) can read, edit, moderate and delete,
// and is never added as a member by doing so; a plain member who isn't one of those is still refused. Fixtures are made-up
// places and people only.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { superAdminPasses, ownsOrSuperAdmin } from '../src/policies.js';

let w;
let n = 0;
const ROOM = '33333333-3333-4333-8333-000000000001';
const YT = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
const VIMEO = 'https://vimeo.com/76979871';

async function person({ name, role = 'member', tier = null }) {
  const id = crypto.randomUUID();
  const token = 'tok-sa' + String(++n).padStart(4, '0') + 'z'.repeat(40);
  const handle = 'sa' + n;
  await w.db.batch([
    w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, ?5, '')").bind(id, `${handle}@example.test`, name, handle, role),
    w.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  if (tier) await w.db.prepare('update profiles set tier = ?2 where id = ?1').bind(id, tier).run();
  return { id, token, handle };
}
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const get = (who, path) => w.call(path, { token: who?.token });
const errors = (r) => r.body?.errors;
const setModule = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?1, ?2)').bind(id, on ? 1 : 0).run();
const memberOf = async (table, key, keyValue, who) =>
  Boolean(await w.db.prepare(`select 1 from ${table} where ${key} = ?1 and profile_id = ?2`).bind(keyValue, who.id).first());

let boss; let host; let ana; let stranger;
before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  boss = await person({ name: 'Test Super Admin', role: 'super_admin' });
  host = await person({ name: 'Test Host', tier: 'filmmaker' });
  ana = await person({ name: 'Test Author', tier: 'filmmaker' });
  stranger = await person({ name: 'Test Stranger', tier: 'filmmaker' });
  await w.db.batch([
    w.db.prepare("insert into spaces (id, slug, name, visibility, kind, created_at) values (?1, 'test-private-room', 'Test Private Room', 'private', 'group', '2026-01-03')").bind(ROOM),
    w.db.prepare('insert into space_members (space_id, profile_id) values (?1, ?2)').bind(ROOM, host.id),
    w.db.prepare('insert into space_members (space_id, profile_id) values (?1, ?2)').bind(ROOM, ana.id),
    w.db.prepare('insert into space_moderators (space_id, profile_id) values (?1, ?2)').bind(ROOM, host.id),
  ]);
});
after(() => w?.mf.dispose());

test('the shared rule: Super Admin passes, View as and everyone else do not', () => {
  assert.equal(superAdminPasses({ signedIn: true, role: 'super_admin' }), true);
  assert.equal(superAdminPasses({ signedIn: true, superAdmin: true }), true);
  assert.equal(superAdminPasses({ signedIn: true, role: 'super_admin', viewAs: 'community' }), false, 'View as: a plain member');
  assert.equal(superAdminPasses({ signedIn: true, role: 'moderator' }), false);
  assert.equal(superAdminPasses({ signedIn: false, role: 'super_admin' }), false);
  assert.equal(ownsOrSuperAdmin({ signedIn: true, id: 'a', role: 'member' }, 'a'), true);
  assert.equal(ownsOrSuperAdmin({ signedIn: true, id: 'b', role: 'member' }, ['a', 'c']), false);
  assert.equal(ownsOrSuperAdmin({ signedIn: true, id: 'b', role: 'super_admin' }, 'a'), true);
});

test('a private Room: the Super Admin reads it, edits About, posts and hides a post without joining; the count stays real', async () => {
  const before = (await get(host, '/spaces/by-slug/test-private-room')).body;
  assert.equal((await get(stranger, '/spaces/by-slug/test-private-room')).body, null, 'a plain non-member sees nothing');
  const seen = (await get(boss, '/spaces/by-slug/test-private-room')).body;
  assert.equal(seen.name, 'Test Private Room');

  assert.deepEqual(errors(await post(stranger, `/spaces/${ROOM}/about`, { text: 'Not mine' })), ["You can't change this page."]);
  assert.deepEqual((await post(boss, `/spaces/${ROOM}/about`, { text: 'Edited by the Super Admin.' })).body, { description: 'Edited by the Super Admin.' });
  assert.ok(await w.db.prepare("select 1 from audit_log where actor_id = ?1 and area = 'space'").bind(boss.id).first(), 'logged as the actor');

  const made = await post(boss, '/posts', { body: 'A note from the Super Admin.', audience: ROOM });
  assert.equal(made.status, 200, JSON.stringify(made.body));
  const theirs = await post(ana, '/posts', { body: 'A post by a member.', audience: ROOM });
  assert.equal(theirs.status, 200, JSON.stringify(theirs.body));
  const pid = theirs.body.id ?? theirs.body;
  assert.equal((await post(stranger, `/posts/${pid}/edit`, { hidden: true })).status === 200, false);
  const hid = await post(boss, `/posts/${pid}/edit`, { hidden: true });
  assert.equal(hid.status, 200, JSON.stringify(hid.body));

  assert.equal(await memberOf('space_members', 'space_id', ROOM, boss), false, 'never added as a member');
  const after = (await get(host, '/spaces/by-slug/test-private-room')).body;
  assert.equal(after.member_count ?? after.members_count ?? null, before.member_count ?? before.members_count ?? null, 'the member count is unchanged');
  assert.equal((await w.db.prepare("select count(*) as n from notifications where kind like '%join%' and actor_id = ?1").bind(boss.id).first()).n, 0, 'no join notice');
});

test('an event in a private Room: the Super Admin edits it without hosting or joining; another member is refused', async () => {
  const id = crypto.randomUUID();
  await w.db.prepare(`insert into events (id, title, kind, starts_at, location, summary, approval, status, created_by, space_id)
    values (?1, 'Test night shoot', 'meetup', ?2, 'Testville', 'A made-up event.', 'approved', 'scheduled', ?3, ?4)`)
    .bind(id, new Date(Date.now() + 7 * 864e5).toISOString(), host.id, ROOM).run();
  assert.deepEqual(errors(await post(stranger, `/events/${id}/about`, { text: 'Not mine' })), ["You can't change this page."]);
  const r = await post(boss, `/events/${id}/about`, { text: 'Edited by the Super Admin.' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(await memberOf('space_members', 'space_id', ROOM, boss), false);
  assert.equal(await w.db.prepare('select 1 from event_rsvps where event_id = ?1 and profile_id = ?2').bind(id, boss.id).first(), null, 'no RSVP made');
});

test('polls and questions: the Super Admin adds a poll or makes a question on anyone’s post, and sees counts, never voters', async () => {
  await setModule('polls', true);
  const mk = async () => {
    const id = crypto.randomUUID();
    await w.db.prepare("insert into posts (id, author_id, space_id, visibility, body, kind, created_at) values (?1, ?2, null, 'members', 'A made-up post.', 'post', ?3)")
      .bind(id, ana.id, new Date().toISOString()).run();
    return id;
  };
  const p = await mk();
  assert.deepEqual(errors(await post(stranger, `/posts/${p}/poll`, { options: ['a', 'b'] })), ["Only the post's author can add a poll."]);
  assert.equal((await post(boss, `/posts/${p}/poll`, { options: ['Night', 'Day'] })).status, 200);
  await w.db.prepare("update posts set kind = 'poll' where id = ?1").bind(p).run();
  const vote = await post(stranger, `/posts/${p}/poll/vote`, { choice: 1 });
  assert.equal(vote.status, 200, JSON.stringify(vote.body));
  const res = (await get(boss, `/posts/${p}/poll`)).body;
  assert.equal(res.showingResults, true, 'the Super Admin sees results without voting');
  assert.equal(res.total, 1);
  assert.equal(res.mine, null);
  assert.ok(!JSON.stringify(res).includes(stranger.id), 'never who voted for what');

  const q = await mk();
  assert.equal((await post(stranger, `/posts/${q}/question`)).status === 200, false);
  assert.equal((await post(boss, `/posts/${q}/question`)).status, 200);
  assert.equal((await w.db.prepare('select kind from posts where id = ?1').bind(q).first()).kind, 'question');
});

test('films: the Super Admin takes down anyone’s film and changes a Rough Cut’s questions and versions; others are refused', async () => {
  await setModule('rough_cuts', true);
  await setModule('films', true);
  const made = await post(ana, '/insight-films', {
    title: 'Test Rough Cut', logline: 'A made-up film for tests.', videoUrl: VIMEO, runtimeMinutes: 20, credits: '', audience: 'members',
    consentRights: true, consentPeople: true, genre: 'Drama', format: 'Short', stage: 'Rough cut', director: 'Test Author', statement: '', versionLabel: 'V1',
    opensAt: null, closesAt: null, categories: [{ key: 'story', label: 'Story & Narrative', rating: true }], questions: [{ categoryKey: null, text: 'Did the ending land?' }],
  });
  assert.equal(made.status, 200, JSON.stringify(made.body));
  const f = made.body.id ?? made.body;
  const cfg = { categories: [{ key: 'story', label: 'Story & Narrative', rating: true }], questions: [{ categoryKey: null, text: 'Was the pace right?' }] };
  assert.deepEqual(errors(await post(stranger, `/films/${f}/insight/config`, cfg)), ['Only the filmmaker changes the questions.']);
  assert.equal((await post(boss, `/films/${f}/insight/config`, cfg)).status, 200);
  assert.deepEqual(errors(await post(stranger, `/films/${f}/versions`, { label: 'V2', url: YT, minutes: 19 })), ['Only the filmmaker adds versions.']);
  assert.equal((await post(boss, `/films/${f}/versions`, { label: 'V2', url: YT, minutes: 19 })).status, 200);
  // Read only: every viewer's notes and how many opened each version (the owner, Dec 13). A plain member sees only their own.
  const note = await post(stranger, `/films/${f}/insight/notes`, { categoryKey: 'story', sentiment: 'concern', rating: 3, body: 'The middle drags a little.', atSeconds: 120 });
  assert.equal(note.status, 200, JSON.stringify(note.body));
  await post(stranger, `/films/${f}/insight/viewed`, { versionId: (await get(stranger, `/films/${f}/insight`)).body.versions?.[0]?.id });
  const third = await person({ name: 'Test Third Member', tier: 'filmmaker' });
  assert.deepEqual((await get(third, `/films/${f}/insight/notes`)).body, [], 'a plain member sees only their own notes');
  assert.equal((await get(boss, `/films/${f}/insight/notes`)).body.length, 1, 'the Super Admin reads every note');
  assert.deepEqual(errors(await get(third, `/films/${f}/insight/views`)), ['Only the filmmaker sees who opened their film.']);
  const views = await get(boss, `/films/${f}/insight/views`);
  assert.equal(views.status, 200, JSON.stringify(views.body));
  assert.equal(typeof views.body, 'object');
  await setModule('view_as', true);
  const asMember = await w.call(`/films/${f}/insight/views`, { token: boss.token, headers: { 'X-View-As': 'filmmaker' } });
  assert.notEqual(asMember.status, 200, 'View as drops it');
  assert.deepEqual(errors(await post(stranger, `/films/${f}/withdraw`)), ["That film isn't yours to take down."]);
  assert.equal((await post(boss, `/films/${f}/withdraw`)).status, 200);
  assert.equal((await w.db.prepare('select status from films where id = ?1').bind(f).first()).status, 'withdrawn');
});

test('crews: the Super Admin edits members’ gear and adds to the crew area without joining; a non-member is refused', async () => {
  await setModule('independent_crews', true);
  const id = crypto.randomUUID();
  await w.db.batch([
    w.db.prepare("insert into crews (id, slug, name, status, created_by, created_at, updated_at) values (?1, 'test-crew', 'Test Crew', 'approved', ?2, ?3, ?3)").bind(id, host.id, new Date().toISOString()),
    w.db.prepare("insert into crew_members (crew_id, profile_id, crew_role, standing, joined_at) values (?1, ?2, 'producer', 'member', ?3)").bind(id, host.id, new Date().toISOString()),
  ]);
  const g = (await post(host, '/crews/test-crew/gear', { item: 'Test camera' })).body;
  const gid = g.id ?? g;
  const edit = { action: 'edit', item: 'Test camera (renamed)', notes: '' };
  assert.equal((await post(stranger, `/crew-gear/${gid}`, edit)).status === 200, false);
  const ok = await post(boss, `/crew-gear/${gid}`, edit);
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal((await w.db.prepare('select item from crew_gear where id = ?1').bind(gid).first()).item, 'Test camera (renamed)');
  assert.deepEqual(errors(await post(stranger, '/crews/test-crew/area', { kind: 'location', name: 'Test loft' })), ['Only crew members can add to the crew area.']);
  assert.equal((await post(boss, '/crews/test-crew/area', { kind: 'location', name: 'Test loft' })).status, 200);
  assert.equal(await memberOf('crew_members', 'crew_id', id, boss), false, 'never added to the crew');
});
