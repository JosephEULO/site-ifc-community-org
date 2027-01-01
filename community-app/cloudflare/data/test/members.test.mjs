// Piece 1 on the data service: accounts, profiles, handles, onboarding, settings, the member list, export and deletion.
// Each test names the Supabase rule it checks against.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';

const sent = [];
let w;
let n = 0;
const ADMIN = '00000000-0000-4000-8000-00000000a001';
const MOD = '00000000-0000-4000-8000-00000000a002';

async function person({ id = crypto.randomUUID(), name = 'Test Person', handle, role = 'member', email, extra = {} } = {}) {
  const token = 'tok' + String(++n).padStart(4, '0') + 'x'.repeat(40);
  handle ??= 'person' + n;
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, ?5, ?6)').bind(id, email ?? `${handle}@example.test`, name, handle, role, 'Brooklyn, NY'),
    w.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  for (const [k, v] of Object.entries(extra)) await w.db.prepare(`update profiles set ${k} = ?2 where id = ?1`).bind(id, v).run();
  return { id, token, handle };
}

const base = (over = {}) => ({ displayName: 'Ana Reyes', handle: undefined, pronouns: '', location: 'Newark, NJ', bio: 'I direct shorts.', openToCollaborate: true,
  links: [], portfolio: {}, roles: [{ roleId: 'director', rank: 1 }], ...over });

before(async () => {
  w = await startWorker({
    bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789', BREVO_API_KEY: 'fake', BREVO_SENDER_EMAIL: 'hello@example.test' },
    outbound: async (req) => {
      if (new URL(req.url).hostname === 'api.brevo.com') { sent.push(await req.json()); return new Response('{}', { status: 201 }); }
      return new Response('blocked', { status: 599 });
    },
  });
  await w.db.batch([
    w.db.prepare("insert into role_categories (id, label, sort_order) values ('filmmaker', 'Filmmaker', 1), ('actor', 'Actor', 2)"),
    w.db.prepare("insert into departments (id, label, sort_order) values ('directing', 'Directing', 1)"),
    w.db.prepare(`insert into roles (id, label, category_id, department_id, aliases, display_labels, portfolio_sections, active) values
      ('director', 'Director', 'filmmaker', 'directing', '["helmer"]', '[]', '[]', 1),
      ('actor', 'Actor', 'actor', null, '["performer"]', '["Actor","Actress"]', '[]', 1),
      ('old-role', 'Old Role', 'filmmaker', null, '[]', '[]', '[]', 0)`),
    w.db.prepare("insert into spaces (id, slug, name, visibility, kind) values ('11111111-1111-4111-8111-000000000001', 'lounge', 'The Lounge', 'members', 'lounge')"),
  ]);
  await person({ id: ADMIN, name: 'Joey Admin', handle: 'joeyadmin', role: 'super_admin' });
  await person({ id: MOD, name: 'Mo Moderator', handle: 'momod', role: 'moderator' });
});
after(() => w?.mf.dispose());

