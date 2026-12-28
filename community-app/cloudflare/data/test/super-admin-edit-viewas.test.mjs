// SA-001 (owner, Dec 22, 2026): "Super Admin can edit everything on the site, members profiles, spaces, pages, events,
// everything." and "In my Profile VIEW AS, I need a View as Moderator, and a View as Sponsor, and a View as Space Admin".
//
// 1. The Super Admin edits any member's profile, staff included (Moderators, Room moderators, other Super Admins), with an
//    audit line; Moderators keep exactly their rights (members only); a plain member is still refused.
// 2. Changes the Super Admin makes to someone else's poll, project, crew gear and Rough Cut leave an audit line.
// 3. View as Moderator / Sponsor / Space Admin: read-only previews with the role put in place of the Super Admin's.
// Fixtures are made-up people only.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex, VIEW_AS_LEVELS, VIEW_AS_ROLES } from '../src/actor.js';
import { staffMayEditProfile } from '../src/policies.js';

let w;
let n = 0;
const ROOM = '44444444-4444-4444-8444-000000000001';
const OTHER_ROOM = '44444444-4444-4444-8444-000000000002';
const YT = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';

async function person({ name, role = 'member', tier = null }) {
  const id = crypto.randomUUID();
  const token = 'tok-ev' + String(++n).padStart(4, '0') + 'q'.repeat(40);
  const handle = 'ev' + n;
  await w.db.batch([
    w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, ?5, '')").bind(id, `${handle}@example.test`, name, handle, role),
    w.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  if (tier) await w.db.prepare('update profiles set tier = ?2 where id = ?1').bind(id, tier).run();
  return { id, token, handle };
}
const as = (level) => (level ? { 'X-View-As': level } : {});
const post = (who, path, body = {}, level) => w.call(path, { method: 'POST', token: who?.token, body, headers: as(level) });
const get = (who, path, level) => w.call(path, { token: who?.token, headers: as(level) });
const errors = (r) => r.body?.errors;
const setModule = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?1, ?2)').bind(id, on ? 1 : 0).run();
const auditsBy = async (actor, target) => (await w.db.prepare('select area, summary, action, target_id from audit_log where actor_id = ?1 and target_id = ?2 order by rowid').bind(actor.id, target).all()).results;
const profileBody = (over = {}) => ({ displayName: 'Made Up Name', pronouns: '', location: 'Springfield', bio: 'A made-up bio.', openToCollaborate: true,
  links: [], roles: [{ roleId: 'director', rank: 1 }], portfolio: {}, ...over });

let boss; let mod; let roomMod; let otherBoss; let member; let stranger;
before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  boss = await person({ name: 'Test Super Admin', role: 'super_admin' });
  otherBoss = await person({ name: 'Second Super Admin', role: 'super_admin' });
  mod = await person({ name: 'Test Moderator', role: 'moderator' });
  roomMod = await person({ name: 'Test Room Admin', tier: 'filmmaker' });
  member = await person({ name: 'Test Member', tier: 'filmmaker' });
  stranger = await person({ name: 'Test Stranger', tier: 'filmmaker' });
  await w.db.batch([
    w.db.prepare("insert or ignore into role_categories (id, label, sort_order) values ('filmmaker', 'Filmmaker', 1)"),
    w.db.prepare("insert or ignore into departments (id, label, sort_order) values ('directing', 'Directing', 1)"),
    w.db.prepare(`insert or ignore into roles (id, label, category_id, department_id, aliases, display_labels, portfolio_sections, active)
      values ('director', 'Director', 'filmmaker', 'directing', '[]', '[]', '[]', 1)`),
    w.db.prepare("insert into spaces (id, slug, name, visibility, kind, created_at) values (?1, 'ev-room', 'Made Up Room', 'private', 'group', '2026-01-03')").bind(ROOM),
    w.db.prepare("insert into spaces (id, slug, name, visibility, kind, created_at) values (?1, 'ev-other', 'Other Made Up Room', 'private', 'group', '2026-01-04')").bind(OTHER_ROOM),
    w.db.prepare('insert into space_members (space_id, profile_id) values (?1, ?2)').bind(ROOM, roomMod.id),
    w.db.prepare('insert into space_moderators (space_id, profile_id) values (?1, ?2)').bind(ROOM, roomMod.id),
  ]);
});
after(() => w?.mf.dispose());

