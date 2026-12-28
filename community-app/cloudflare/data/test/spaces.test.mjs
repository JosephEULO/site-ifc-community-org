// Piece 3 on the data service: Spaces, joining and leaving, a Space's members, invite links, the Spaces page extras,
// About and banner pictures, and notifications. Each test names the Supabase rule it checks against.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';

let w;
let n = 0;
const LOUNGE = '22222222-2222-4222-8222-000000000001';
const OPEN = '22222222-2222-4222-8222-000000000002';
const CLUB = '22222222-2222-4222-8222-000000000003';
const LAB = '22222222-2222-4222-8222-000000000004';
const PRO = '22222222-2222-4222-8222-000000000005';

async function person({ name = 'Test Person', handle, role = 'member', extra = {} } = {}) {
  const id = crypto.randomUUID();
  const token = 'tok' + String(++n).padStart(4, '0') + 'q'.repeat(40);
  handle ??= 'sp' + n;
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, ?5, ?6)').bind(id, `${handle}@example.test`, name, handle, role, ''),
    w.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  for (const [k, v] of Object.entries(extra)) await w.db.prepare(`update profiles set ${k} = ?2 where id = ?1`).bind(id, v).run();
  return { id, token, handle };
}
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who.token, body });
const get = (who, path) => w.call(path, { token: who?.token });

let admin; let mod; let host; let ana; let ben;

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  // These tests start from switches with no row (0007_module_rows.sql now seeds them), as the private.*_on rules read it.
  await w.db.prepare("delete from community_modules where id in ('connections')").run();
  await w.db.batch([
    w.db.prepare("insert into spaces (id, slug, name, visibility, kind, created_at) values (?1, 'lounge', 'The Lounge', 'members', 'lounge', '2026-01-01')").bind(LOUNGE),
    w.db.prepare("insert into spaces (id, slug, name, tagline, visibility, kind, created_at) values (?1, 'editors', 'Editors Room', 'Cut it tight', 'public', 'group', '2026-01-02')").bind(OPEN),
    w.db.prepare("insert into spaces (id, slug, name, visibility, kind, created_at) values (?1, 'club', 'Night Shoot Club', 'private', 'group', '2026-01-03')").bind(CLUB),
    w.db.prepare("insert into spaces (id, slug, name, visibility, kind, created_at) values (?1, 'lab', 'Indie Film Lab', 'application', 'lab', '2026-01-04')").bind(LAB),
    w.db.prepare("insert into spaces (id, slug, name, visibility, kind, min_tier, created_at) values (?1, 'pros', 'Pros Only', 'members', 'group', 'filmmaker', '2026-01-05')").bind(PRO),
  ]);
  admin = await person({ name: 'Joey Admin', handle: 'joeyadmin', role: 'super_admin' });
  mod = await person({ name: 'Mo Moderator', handle: 'momod', role: 'moderator' });
  host = await person({ name: 'Hana Host', handle: 'hanahost' });
  ana = await person({ name: 'Ana Reyes', handle: 'anareyes' });
  ben = await person({ name: 'Ben Ito', handle: 'benito' });
  await w.db.batch([
    w.db.prepare('insert into space_members (space_id, profile_id) values (?1, ?2)').bind(CLUB, host.id),
    w.db.prepare('insert into space_moderators (space_id, profile_id) values (?1, ?2)').bind(CLUB, host.id),
    w.db.prepare('insert into space_members (space_id, profile_id) values (?1, ?2)').bind(LOUNGE, ana.id),
  ]);
});
after(() => w?.mf.dispose());