const tokenOf = async (id) => {
  const t = 'tok-for-' + id.replace(/-/g, '') + 'yyyyyyyy';
  await w.db.prepare('insert or ignore into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(t), id, new Date(Date.now() + 86400e3).toISOString()).run();
  return t;
};

test('a new account gets a handle from its name, its settings and the Lounge (handle_new_user)', async () => {
  await w.call('/auth/email/start', { method: 'POST', body: { email: 'maya.okafor@example.test' } });
  const code = /(\d{6})/.exec(sent.at(-1).subject)[1];
  const v = await w.call('/auth/email/verify', { method: 'POST', body: { join: true, email: 'maya.okafor@example.test', code } });
  assert.equal(v.body.result, 'ok');
  const me = await w.call('/viewer', { token: v.body.token });
  assert.equal(me.body.profile.handle, 'mayaokafor');
  assert.equal(me.body.profile.display_name, 'maya.okafor');
  assert.deepEqual(me.body.spaces.map((s) => s.kind), ['lounge']);
  assert.ok(await w.db.prepare('select 1 from account_settings where profile_id = ?1').bind(me.body.profile.id).first());
  const acct = await w.call('/account', { token: v.body.token });
  assert.deepEqual(acct.body.methods, ['email']);
  assert.equal(acct.body.email, 'maya.okafor@example.test');
});

test('Join: the name typed there names the new account, and only a new one (email verify with a name)', async () => {
  await w.call('/auth/email/start', { method: 'POST', body: { email: 'jo.new@example.test' } });
  const v = await w.call('/auth/email/verify', { method: 'POST', body: { join: true, email: 'jo.new@example.test', code: /(\d{6})/.exec(sent.at(-1).subject)[1], name: 'José Núñez' } });
  const me = await w.call('/viewer', { token: v.body.token });
  assert.equal(me.body.profile.display_name, 'José Núñez');
  assert.equal(me.body.profile.handle, 'josenunez');
  await w.call('/auth/email/start', { method: 'POST', body: { email: 'jo.new@example.test' } });
  const again = await w.call('/auth/email/verify', { method: 'POST', body: { join: true, email: 'jo.new@example.test', code: /(\d{6})/.exec(sent.at(-1).subject)[1], name: 'Someone Else' } });
  assert.equal((await w.call('/viewer', { token: again.body.token })).body.profile.display_name, 'José Núñez');
});

test('visitors get no viewer; the member gets their whole row with roles (getSessionViewer)', async () => {
  assert.deepEqual((await w.call('/viewer')).body, { profile: null });
  const p = await person({ name: 'Rita Row' });
  await w.db.prepare("insert into profile_roles (profile_id, role_id, rank) values (?1, 'actor', 1)").bind(p.id).run();
  const r = await w.call('/viewer', { token: p.token });
  assert.equal(r.body.profile.location, 'Brooklyn, NY');
  assert.equal(r.body.profile.open_to_collaborate, false);
  assert.deepEqual(r.body.profile.profile_roles, [{ role_id: 'actor', rank: 1, display_label: null }]);
  assert.deepEqual(r.body.profile.links, []);
  assert.equal(r.body.labStatus, null);
});

test('saving a profile: every rule, then the save, roles and all (save_profile)', async () => {
  const p = await person({ name: 'Ana Reyes' });
  const bad = await w.call('/profile/save', { method: 'POST', token: p.token, body: { profile: base({ displayName: 'A', links: [{ kind: 'imdb', url: 'https://example.com/me' }], roles: [{ roleId: 'nope', rank: 1 }] }) } });
  assert.equal(bad.status, 400);
  assert.deepEqual(bad.body.errors, ['The IMDb link needs to be on imdb.com.', 'Add your name (at least 2 characters).', 'Unknown role: nope']);
  const order = await w.call('/profile/save', { method: 'POST', token: p.token, body: { profile: base({ roles: [{ roleId: 'director', rank: 2 }] }) } });
  assert.deepEqual(order.body.errors, ['Roles must be filled in order: primary, then secondary, then third.']);
  const retired = await w.call('/profile/save', { method: 'POST', token: p.token, body: { profile: base({ roles: [{ roleId: 'old-role', rank: 1 }] }) } });
  assert.deepEqual(retired.body.errors, ['Old Role is no longer offered as a new choice.']);
  const label = await w.call('/profile/save', { method: 'POST', token: p.token, body: { profile: base({ roles: [{ roleId: 'actor', rank: 1, displayLabel: 'Star' }] }) } });
  assert.deepEqual(label.body.errors, ['Actor can\'t be shown as "Star".']);

  const ok = await w.call('/profile/save', { method: 'POST', token: p.token, body: { profile: base({
    links: [{ kind: 'imdb', url: ' https://www.imdb.com/name/nm1 ' }, { kind: 'website', url: '' }],
    roles: [{ roleId: 'director', rank: 1 }, { roleId: 'actor', rank: 2, displayLabel: 'Actress' }], portfolio: { reel: [{ id: 'a', values: { title: 'Film' } }] } }) } });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.display_name, 'Ana Reyes');
  assert.equal(ok.body.location, 'Newark, NJ');
  assert.deepEqual(ok.body.links, [{ kind: 'imdb', url: 'https://www.imdb.com/name/nm1' }]);
  assert.deepEqual(ok.body.profile_roles.map((r) => [r.role_id, r.rank, r.display_label]), [['director', 1, null], ['actor', 2, 'Actress']]);
  assert.deepEqual(ok.body.portfolio, { reel: [{ id: 'a', values: { title: 'Film' } }] });
  // Saving your own profile writes no audit line.
  assert.equal((await w.db.prepare("select count(*) as n from audit_log where target_id = ?1").bind(p.id).first()).n, 0);
});