test('the rule: the Super Admin may edit anyone; a Moderator only plain members; a member nobody', async () => {
  assert.equal(await staffMayEditProfile({ DB: w.db }, 'super_admin', mod.id, 'moderator'), true);
  assert.equal(await staffMayEditProfile({ DB: w.db }, 'super_admin', roomMod.id, 'member'), true);
  assert.equal(await staffMayEditProfile({ DB: w.db }, 'moderator', roomMod.id, 'member'), false, 'Room moderators stay protected from Moderators');
  assert.equal(await staffMayEditProfile({ DB: w.db }, 'moderator', member.id, 'member'), true);
  assert.equal(await staffMayEditProfile({ DB: w.db }, 'moderator', otherBoss.id, 'super_admin'), false);
  assert.equal(await staffMayEditProfile({ DB: w.db }, 'member', member.id, 'member'), false);
});

test('profile: the Super Admin edits a Moderator, a Room Admin and another Super Admin, each with an audit line', async () => {
  for (const target of [mod, roomMod, otherBoss, member]) {
    const r = await post(boss, '/profile/save', { member: target.id, profile: profileBody({ displayName: `Edited ${target.handle}` }) });
    assert.equal(r.status, 200, `${target.handle}: ${JSON.stringify(r.body)}`);
    assert.equal(r.body.display_name, `Edited ${target.handle}`);
    const lines = await auditsBy(boss, target.id);
    assert.ok(lines.some((l) => l.action === 'profile_edit' && /profile/.test(l.summary)), `audit line for ${target.handle}`);
  }
  const skills = await post(boss, '/profile/skills', { member: mod.id, skills: ['Editing'] });
  assert.equal(skills.status, 200, 'the small saves follow the same rule');
});

test('profile: a member is still refused; a Moderator keeps exactly their rights', async () => {
  const byMember = await post(stranger, '/profile/save', { member: member.id, profile: profileBody() });
  assert.equal(byMember.status, 403);
  assert.deepEqual(errors(byMember), ['You can only edit your own profile.']);
  assert.equal((await post(mod, '/profile/save', { member: roomMod.id, profile: profileBody() })).status, 403, 'not a Room Admin');
  assert.equal((await post(mod, '/profile/save', { member: otherBoss.id, profile: profileBody() })).status, 403, 'not a Super Admin');
  assert.equal((await post(mod, '/profile/save', { member: member.id, profile: profileBody({ displayName: 'Mod Edit' }) })).status, 200, 'a plain member, as before');
  assert.equal((await post(stranger, '/profile/banner-look', { member: member.id, banner: { zoom: 120 } })).status, 403);
  assert.equal((await post(mod, '/profile/banner-look', { member: member.id, banner: { zoom: 120 } })).status, 403, 'Moderators never set the banner look');
});

test('pictures, location and banner look: the Super Admin changes a Moderator\'s, logged', async () => {
  const pic = { path: `profile/${mod.id}/avatar/800/made-up.webp`, focusX: 50, focusY: 40, zoom: 1 };
  const r = await post(boss, `/profiles/${mod.id}/picture`, { slot: 'avatar', picture: pic });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.avatar, pic);
  assert.deepEqual(errors(await post(stranger, `/profiles/${mod.id}/picture`, { slot: 'avatar', picture: null })), ['You can only change your own pictures.'], 'a member is refused');
  const look = await post(boss, '/profile/banner-look', { member: mod.id, banner: { zoom: 150 } });
  assert.equal(look.status, 200, JSON.stringify(look.body));
  assert.equal((await w.db.prepare('select banner_zoom from profiles where id = ?1').bind(mod.id).first()).banner_zoom, 150);
  const lines = await auditsBy(boss, mod.id);
  assert.ok(lines.some((l) => /banner looks/.test(l.summary)), 'banner look logged');
  assert.equal((await w.db.prepare('select banner_zoom from profiles where id = ?1').bind(boss.id).first()).banner_zoom, null, 'the Super Admin\'s own banner is untouched');
});