test('who sees which Spaces, with member counts only where the list is visible (can_see_space, space_member_counts)', async () => {
  const slugs = async (who) => (await get(who, '/spaces')).body.map((s) => s.slug);
  assert.deepEqual(await slugs(null), ['lounge', 'editors', 'lab', 'pros']);
  assert.deepEqual(await slugs(host), ['lounge', 'editors', 'club', 'lab', 'pros']);
  assert.deepEqual(await slugs(admin), ['lounge', 'editors', 'club', 'lab', 'pros']);
  const club = (await get(host, '/spaces/by-slug/club')).body;
  assert.equal(club.space_members[0].count, 1);
  assert.deepEqual(club.space_moderators, [{ profile_id: host.id }]);
  assert.equal((await get(ana, '/spaces/by-slug/club')).body, null);
  assert.equal((await get(null, '/spaces/by-slug/lounge')).body.space_members[0].count, 0, 'visitors can\'t count a members-only list');
});

test('joining and leaving: open Spaces only, tiers count, never the Lounge or the Lab (space_members rules)', async () => {
  const j = await post(ana, `/spaces/${OPEN}/join`);
  assert.equal(j.status, 200);
  assert.equal(j.body.slug, 'editors');
  assert.equal((await post(ana, `/spaces/${OPEN}/join`)).status, 200, 'joining twice is fine');
  assert.deepEqual((await post(ana, `/spaces/${PRO}/join`)).body.errors, ['This Space is invite only.']);
  await w.db.prepare("insert into tier_grants (profile_id, tier) values (?1, 'studio')").bind(ana.id).run();
  assert.equal((await post(ana, `/spaces/${PRO}/join`)).status, 200);
  assert.deepEqual((await post(ana, `/spaces/${LAB}/join`)).body.errors, ['This Space is invite only.']);
  assert.deepEqual((await post(ana, `/spaces/${CLUB}/join`)).body.errors, ['Space not found.']);
  assert.deepEqual((await post(ana, `/spaces/${LOUNGE}/leave`)).body.errors, ['Everyone in the Collective is part of the Lounge.']);
  assert.equal((await post(ana, `/spaces/${OPEN}/leave`)).status, 200);
  const bot = await person({ name: 'Bot', extra: { is_ai: 1 } });
// An AI account's session counts as signed out (AI and demo accounts never sign in).
  assert.equal((await post(bot, `/spaces/${OPEN}/join`)).status, 401);
});

test('a Space\'s member list follows its switch and who can see it (find_members with a Space)', async () => {
  const list = await get(host, `/spaces/${CLUB}/members`);
  assert.deepEqual(list.body.map((m) => m.handle), ['hanahost']);
  assert.equal((await get(ana, `/spaces/${CLUB}/members`)).body, null);
  await w.db.prepare("insert into space_modules (space_id, module_id, enabled) values (?1, 'members_list', 0)").bind(CLUB).run();
  assert.equal((await get(host, `/spaces/${CLUB}/members`)).body, null);
  assert.deepEqual((await get(admin, `/spaces/${CLUB}/members`)).body.map((m) => m.handle), ['hanahost']);
  await w.db.prepare("delete from space_modules where space_id = ?1").bind(CLUB).run();
});