test('the type of a video (video_types): kept with the reel, one line, at most 40 characters; other values stay as sent', async () => {
  const p = await person({ name: 'Ana Reyes' });
  const save = async (kind) => {
    const saved = await w.call('/profile/save', { method: 'POST', token: p.token, body: { profile: base({ portfolio: { 'demo-reel': [{ id: 'a', values: { title: ' Film ', length: '7:18', ...(kind === undefined ? {} : { kind }) } }] } }) } });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    return saved.body.portfolio['demo-reel'][0].values;
  };
  assert.deepEqual(await save('Edit reel'), { title: ' Film ', length: '7:18', kind: 'Edit reel' });
  assert.equal((await save('  Fight\n\tscenes \u202E ')).kind, 'Fight scenes');
  assert.equal((await save('é'.repeat(2000))).kind, 'é'.repeat(40));
  assert.equal((await save('🎬'.repeat(60))).kind, '🎬'.repeat(40), 'never cut inside a character');
  assert.equal((await save('   ')).kind, '');
  assert.deepEqual(await save(undefined), { title: ' Film ', length: '7:18' }, 'a video without a type gets none');
});

test('staff edits: a moderator may edit a member (logged with what changed), never the Super Admin (can_edit_profile)', async () => {
  const p = await person({ name: 'Bea Member' });
  const modToken = await tokenOf(MOD);
  const r = await w.call('/profile/save', { method: 'POST', token: modToken, body: { member: p.id, profile: base({ displayName: 'Bea Renamed' }) } });
  assert.equal(r.status, 200);
  const log = await w.db.prepare('select summary, detail, target_kind, before, after from audit_log where target_id = ?1').bind(p.id).first();
  assert.equal(log.summary, "Edited Bea Member's profile");
  assert.match(log.detail, /Changed the name/);
  assert.equal(JSON.parse(log.before).displayName, 'Bea Member');
  assert.equal(JSON.parse(log.after).displayName, 'Bea Renamed');
  const onAdmin = await w.call('/profile/save', { method: 'POST', token: modToken, body: { member: ADMIN, profile: base() } });
  assert.equal(onAdmin.status, 403);
  const other = await person();
  const byMember = await w.call('/profile/save', { method: 'POST', token: other.token, body: { member: p.id, profile: base() } });
  assert.equal(byMember.status, 403);
  assert.deepEqual(byMember.body.errors, ['You can only edit your own profile.']);
});

test('Moderators never edit other staff (Joey, Nov 27); the Super Admin edits everyone (SA-001)', async () => {
  const mod2 = await person({ name: 'Second Mod', role: 'moderator' });
  const roomMod = await person({ name: 'Rita Room' });
  await w.db.prepare('insert into space_moderators (space_id, profile_id) values (?1, ?2)').bind('11111111-1111-4111-8111-000000000001', roomMod.id).run();
  const member = await person({ name: 'Cal Member' });
  const save = async (by, target) => (await w.call('/profile/save', { method: 'POST', token: by, body: { member: target, profile: base() } })).status;
  const adminToken = await tokenOf(ADMIN);
  const modToken = await tokenOf(MOD);
  assert.equal(await save(adminToken, MOD), 200, 'the Super Admin edits a Moderator (SA-001)');
  assert.equal(await save(modToken, mod2.id), 403, 'a Moderator can’t edit another Moderator');
  assert.equal(await save(modToken, roomMod.id), 403, 'nor a Room moderator');
  assert.equal(await save(adminToken, roomMod.id), 200, 'and a Room moderator (SA-001)');
  assert.equal(await save(roomMod.token, member.id), 403, 'Room moderators don’t edit other members');
  assert.equal(await save(adminToken, member.id), 200, 'the Super Admin edits a member');
  assert.equal(await save(mod2.token, mod2.id), 200, 'everyone edits their own');
  const skills = await w.call('/profile/skills', { method: 'POST', token: modToken, body: { member: mod2.id, skills: ['Editing'] } });
  assert.equal(skills.status, 403, 'the small saves follow the same rule');
  const rita = (await w.call(`/profile-page/${roomMod.handle}`, { token: modToken })).body.profile;
  assert.equal(rita.moderates_room, true, 'the app is told, so it can hide Edit');
  assert.equal((await w.call(`/profile-page/${member.handle}`, { token: modToken })).body.profile.moderates_room, false);
});