test('someone else\'s project: the Super Admin edits it with an audit line; a stranger is refused; the owner writes none', async () => {
  await setModule('projects', true);
  const id = crypto.randomUUID();
  await w.db.prepare(`insert into projects (id, title, kind, stage, stage_key, summary, looking_for, genre, format, location, needs, owner_id, lang, created_at, updated_at)
    values (?1, 'A Made Up Short', 'project', 'Development', 'development', 'Two friends, one weekend.', '[]', 'Drama', 'Short', 'Springfield', '[]', ?2, 'en', ?3, ?3)`)
    .bind(id, member.id, new Date().toISOString()).run();
  const d = (title) => ({ d: { title, summary: 'Two friends, one weekend.', stageKey: 'development', lookingFor: [], genre: 'Drama', format: 'Short', location: 'Springfield', needs: [] } });
  assert.deepEqual(errors(await post(stranger, `/projects/${id}/details`, d('Hijacked'))), ["Only the project's owner or the team can edit it."]);
  const edit = await post(boss, `/projects/${id}/details`, d('A Made Up Short (cut)'));
  assert.equal(edit.status, 200, JSON.stringify(edit.body));
  assert.equal((await w.db.prepare('select title from projects where id = ?1').bind(id).first()).title, 'A Made Up Short (cut)');
  assert.ok((await auditsBy(boss, id)).some((l) => /^Edited .+'s project A Made Up Short/.test(l.summary)), 'project edit logged');
  assert.equal((await post(member, `/projects/${id}/details`, d('A Made Up Short'))).status, 200);
  assert.equal((await auditsBy(member, id)).length, 0, 'the owner editing their own project writes no audit line');
});

test('someone else\'s Rough Cut: a new version and taking it down as the Super Admin are logged', async () => {
  await setModule('rough_cuts', true);
  await setModule('films', true);
  const made = await post(member, '/insight-films', {
    title: 'A Made Up Cut', logline: 'A made-up film for tests.', videoUrl: YT, runtimeMinutes: 12, credits: '', audience: 'members',
    consentRights: true, consentPeople: true, genre: 'Drama', format: 'Short', stage: 'Rough cut', director: 'Test Member', statement: '', versionLabel: 'V1',
    opensAt: null, closesAt: null, categories: [{ key: 'story', label: 'Story & Narrative', rating: true }], questions: [{ categoryKey: null, text: 'Did the ending land?' }],
  });
  assert.equal(made.status, 200, JSON.stringify(made.body));
  const f = made.body.id ?? made.body;
  assert.equal((await post(boss, `/films/${f}/versions`, { label: 'V2', url: YT, minutes: 13 })).status, 200);
  const cfg = { categories: [{ key: 'story', label: 'Story & Narrative', rating: true }], questions: [{ categoryKey: null, text: 'Was the pace right?' }] };
  assert.equal((await post(boss, `/films/${f}/insight/config`, cfg)).status, 200);
  assert.equal((await post(boss, `/films/${f}/withdraw`)).status, 200);
  const lines = await auditsBy(boss, f);
  assert.ok(lines.some((l) => /version/.test(l.summary)), 'version logged');
  assert.ok(lines.some((l) => /feedback questions/.test(l.summary)), 'questions logged');
  assert.ok(lines.some((l) => /Took down the film/.test(l.summary) && l.action === 'delete'), 'take-down logged');
});

test('someone else\'s post: adding a poll or making it a question as the Super Admin is logged; the author\'s own is not', async () => {
  await setModule('polls', true);
  const mk = async () => {
    const id = crypto.randomUUID();
    await w.db.prepare("insert into posts (id, author_id, space_id, visibility, body, kind, created_at) values (?1, ?2, null, 'members', 'A made-up post.', 'post', ?3)")
      .bind(id, member.id, new Date().toISOString()).run();
    return id;
  };
  const p = await mk();
  assert.equal((await post(boss, `/posts/${p}/poll`, { options: ['Yes', 'No'] })).status, 200);
  assert.ok((await auditsBy(boss, p)).some((l) => /poll/.test(l.summary)), 'poll logged');
  const q = await mk();
  assert.equal((await post(boss, `/posts/${q}/question`)).status, 200);
  assert.ok((await auditsBy(boss, q)).some((l) => /question/.test(l.summary)), 'question logged');
  const own = await mk();
  assert.equal((await post(member, `/posts/${own}/question`)).status, 200);
  assert.equal((await auditsBy(member, own)).length, 0, 'the author\'s own change writes no audit line');
});

test('View as roles: the levels list includes them; the switch keeps them off when off', async () => {
  assert.deepEqual(VIEW_AS_ROLES, ['moderator', 'sponsor', 'space_admin']);
  for (const r of VIEW_AS_ROLES) assert.ok(VIEW_AS_LEVELS.includes(r));
  await setModule('view_as', false);
  assert.equal((await get(boss, '/me', 'moderator')).body.me.viewing_as, undefined, 'switch off: the header changes nothing');
});

test('View as Moderator / Sponsor / Space Admin: read as that role, never as the Super Admin, and look only', async () => {
  await setModule('view_as', true);
  for (const role of VIEW_AS_ROLES) {
    assert.equal((await get(boss, '/me', role)).body.me.viewing_as, role);
    assert.equal((await get(boss, '/admin/audit', role)).status, 403, `${role}: no Admin`);
    const r = await post(boss, '/profile/save', { member: member.id, profile: profileBody({ displayName: 'Should Not Save' }) }, role);
    assert.equal(r.status, 403);
    assert.equal(r.body.error, 'viewing_as');
    assert.deepEqual(r.body.errors, ["You're viewing the site as a role. Exit View as to make changes."]);
  }
  assert.notEqual((await w.db.prepare('select display_name from profiles where id = ?1').bind(member.id).first()).display_name, 'Should Not Save');
  // Moderation queue: a Moderator sees it, a Space Admin sees it (they look after Spaces), a Sponsor does not.
  assert.notEqual((await get(boss, '/moderation/queue', 'moderator')).body, null, 'Moderator: the queue');
  assert.notEqual((await get(boss, '/moderation/queue', 'space_admin')).body, null, 'Space Admin: the queue for their Spaces');
  assert.equal((await get(boss, '/moderation/queue', 'sponsor')).body, null, 'Sponsor: a plain member');
  // A private Room: a Space Admin reads inside every Space; a Sponsor (plain member) does not.
  assert.notEqual((await get(boss, '/spaces/by-slug/ev-other', 'space_admin')).body, null, 'Space Admin: inside every Space');
  assert.equal((await get(boss, '/spaces/by-slug/ev-other', 'sponsor')).body, null, 'Sponsor: not a member, sees nothing');
  // Anyone else's header changes nothing.
  assert.equal((await get(member, '/me', 'moderator')).body.me.viewing_as, undefined);
  assert.equal((await get(member, '/moderation/queue', 'moderator')).body, null, 'a member can\'t raise their rights with the header');
  await setModule('view_as', false);
});

test('View as audit: starting a role view is logged with its name', async () => {
  await setModule('view_as', true);
  for (const [level, label] of [['moderator', 'Moderator'], ['sponsor', 'Sponsor'], ['space_admin', 'Space Admin']]) {
    const r = await post(boss, '/admin/view-as/start', { level });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const line = await w.db.prepare('select summary from audit_log where id = ?1').bind(r.body.id).first();
    assert.equal(line.summary, `Started View as: ${label}`);
    assert.equal((await post(boss, '/admin/view-as/end', { id: r.body.id })).status, 200);
  }
  await setModule('view_as', false);
});