test('invite links: made by the Space\'s moderators, previewed by anyone, used once each, turned off (create/accept/revoke_space_invite)', async () => {
  assert.deepEqual((await post(ana, `/spaces/${OPEN}/invites`, { days: 7, maxUses: 2 })).body.errors, ["Only this Space's moderators and Super Admins can make invite links."]);
  assert.deepEqual((await post(admin, `/spaces/${LOUNGE}/invites`, {})).body.errors, ['Everyone joins the Lounge automatically, so it needs no invite link.']);
  assert.deepEqual((await post(host, `/spaces/${CLUB}/invites`, { days: 91 })).body.errors, ['Links can last from 1 to 90 days.']);
  const made = await post(host, `/spaces/${CLUB}/invites`, { days: 7, maxUses: 1 });
  assert.equal(made.status, 200);
  assert.equal(made.body.invite.token_hint, made.body.token.slice(-4));
  assert.equal(made.body.invite.creator.handle, 'hanahost');
  assert.match(made.body.token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal((await get(host, `/spaces/${CLUB}/invites`)).body.length, 1);
  assert.equal((await get(ana, `/spaces/${CLUB}/invites`)).body, null);
  const preview = await w.call('/invites/preview', { method: 'POST', body: { token: made.body.token } });
  assert.equal(preview.body.status, 'active');
  assert.equal(preview.body.name, 'Night Shoot Club');
  assert.deepEqual((await w.call('/invites/preview', { method: 'POST', body: { token: 'nope' } })).body, { status: 'invalid' });
  const joined = await post(ana, '/invites/accept', { token: made.body.token });
  assert.deepEqual(joined.body, { spaceId: CLUB, slug: 'club', name: 'Night Shoot Club', alreadyMember: false });
  assert.ok(await w.db.prepare("select 1 from notifications where profile_id = ?1 and kind = 'invite_accepted'").bind(host.id).first());
  assert.deepEqual((await post(ben, '/invites/accept', { token: made.body.token })).body.errors, ['This invite link has been used as many times as it allows. Ask whoever sent it for a new one.']);
  const off = await post(host, `/invites/${made.body.invite.id}/revoke`);
  assert.ok(off.body.revoked_at);
  assert.deepEqual((await post(host, `/invites/${made.body.invite.id}/revoke`)).body.errors, ['This link is already turned off.']);
  assert.ok(await w.db.prepare("select 1 from audit_log where summary = 'Ana Reyes joined Night Shoot Club through an invite link'").first());
});

test('the Spaces page: new-post dots, faces, topics and featured Spaces (space_directory and friends)', async () => {
  await post(host, `/spaces/${CLUB}/read`);
  await w.db.prepare("insert into posts (id, author_id, space_id, visibility, body, created_at) values (?1, ?2, ?3, 'space', 'new cut up', ?4)").bind(crypto.randomUUID(), ana.id, CLUB, new Date(Date.now() + 1000).toISOString()).run();
  const dir = (await get(host, '/spaces/directory')).body;
  const club = dir.find((s) => s.id === CLUB);
  assert.equal(club.hasNew, true);
  assert.equal(club.activeScore, 1);
  assert.deepEqual(club.faces.map((f) => f.handle).sort(), ['anareyes', 'hanahost']);
  assert.ok(!(await get(ben, '/spaces/directory')).body.some((s) => s.id === CLUB));
  assert.deepEqual((await post(host, `/spaces/${CLUB}/topics`, { topics: [' Night  Shoots ', 'night shoots', 'x', 'Gear'] })).body, ['Night Shoots', 'Gear']);
  assert.deepEqual((await post(ana, `/spaces/${CLUB}/topics`, { topics: ['a b'] })).body.errors, ["Only the team or this Space's moderators can set its topics."]);
  assert.deepEqual((await post(mod, '/spaces/featured', { spaces: [LOUNGE] })).body.errors, ['Only Spaces (not the Lounge or the Lab) can be featured.']);
  assert.equal((await post(mod, '/spaces/featured', { spaces: [OPEN, CLUB, OPEN] })).status, 200);
  assert.equal((await get(host, '/spaces/directory')).body.find((s) => s.id === CLUB).featuredRank, 2);
});

test('Space requests and personal invites (request_space, review_space_request, invite_to_space, respond_space_invite)', async () => {
  const id = (await post(ben, '/space-requests', { name: 'Sound Mixers', tagline: 'Everything audio', description: 'A place for sound people.', visibility: 'members', topics: ['Audio'], reason: '' })).body;
  assert.ok(await w.db.prepare("select 1 from notifications where profile_id = ?1 and kind = 'space_request'").bind(admin.id).first());
  assert.deepEqual((await post(ben, '/space-requests', { name: 'Editors Room', tagline: 'Again again', description: 'A duplicate name here.', visibility: 'members' })).body.errors, ['A Space with that name already exists.']);
  assert.equal((await get(ben, '/space-requests')).body[0].status, 'pending');
  assert.equal((await post(mod, `/space-requests/${id}/review`, { approve: true })).status, 403);
  const yes = await post(admin, `/space-requests/${id}/review`, { approve: true, note: 'Go for it' });
  assert.equal(yes.body.slug, 'sound-mixers');
  assert.ok(await w.db.prepare('select 1 from space_moderators where space_id = ?1 and profile_id = ?2').bind(yes.body.spaceId, ben.id).first());
  assert.deepEqual((await post(admin, `/space-requests/${id}/review`, { approve: false })).body.errors, ['That request has been answered already.']);
  const inv = await post(host, `/spaces/${CLUB}/invite-member`, { member: ben.id, note: 'Join us' });
  assert.equal(inv.status, 200);
  assert.deepEqual((await post(host, `/spaces/${CLUB}/invite-member`, { member: ben.id })).body.errors, ['They have an invite to this Space waiting already.']);
  assert.equal((await get(host, `/spaces/${CLUB}/sent-invites`)).body[0].invitee.handle, 'benito');
  const mine = (await get(ben, '/space-invites/mine')).body;
  assert.equal(mine[0].space.slug, 'club');
  assert.equal(mine[0].invitedBy.handle, 'hanahost');
  assert.deepEqual((await post(ben, `/space-invites/${inv.body}/respond`, { accept: true })).body, { status: 'accepted', slug: 'club' });
  assert.ok(await w.db.prepare('select 1 from space_members where space_id = ?1 and profile_id = ?2').bind(CLUB, ben.id).first());
  assert.deepEqual((await post(host, `/space-invites/${inv.body}/cancel`)).body.errors, ['That invite has been answered already.']);
});

test('About and banner pictures follow the Space and profile edit rules', async () => {
  assert.deepEqual((await post(ana, `/spaces/${CLUB}/about`, { text: 'hijack' })).body.errors, ["You can't change this page."]);
  assert.deepEqual((await post(host, `/spaces/${CLUB}/about`, { text: ' We shoot at night. ' })).body, { description: 'We shoot at night.' });
  assert.ok(await w.db.prepare("select 1 from audit_log where summary = 'Edited About for Night Shoot Club'").first());
  assert.deepEqual((await post(host, `/spaces/${CLUB}/show-avatar`, { on: false })).body, { show_avatar: false });
  assert.deepEqual((await post(ana, `/members/${ana.id}/show-avatar`, { on: false })).body, { show_avatar: false });
  assert.deepEqual((await post(ana, `/members/${ben.id}/show-avatar`, { on: false })).body.errors, ["You can't change this page."]);
  // Ben moderates the Room he made above, so his profile is protected from other staff (Joey, Nov 27).
  assert.deepEqual((await post(mod, `/members/${ben.id}/show-avatar`, { on: false })).body.errors, ["You can't change this page."]);
  const cy = await person({ name: 'Cy Member', handle: 'cymember' });
  assert.equal((await post(mod, `/members/${cy.id}/show-avatar`, { on: false })).status, 200, 'a moderator changes a member’s');
});

test('notifications: your own only, connection notices follow the module, and marking read (mark_notifications_read)', async () => {
  const before = (await get(host, '/notifications/unread')).body.count;
  assert.ok(before >= 1);
  await w.db.prepare("insert into notifications (profile_id, kind, actor_id) values (?1, 'connection_request', ?2)").bind(host.id, ana.id).run();
  assert.equal((await get(host, '/notifications/unread')).body.count, before, 'connections are off, so its notices stay out of sight');
  await w.db.prepare("insert or replace into community_modules (id, enabled) values ('connections', 1)").run();
  assert.equal((await get(host, '/notifications/unread')).body.count, before + 1);
  const list = (await get(host, '/notifications')).body;
  const joinedNotice = list.find((x) => x.kind === 'invite_accepted' && x.space);
  assert.equal(joinedNotice.actor.handle, 'anareyes');
  assert.equal(joinedNotice.space.slug, 'club');
  assert.equal((await post(host, '/notifications/read', { ids: [joinedNotice.id] })).body.count, 1);
  assert.equal((await post(host, '/notifications/read', {})).body.count, before);
  assert.equal((await get(host, '/notifications/unread')).body.count, 0);
  assert.equal((await get(ana, '/notifications')).body.some((x) => x.id === joinedNotice.id), false);
});