test('handles: the rules, the 30-day wait, and the old handle held for 90 days (change_handle)', async () => {
  const p = await person({ name: 'Hal Handle', handle: 'halhandle' });
  for (const [h, msg] of [['ab', 'Handles need at least 3 characters.'], ['Bad_Handle', 'Use lowercase letters, numbers and single hyphens.'], ['admin', 'That handle is reserved. Try another.'], ['joeyadmin', 'That handle is taken.']]) {
    const r = await w.call('/profile/handle', { method: 'POST', token: p.token, body: { handle: h } });
    assert.deepEqual(r.body.errors, [msg], h);
  }
  const ok = await w.call('/profile/handle', { method: 'POST', token: p.token, body: { handle: '@hal-new' } });
  assert.equal(ok.body.handle, 'hal-new');
  const again = await w.call('/profile/handle', { method: 'POST', token: p.token, body: { handle: 'hal-third' } });
  assert.match(again.body.errors[0], /^You can change your handle again on [A-Z][a-z]+ \d{1,2}, \d{4}\.$/);
  // The old address still finds the profile, and nobody else can take it.
  const page = await w.call('/profile-page/halhandle', { token: p.token });
  assert.equal(page.body.profile.handle, 'hal-new');
  const other = await person();
  const grab = await w.call('/profile/handle', { method: 'POST', token: other.token, body: { handle: 'halhandle' } });
  assert.deepEqual(grab.body.errors, ['That handle is taken.']);
  // The Super Admin isn't held to the wait.
  const admin = await w.call('/profile/handle', { method: 'POST', token: await tokenOf(ADMIN), body: { member: p.id, handle: 'hal-by-joey' } });
  assert.equal(admin.body.handle, 'hal-by-joey');
});

test('skills, card order and layout (save_profile_skills, save_profile_card_order, save_profile_layout)', async () => {
  const p = await person();
  await w.call('/profile/skills', { method: 'POST', token: p.token, body: { member: p.id, skills: [' Steadicam ', 'steadicam', 'Color   grading', ''] } });
  assert.deepEqual(JSON.parse((await w.db.prepare('select skills from profiles where id = ?1').bind(p.id).first()).skills), ['Steadicam', 'Color grading']);
  const many = await w.call('/profile/skills', { method: 'POST', token: p.token, body: { member: p.id, skills: Array.from({ length: 26 }, (_, i) => 's' + i) } });
  assert.deepEqual(many.body.errors, ['Up to 25 skills.']);
  const badCards = await w.call('/profile/card-order', { method: 'POST', token: p.token, body: { member: p.id, cards: { main: ['about'], side: [] } } });
  assert.deepEqual(badCards.body.errors, ['Every card has to appear once. Reload and try again.']);
  const cards = await w.call('/profile/card-order', { method: 'POST', token: p.token, body: { member: p.id, cards: { main: ['about', 'work', 'projects'], side: ['glance', 'roles', 'links'] } } });
  assert.equal(cards.status, 200);
  const layout = await w.call('/profile/layout', { method: 'POST', token: p.token, body: { member: p.id, layout: { side: ['about', 'roles', 'links'], main: ['portfolio', 'posts'] } } });
  assert.equal(layout.status, 200);
  const empty = await w.call('/profile/layout', { method: 'POST', token: p.token, body: { member: p.id, layout: {} } });
  assert.equal(empty.status, 400);
});

test('profile pages: visitors see a card unless the member is public; locations follow the member (profile_page)', async () => {
  const p = await person({ name: 'Pia Private', handle: 'piaprivate' });
  const visitor = await w.call('/profile-page/piaprivate');
  assert.equal(visitor.body.full, false);
  assert.equal(visitor.body.membersOnly, true);
  assert.equal(visitor.body.profile.bio, undefined);
  await w.db.prepare("update account_settings set profile_visible_to = 'everyone', show_location = 0 where profile_id = ?1").bind(p.id).run();
  const pub = await w.call('/profile-page/piaprivate');
  assert.equal(pub.body.full, true);
  assert.equal(pub.body.profile.location, '', 'visitors never get a location');
  const other = await person();
  assert.equal((await w.call('/profile-page/piaprivate', { token: other.token })).body.profile.location, '', 'hidden from other members');
  assert.equal((await w.call('/profile-page/piaprivate', { token: await tokenOf(MOD) })).body.profile.location, 'Brooklyn, NY', 'moderators see it');
  assert.equal((await w.call('/profile-page/nobody-here')).body, null);
});

test('member list: the same cards in a few database trips (verified, activity, hidden and public locations)', async () => {
  const v = await person({ name: 'Vera Verified', handle: 'veraverified' });
  const h = await person({ name: 'Hal Hidden', handle: 'halhidden' });
  const pub = await person({ name: 'Pat Public', handle: 'patpublic' });
  await w.db.prepare('insert into member_verifications (member_id, verified_by) values (?1, ?1)').bind(v.id).run();
  const recent = new Date(Date.now() - 2 * 86400e3).toISOString();
  const old = new Date(Date.now() - 40 * 86400e3).toISOString();
  for (const at of [recent, recent, old]) {
    await w.db.prepare("insert into posts (id, author_id, visibility, body, created_at) values (?1, ?2, 'members', 'hi', ?3)").bind(crypto.randomUUID(), v.id, at).run();
  }
  await w.db.prepare("update account_settings set show_location = 0 where profile_id = ?1").bind(h.id).run();
  await w.db.prepare("update account_settings set profile_visible_to = 'everyone' where profile_id = ?1").bind(pub.id).run();
  const other = await person();
  const byHandle = async (token) => Object.fromEntries((await w.call('/members/find', { method: 'POST', token, body: {} })).body.map((c) => [c.handle, c]));
  const seen = await byHandle(other.token);
  assert.equal(seen.veraverified.verified, true);
  assert.equal(seen.halhidden.verified, false);
  assert.equal(seen.veraverified.active_score, 2, 'only the last 30 days count');
  assert.equal(seen.halhidden.location, '', 'hidden from other members');
  assert.equal(seen.veraverified.location, 'Brooklyn, NY');
  assert.equal((await byHandle(await tokenOf(MOD))).halhidden.location, 'Brooklyn, NY', 'moderators see it');
  assert.equal((await byHandle(h.token)).halhidden.location, 'Brooklyn, NY', 'and so does the member');
  const visitor = await byHandle();
  assert.equal(visitor.halhidden.location, undefined, 'visitors get the card only');
  assert.equal(visitor.patpublic.location, '', 'a public profile is full, but visitors never get a location');
  assert.equal(visitor.patpublic.active_score, 0);
  assert.equal(visitor.veraverified.verified, true);
});

test('member list: filters, search and demo people only while demo content is on (find_members)', async () => {
  const d = await person({ name: 'Dora Director', handle: 'doradirector' });
  await w.db.prepare("insert into profile_roles (profile_id, role_id, rank) values (?1, 'director', 1)").bind(d.id).run();
  const demo = await person({ name: 'Demo Dan', handle: 'demodan', extra: { is_demo: 1, is_ai: 1 } });
  const byRole = await w.call('/members/find', { method: 'POST', body: { role: 'director' } });
  assert.ok(byRole.body.some((c) => c.handle === 'doradirector'));
  assert.ok(byRole.body.every((c) => c.profile_roles.some((r) => r.role_id === 'director')));
  assert.equal(byRole.body[0].location, undefined, 'visitors get the card only');
  const byAlias = await w.call('/members/find', { method: 'POST', body: { query: 'helmer' } });
  assert.ok(byAlias.body.some((c) => c.handle === 'doradirector'));
  assert.ok(!byAlias.body.some((c) => c.profile_roles.every((r) => r.role_id !== 'director')));
  const signedIn = await w.call('/members/find', { method: 'POST', token: d.token, body: { query: 'dora' } });
  assert.equal(signedIn.body[0].location, 'Brooklyn, NY');
  assert.equal(signedIn.body[0].active_score, 0);
  assert.ok(!(await w.call('/members/find', { method: 'POST', body: {} })).body.some((c) => c.id === demo.id));
  await w.db.prepare("insert or replace into community_modules (id, enabled) values ('demo_content', 1)").run();
  assert.ok((await w.call('/members/find', { method: 'POST', body: {} })).body.some((c) => c.id === demo.id));
  await w.db.prepare("update community_modules set enabled = 0 where id = 'demo_content'").run();
  await w.db.prepare("insert or replace into community_modules (id, enabled) values ('members', 0)").run();
  assert.deepEqual((await w.call('/members/find', { method: 'POST', body: {} })).body, []);
  await w.db.prepare("update community_modules set enabled = 1 where id = 'members'").run();
  const cards = await w.call('/members/by-ids', { method: 'POST', body: { ids: [d.id, demo.id] } });
  assert.deepEqual(cards.body.map((c) => c.handle), ['doradirector']);
});

test('cards by id: hide_blocked leaves out a block in either direction, and says nothing about it (BLOCKS-001)', async () => {
  const [me, blockedByMe, blockedMe, friend] = [await person({ name: 'Blo Me' }), await person({ name: 'Blo One' }), await person({ name: 'Blo Two' }), await person({ name: 'Blo Three' })];
  const unknown = crypto.randomUUID();
  const ids = [blockedMe.id, friend.id, unknown, me.id, blockedByMe.id];
  const ask = (who, body = {}) => w.call('/members/by-ids', { method: 'POST', token: who?.token, body: { ids, ...body } });
  const idsOf = (r) => r.body.map((c) => c.id);
  const before = await ask(me);
  assert.deepEqual(idsOf(before).sort(), [me.id, blockedByMe.id, blockedMe.id, friend.id].sort());

  // No block: the same answer, byte for byte, with the field and without it.
  assert.equal((await ask(me, { hide_blocked: true })).text, before.text);

  await w.db.batch([
    w.db.prepare('insert into member_blocks (blocker_id, blocked_id) values (?1, ?2)').bind(me.id, blockedByMe.id),
    w.db.prepare('insert into member_blocks (blocker_id, blocked_id) values (?1, ?2)').bind(blockedMe.id, me.id),
    // Somebody else's block changes nothing for this member.
    w.db.prepare('insert into member_blocks (blocker_id, blocked_id) values (?1, ?2)').bind(blockedByMe.id, friend.id),
  ]);

  // Left out, or anything but true: the answer is what it was before the blocks.
  for (const body of [{}, { hide_blocked: false }, { hide_blocked: null }, { hide_blocked: 'true' }]) assert.equal((await ask(me, body)).text, before.text, JSON.stringify(body));

  // On: both are gone, the member themselves and the others stay, in the same order and with the same cards.
  const hidden = await ask(me, { hide_blocked: true });
  assert.equal(hidden.status, 200);
  assert.deepEqual(hidden.body, before.body.filter((c) => c.id === me.id || c.id === friend.id));

  // Nothing tells a block from an id that isn't here: the same status, headers and body shape.
  const gone = await w.call('/members/by-ids', { method: 'POST', token: me.token, body: { ids: [blockedMe.id], hide_blocked: true } });
  const nobody = await w.call('/members/by-ids', { method: 'POST', token: me.token, body: { ids: [unknown], hide_blocked: true } });
  const named = (r) => [r.status, r.text, r.headers.get('content-type'), r.headers.get('content-length')];
  assert.deepEqual(named(gone), named(nobody));
  assert.deepEqual(gone.body, []);

  // The other side of each block gets the same: neither sees the other.
  assert.ok(!idsOf(await ask(blockedByMe, { hide_blocked: true })).includes(me.id));
  assert.ok(!idsOf(await ask(blockedMe, { hide_blocked: true })).includes(me.id));
  assert.ok(idsOf(await ask(friend, { hide_blocked: true })).includes(me.id), 'no block between these two');

  // Nobody signed in, so there are no blocks to check: asked to sign in, never the whole list. Without the field, as before.
  const visitor = await ask(null, { hide_blocked: true });
  assert.deepEqual([visitor.status, visitor.body], [401, { error: 'sign_in_needed' }]);
  assert.equal((await ask(null)).text, before.text);
  const old = await person({ name: 'Blo Old' });
  await w.db.prepare("update sessions set expires_at = '2020-01-01T00:00:00.000Z' where profile_id = ?1").bind(old.id).run();
  const ended = await ask(old, { hide_blocked: true });
  assert.deepEqual([ended.status, ended.body], [401, { error: 'session_expired' }]);

  // Taken back, the cards come back.
  await w.db.prepare('delete from member_blocks where blocker_id in (?1, ?2)').bind(me.id, blockedMe.id).run();
  assert.equal((await ask(me, { hide_blocked: true })).text, before.text);
});

test('cards by id: hide_blocked holds across the batches a long list is read in (BLOCKS-001)', async () => {
  const me = await person();
  const people = [];
  for (let i = 0; i < 95; i++) people.push((await person()).id);
  const [early, late] = [people[0], people[94]];
  await w.db.batch([
    w.db.prepare('insert into member_blocks (blocker_id, blocked_id) values (?1, ?2)').bind(me.id, early),
    w.db.prepare('insert into member_blocks (blocker_id, blocked_id) values (?1, ?2)').bind(late, me.id),
  ]);
  const r = await w.call('/members/by-ids', { method: 'POST', token: me.token, body: { ids: people, hide_blocked: true } });
  assert.deepEqual(r.body.map((c) => c.id).sort(), people.slice(1, 94).sort());
});

test('onboarding: save, skip, a bad picture, and the finish time (save_onboarding_step)', async () => {
  const p = await person();
  const start = await w.call('/onboarding/progress', { token: p.token });
  assert.equal(start.body.next, 'photo');
  const bad = await w.call('/onboarding/step', { method: 'POST', token: p.token, body: { step: 'photo', data: { avatar: { url: 'http://x.test/a.jpg', focusX: 50, focusY: 50, zoom: 1 } } } });
  assert.deepEqual(bad.body.errors, ['That picture can’t be used.']);
  const photo = await w.call('/onboarding/step', { method: 'POST', token: p.token, body: { step: 'photo', data: { avatar: { path: 'u/p.webp', focusX: 50, focusY: 40, zoom: 1.2 } } } });
  assert.deepEqual(photo.body.done, ['photo']);
  await w.call('/onboarding/step', { method: 'POST', token: p.token, body: { step: 'cover', skip: true } });
  await w.call('/onboarding/step', { method: 'POST', token: p.token, body: { step: 'basics', data: { displayName: 'Ona Board', location: 'Jersey City' } } });
  await w.call('/onboarding/step', { method: 'POST', token: p.token, body: { step: 'roles', data: { roles: [{ roleId: 'actor', rank: 1 }] } } });
  const empty = await w.call('/onboarding/step', { method: 'POST', token: p.token, body: { step: 'bio', data: { bio: '**  **' } } });
  assert.deepEqual(empty.body.errors, ['Write a line or two, or skip this step.']);
  const last = await w.call('/onboarding/step', { method: 'POST', token: p.token, body: { step: 'bio', data: { bio: 'Hello there', openToCollaborate: true } } });
  assert.deepEqual(last.body.left, ['cover']);
  assert.equal(last.body.next, null);
  assert.ok(last.body.finishedAt);
  const row = await w.db.prepare('select display_name, open_to_collaborate, avatar from profiles where id = ?1').bind(p.id).first();
  assert.equal(row.display_name, 'Ona Board');
  assert.equal(row.open_to_collaborate, 1);
  assert.equal(JSON.parse(row.avatar).path, 'u/p.webp');
});

test('settings: your own only, allowed values only, guide columns left alone', async () => {
  const p = await person();
  const s = await w.call('/settings', { token: p.token });
  assert.equal(s.body.theme, 'dark');
  assert.equal(s.body.notify_mentions, true);
  const bad = await w.call('/settings', { method: 'PUT', token: p.token, body: { who_can_message: 'aliens' } });
  assert.equal(bad.status, 400);
  const ok = await w.call('/settings', { method: 'PUT', token: p.token, body: { theme: 'light', show_location: false, guide_email: false } });
  assert.equal(ok.body.theme, 'light');
  assert.equal(ok.body.show_location, false);
  assert.equal(ok.body.guide_email, true);
  assert.equal((await w.call('/settings')).status, 401);
});

test('settings: the accent colour starts as gold and takes only the listed colours (0012_member_accent)', async () => {
  const p = await person();
  const s = await w.call('/settings', { token: p.token });
  assert.equal(s.body.accent, 'gold');
  const bad = await w.call('/settings', { method: 'PUT', token: p.token, body: { accent: '#ff0000' } });
  assert.equal(bad.status, 400);
  const ok = await w.call('/settings', { method: 'PUT', token: p.token, body: { accent: 'violet', theme: 'light' } });
  assert.equal(ok.body.accent, 'violet');
  assert.equal(ok.body.theme, 'light');
  const again = await w.call('/settings', { token: p.token });
  assert.equal(again.body.accent, 'violet');
});

test('export: your own data only; deletion: confirms the handle, ends sign-in and frees the address (request_account_deletion)', async () => {
  const p = await person({ name: 'Del Member', handle: 'delmember', email: 'del@example.test' });
  const out = await w.call('/account/export', { token: p.token });
  assert.equal(out.body.account.email, 'del@example.test');
  assert.equal(out.body.profile.handle, 'delmember');
  assert.equal(out.body.profile.email, undefined);
  assert.deepEqual(out.body.posts, []);
  const wrong = await w.call('/account/delete', { method: 'POST', token: p.token, body: { confirmHandle: 'someone' } });
  assert.deepEqual(wrong.body.errors, ['Type your handle to confirm.']);
  const adminNo = await w.call('/account/delete', { method: 'POST', token: await tokenOf(ADMIN), body: { confirmHandle: 'joeyadmin' } });
  assert.deepEqual(adminNo.body.errors, ['The super-admin account can\'t be deleted here.']);
  const gone = await w.call('/account/delete', { method: 'POST', token: p.token, body: { confirmHandle: '@delmember' } });
  assert.equal(gone.status, 200);
  assert.equal((await w.call('/viewer', { token: p.token })).body.profile, null, 'the session ended');
  const row = await w.db.prepare('select display_name, handle, deleted_at from profiles where id = ?1').bind(p.id).first();
  assert.equal(row.display_name, 'Deleted member');
  assert.ok(row.deleted_at);
  // The old handle is held, and the address can join again as a new person.
  const other = await person();
  assert.deepEqual((await w.call('/profile/handle', { method: 'POST', token: other.token, body: { handle: 'delmember' } })).body.errors, ['That handle is taken.']);
  await w.call('/auth/email/start', { method: 'POST', body: { email: 'del@example.test' } });
  const v = await w.call('/auth/email/verify', { method: 'POST', body: { join: true, email: 'del@example.test', code: /(\d{6})/.exec(sent.at(-1).subject)[1] } });
  assert.equal(v.body.isNew, true);
});

test('a member in the trash cannot sign in', async () => {
  await person({ name: 'Tess Trash', email: 'tess@example.test', extra: { trashed_at: '2026-11-01T00:00:00Z' } });
  await w.call('/auth/email/start', { method: 'POST', body: { email: 'tess@example.test' } });
  const v = await w.call('/auth/email/verify', { method: 'POST', body: { join: true, email: 'tess@example.test', code: /(\d{6})/.exec(sent.at(-1).subject)[1] } });
  assert.equal(v.status, 403);
  assert.equal(v.body.error, 'account_paused');
});
