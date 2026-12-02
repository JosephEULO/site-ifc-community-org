// Independent Crews (Joey, Dec 2, 2026): standing teams of members who make projects and film challenges together. Any
// member asks to start one; it shows once a Super Admin approves it, which makes its private group. The Producer leads,
// a Co-lead has the same powers, a Guest joins for one project or challenge. Behind the independent_crews switch (off).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';

let w;
let n = 0;
async function person({ name = 'Test Person', handle, role = 'member', tier = 'filmmaker', ai = 0 } = {}) {
  const id = crypto.randomUUID();
  const token = 'tok' + String(++n).padStart(4, '0') + 'c'.repeat(40);
  handle ??= 'crew' + n;
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, tier, location, is_ai) values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)').bind(id, `${handle}@example.test`, name, handle, role, tier, '', ai),
    w.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return { id, token, handle };
}
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const get = (who, path) => w.call(path, { token: who?.token });
const setModule = (id, on) => w.db.prepare('insert into community_modules (id, enabled) values (?1, ?2) on conflict (id) do update set enabled = excluded.enabled').bind(id, on ? 1 : 0).run();
const crewNotices = async (who) => (await w.db.prepare("select detail, link from notifications where profile_id = ?1 and kind = 'crew' order by id").bind(who.id).all()).results;
const DAY = 86400e3;
const at = (ms) => new Date(Date.now() + ms).toISOString();
const today = (d = 0) => new Date(Date.now() + d * DAY).toISOString().slice(0, 10);

let admin; let nadia; let andre; let lena; let june; let tomas; let stranger;
let crew;

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  admin = await person({ name: 'Sue Admin', handle: 'sueadmin', role: 'super_admin' });
  nadia = await person({ name: 'Nadia Haddad', handle: 'nadia' });
  andre = await person({ name: 'Andre Okafor', handle: 'andre' });
  lena = await person({ name: 'Lena Park', handle: 'lena' });
  june = await person({ name: 'June Ortiz', handle: 'june', tier: 'community' });
  tomas = await person({ name: 'Tomas Reyes', handle: 'tomas' });
  stranger = await person({ name: 'Sam Stranger', handle: 'samst' });
});
after(() => w?.mf.dispose());

test('the switch starts off: members see no crews and cannot ask for one; the Super Admin still can', async () => {
  assert.equal((await w.db.prepare("select enabled from community_modules where id = 'independent_crews'").first()).enabled, 0);
  assert.deepEqual((await get(nadia, '/crews')).body, []);
  assert.deepEqual((await post(nadia, '/crews', { name: 'Brick City Camera Co.' })).body.errors, ['Independent Crews are switched off right now.']);
  const made = await post(admin, '/crews', { name: 'Staff Test Crew' });
  assert.equal(made.status, 200);
  assert.equal(made.body.status, 'pending');
  assert.equal((await get(nadia, `/crews/${made.body.slug}`)).body, null);
  assert.equal((await get(null, '/crews')).status, 401);
});

test('any member asks to start a crew; it waits for the Super Admin and only its Producer sees it until then', async () => {
  await setModule('independent_crews', true);
  const bad = await post(nadia, '/crews', { name: 'x', openRoles: ['stunt_double'] });
  assert.deepEqual(bad.body.errors, ['Give the crew a name of 2 to 80 characters.']);
  assert.deepEqual((await post(nadia, '/crews', { name: 'Brick City', openRoles: ['stunt_double'] })).body.errors, ['Pick a crew role from the list.']);
  assert.deepEqual((await post(nadia, '/crews', { name: 'Brick City', invites: [{ profileId: andre.id, crewRole: 'cinematographer', standing: 'guest' }] })).body.errors,
    ['Say which project or challenge a guest joins for.']);
  const made = await post(nadia, '/crews', {
    name: 'Brick City Camera Co.', tagline: 'Shorts and every 48-hour challenge', homeBase: 'Elizabeth, New Jersey', openRoles: ['production_sound_mixer', 'production_designer'],
    invites: [{ profileId: andre.id, crewRole: 'cinematographer', standing: 'co_lead' }, { profileId: lena.id, crewRole: 'assistant_director' }],
  });
  assert.equal(made.status, 200, JSON.stringify(made.body));
  crew = made.body;
  assert.equal(crew.slug, 'brick-city-camera-co');
  const mine = (await get(nadia, '/crews')).body;
  assert.deepEqual(mine.map((c) => [c.name, c.status]), [['Brick City Camera Co.', 'pending']]);
  assert.equal(mine[0].home_base, 'Elizabeth, New Jersey');
  assert.deepEqual(mine[0].my_role, { crew_role: 'producer', standing: 'member' });
  assert.deepEqual((await get(andre, '/crews')).body, [], 'invitees see nothing until it is approved');
  assert.equal((await get(andre, `/crews/${crew.slug}`)).body, null);
  assert.deepEqual((await post(nadia, '/crews', { name: 'brick city camera co.' })).body.errors, ['A crew with that name already exists.']);
  assert.deepEqual((await get(admin, '/crews?status=pending')).body.map((c) => c.name).sort(), ['Brick City Camera Co.', 'Staff Test Crew']);
  assert.equal((await post(nadia, `/crews/${crew.slug}/decide`, { decision: 'approved' })).status, 403, 'only the Super Admin approves');
});

test('approving makes the private group and sends the invites; an invite is accepted by the invited member only', async () => {
  const ok = await post(admin, `/crews/${crew.slug}/decide`, { decision: 'approved', note: 'Welcome!' });
  assert.equal(ok.status, 200);
  const space = await w.db.prepare('select s.* from spaces s join crews c on c.space_id = s.id where c.id = ?1').bind(crew.id).first();
  assert.equal(space.visibility, 'private');
  assert.ok(space.slug.startsWith('crew-'));
  assert.ok(await w.db.prepare('select 1 from space_moderators where space_id = ?1 and profile_id = ?2').bind(space.id, nadia.id).first());
  assert.deepEqual((await crewNotices(nadia)).map((x) => x.detail), ['approved']);
  assert.deepEqual((await crewNotices(andre)).map((x) => x.detail), ['invite']);
  assert.equal((await crewNotices(andre))[0].link, '/crews/brick-city-camera-co');
  assert.deepEqual((await post(admin, `/crews/${crew.slug}/decide`, { decision: 'declined' })).body.errors, ['This crew has been decided already.']);

  const invites = (await get(andre, '/crew-invites')).body;
  assert.equal(invites.length, 1);
  assert.deepEqual((await post(nadia, `/crew-requests/${invites[0].id}/answer`, { decision: 'accepted' })).body.errors, ['Only the person invited can answer an invite.']);
  assert.equal((await post(andre, `/crew-requests/${invites[0].id}/answer`, { decision: 'accepted' })).status, 200);
  assert.ok(await w.db.prepare('select 1 from space_moderators where space_id = ?1 and profile_id = ?2').bind(space.id, andre.id).first(), 'a Co-lead moderates the group');
  const lenaInv = (await get(lena, '/crew-invites')).body[0];
  assert.equal((await post(lena, `/crew-requests/${lenaInv.id}/answer`, { decision: 'accepted' })).status, 200);
  assert.ok(await w.db.prepare('select 1 from space_members where space_id = ?1 and profile_id = ?2').bind(space.id, lena.id).first());
  assert.equal(await w.db.prepare('select 1 from space_moderators where space_id = ?1 and profile_id = ?2').bind(space.id, lena.id).first(), null);

  const page = (await get(stranger, `/crews/${crew.slug}`)).body;
  assert.deepEqual(page.members.map((m) => [m.card.display_name, m.crew_role, m.standing]),
    [['Nadia Haddad', 'producer', 'member'], ['Andre Okafor', 'cinematographer', 'co_lead'], ['Lena Park', 'assistant_director', 'member']]);
  assert.deepEqual(page.open_roles, ['production_sound_mixer', 'production_designer']);
  assert.equal(page.gear, undefined, 'gear, the crew area, the calendar and the group are for crew members');
  assert.equal(page.space_slug, null);
  assert.equal(page.requests, undefined);
  assert.equal((await get(lena, `/crews/${crew.slug}`)).body.space_slug, space.slug);
  // The crew's Room follows the crew: no invite links or personal invites, even from its moderators.
  assert.deepEqual((await post(andre, `/spaces/${space.id}/invites`, { days: 7, maxUses: 5 })).body.errors, ["Only this Space's moderators and Super Admins can make invite links."]);
  assert.deepEqual((await post(nadia, `/spaces/${space.id}/invite-member`, { member: stranger.id })).body.errors, ["This is a crew's private group. People join it by joining the crew."]);
});

test('a member asks to join as a guest; the Producer or a Co-lead answers; the open role closes', async () => {
  assert.deepEqual((await post(tomas, `/crews/${crew.slug}/join`, { crewRole: 'production_sound_mixer', standing: 'co_lead' })).body.errors, ['Pick member, co-lead or guest.']);
  assert.deepEqual((await post(tomas, `/crews/${crew.slug}/join`, { crewRole: 'production_sound_mixer', standing: 'guest' })).body.errors, ['Say which project or challenge a guest joins for.']);
  const asked = await post(tomas, `/crews/${crew.slug}/join`, { crewRole: 'production_sound_mixer', standing: 'guest', guestFor: 'Winter 48-Hour Challenge', message: 'I own a Sound Devices 888.' });
  assert.equal(asked.status, 200);
  assert.deepEqual((await post(tomas, `/crews/${crew.slug}/join`, { crewRole: 'boom_operator' })).body.errors, ['You have a request or invite waiting for this crew already.']);
  assert.deepEqual((await crewNotices(nadia)).map((x) => x.detail), ['approved', 'invite_accepted', 'invite_accepted', 'request'], 'the Producer hears about it');
  assert.deepEqual((await post(lena, `/crew-requests/${asked.body}/answer`, { decision: 'accepted' })).body.errors, ['Only the Producer or a Co-lead can answer join requests.']);
  assert.equal((await get(andre, `/crews/${crew.slug}`)).body.requests.length, 1);
  assert.equal((await post(andre, `/crew-requests/${asked.body}/answer`, { decision: 'accepted' })).status, 200);
  const page = (await get(tomas, `/crews/${crew.slug}`)).body;
  assert.deepEqual(page.open_roles, ['production_designer']);
  const me = page.members.find((m) => m.card.id === tomas.id);
  assert.deepEqual([me.crew_role, me.standing, me.guest_for], ['production_sound_mixer', 'guest', 'Winter 48-Hour Challenge']);
  assert.deepEqual((await crewNotices(tomas)).map((x) => x.detail), ['request_accepted']);
});

test('only the Producer or a Co-lead invites, edits the crew and changes roles; the Producer changes only by handing over', async () => {
  assert.equal((await post(lena, `/crews/${crew.slug}/invite`, { profileId: june.id, crewRole: 'wardrobe' })).body.errors[0], 'Only the Producer or a Co-lead can do that.');
  assert.equal((await post(andre, `/crews/${crew.slug}/invite`, { profileId: june.id, crewRole: 'wardrobe' })).status, 200);
  assert.equal((await post(lena, `/crews/${crew.slug}/edit`, { tagline: 'Mine now' })).status, 400);
  assert.equal((await post(nadia, `/crews/${crew.slug}/edit`, { nowWorkingOn: 'Winter 48-Hour Challenge', openRoles: ['production_designer', 'music_composer'] })).status, 200);
  assert.deepEqual((await post(andre, `/crews/${crew.slug}/members/${nadia.id}`, { crewRole: 'director' })).body.errors, ['The Producer changes by handing the crew over.']);
  assert.equal((await post(andre, `/crews/${crew.slug}/members/${lena.id}`, { crewRole: 'production_assistant' })).status, 200);
  assert.deepEqual((await post(andre, `/crews/${crew.slug}/members/${lena.id}`, { crewRole: 'producer' })).body.errors, ['Pick a crew role from the list.']);
  assert.deepEqual((await post(andre, `/crews/${crew.slug}/producer`, { profileId: lena.id })).body.errors, ['Only the Producer can hand the crew over.']);
  assert.deepEqual((await post(nadia, `/crews/${crew.slug}/members/${nadia.id}/remove`)).body.errors, ['Hand the crew to another member before you leave.']);
});

test('gear: each member offers their own, signs it out for a project, and only the holder, owner or a lead signs it back in', async () => {
  assert.deepEqual((await post(stranger, `/crews/${crew.slug}/gear`, { item: 'Free camera' })).body.errors, ['Only crew members can offer gear to the crew.']);
  const g = (await post(andre, `/crews/${crew.slug}/gear`, { item: 'ARRI Alexa Mini LF', notes: 'Body and 2 batteries.' })).body;
  assert.deepEqual((await post(lena, `/crew-gear/${g}`, { action: 'sign_out' })).body.errors, ['Say which project or challenge the gear is for.']);
  assert.equal((await post(lena, `/crew-gear/${g}`, { action: 'sign_out', outFor: 'Winter 48-Hour Challenge' })).status, 200);
  assert.deepEqual((await post(tomas, `/crew-gear/${g}`, { action: 'sign_out', outFor: 'Something else' })).body.errors, ['Someone has that signed out already.']);
  assert.deepEqual((await post(tomas, `/crew-gear/${g}`, { action: 'sign_in' })).body.errors, ['Only whoever has it, its owner, the Producer or a Co-lead can sign it back in.']);
  const page = (await get(tomas, `/crews/${crew.slug}`)).body;
  assert.equal(page.gear[0].out_to.display_name, 'Lena Park');
  assert.equal(page.gear[0].out_for, 'Winter 48-Hour Challenge');
  assert.equal(page.gear[0].can_sign_in, false);
  assert.equal((await post(lena, `/crew-gear/${g}`, { action: 'sign_in' })).status, 200);
  assert.deepEqual((await post(tomas, `/crew-gear/${g}`, { action: 'remove' })).body.errors, ['Only whoever offered the gear, the Producer or a Co-lead can take it off the list.']);
});

test('crew area and calendar: members add places, resources and props and mark days; leads plan shoot days', async () => {
  const loc = (await post(lena, `/crews/${crew.slug}/area`, { kind: 'location', name: 'Ironbound loft', notes: 'Free on weekends' })).body;
  assert.deepEqual((await post(lena, `/crews/${crew.slug}/area`, { kind: 'vehicle', name: 'Van' })).body.errors, ['Pick location, resource or prop.']);
  assert.deepEqual((await post(tomas, `/crew-area/${loc}/remove`)).body.errors, ['Only whoever added it, the Producer or a Co-lead can take it out.']);
  assert.equal((await post(lena, `/crews/${crew.slug}/availability`, { day: today(2), status: 'free' })).status, 200);
  assert.deepEqual((await post(lena, `/crews/${crew.slug}/availability`, { day: 'soon', status: 'free' })).body.errors, ['Pick a date.']);
  assert.deepEqual((await post(lena, `/crews/${crew.slug}/shoot-days`, { day: today(5) })).body.errors, ['Only the Producer or a Co-lead can do that.']);
  assert.equal((await post(andre, `/crews/${crew.slug}/shoot-days`, { day: today(5), note: 'Challenge shoot' })).status, 200);
  const page = (await get(nadia, `/crews/${crew.slug}`)).body;
  assert.deepEqual(page.area.map((a) => [a.kind, a.name]), [['location', 'Ironbound loft']]);
  assert.deepEqual(page.calendar.days, [{ profile_id: lena.id, day: today(2), status: 'free' }]);
  assert.deepEqual(page.calendar.shoot_days, [{ day: today(5), note: 'Challenge shoot' }]);
  assert.equal((await post(nadia, `/crew-area/${loc}/remove`)).status, 200);
});

test('crews enter challenges: the Producer or a Co-lead enters for the crew, once per challenge, and it shows on both pages', async () => {
  await setModule('challenges', true);
  const id = crypto.randomUUID();
  await w.db.prepare(`insert into challenges (id, slug, title, kind, summary, kickoff_at, production_starts_at, production_ends_at, deadline_at)
    values (?1, 'winter-48', 'Winter 48-Hour Challenge', 'monthly', 'Make a film in 48 hours.', ?2, ?2, ?3, ?3)`).bind(id, at(-DAY), at(2 * DAY)).run();
  const entry = { title: 'Night Exterior', filmUrl: 'https://vimeo.com/1', rightsConfirmed: true, crewId: crew.id };
  assert.deepEqual((await post(lena, `/challenges/${id}/entry`, entry)).body.errors, ['Only the Producer or a Co-lead can enter for the crew.']);
  assert.equal((await post(nadia, `/challenges/${id}/entry`, entry)).status, 200);
  assert.deepEqual((await post(andre, `/challenges/${id}/entry`, { ...entry, title: 'Another' })).body.errors, ['Your crew has entered this challenge already.']);
  const mine = (await get(nadia, `/challenges/${id}/entries`)).body;
  assert.deepEqual(mine[0].crew, { id: crew.id, slug: crew.slug, name: 'Brick City Camera Co.' });
  // Before the deadline only the crew sees its entry, as on the challenge page.
  assert.deepEqual((await get(stranger, `/crews/${crew.slug}`)).body.entries, []);
  assert.deepEqual((await get(lena, `/crews/${crew.slug}`)).body.entries.map((e) => e.title), ['Night Exterior']);
  await setModule('independent_crews', false);
  assert.deepEqual((await post(andre, `/challenges/${id}/entry`, { ...entry, title: 'Off' })).body.errors, ['Independent Crews are switched off right now.']);
  await setModule('independent_crews', true);
  await w.db.prepare('update challenges set deadline_at = ?2 where id = ?1').bind(id, at(-3600e3)).run();
  const page = (await get(stranger, `/crews/${crew.slug}`)).body;
  assert.deepEqual(page.entries.map((e) => [e.title, e.challenge.title]), [['Night Exterior', 'Winter 48-Hour Challenge']]);
  assert.equal(page.work_count, 1);
});

test('projects stay in Projects: a lead links one they own or work on; members save crews', async () => {
  const p = crypto.randomUUID(); const other = crypto.randomUUID();
  await w.db.batch([
    w.db.prepare("insert into projects (id, title, kind, stage, summary, owner_id) values (?1, 'Tráfico', 'project', 'Post', 'A short.', ?2)").bind(p, nadia.id),
    w.db.prepare("insert into projects (id, title, kind, stage, summary, owner_id) values (?1, 'Not ours', 'project', 'Post', 'Someone else.', ?2)").bind(other, stranger.id),
  ]);
  assert.deepEqual((await post(andre, `/crews/${crew.slug}/projects`, { projectId: other })).body.errors, ['Link a project you own or work on.']);
  assert.equal((await post(nadia, `/crews/${crew.slug}/projects`, { projectId: p })).status, 200);
  assert.deepEqual((await get(stranger, `/crews/${crew.slug}`)).body.projects.map((x) => x.title), ['Tráfico']);
  assert.equal((await post(stranger, `/crews/${crew.slug}/save`, { on: true })).status, 200);
  assert.deepEqual((await get(stranger, '/crews?saved=1')).body.map((c) => c.slug), [crew.slug]);
  assert.equal((await get(stranger, '/crews')).body.find((c) => c.slug === crew.slug).saved, true);
});

test('crews near you: matched to the city on the member profile, never device location', async () => {
  const setPlace = (who, place) => w.db.prepare('update profiles set location = ?2 where id = ?1').bind(who.id, place).run();
  await setPlace(stranger, 'Elizabeth, NJ');
  assert.deepEqual((await get(stranger, '/crews?near=1')).body.map((c) => c.slug), [crew.slug]);
  await setPlace(stranger, 'Newark, New Jersey');
  assert.deepEqual((await get(stranger, '/crews?near=1')).body.map((c) => c.slug), [crew.slug], 'same state counts, after same city');
  await setPlace(stranger, 'Boston, MA');
  assert.deepEqual((await get(stranger, '/crews?near=1')).body, []);
  await setPlace(stranger, '');
  assert.deepEqual((await get(stranger, '/crews?near=1')).body, [], 'no city on the profile: nothing');
});

test('crews looking for you: an open role that fits one of your member roles, not crews you are in or asked', async () => {
  const designer = await person({ name: 'Dee Signer', handle: 'deesigner' });
  await w.db.prepare("insert or ignore into role_categories (id, label, sort_order) values ('crew', 'Crew', 1)").run();
  await w.db.prepare("insert or ignore into roles (id, label, category_id) values ('art-director', 'Art Director', 'crew'), ('editor', 'Editor', 'crew')").run();
  await w.db.prepare("insert into profile_roles (profile_id, role_id, rank) values (?1, 'art-director', 1)").bind(designer.id).run();
  const found = (await get(designer, '/crews?for_me=1')).body;
  assert.deepEqual(found.map((c) => [c.slug, c.matched_roles, c.remote]), [[crew.slug, ['production_designer'], false]]);
  assert.deepEqual((await get(stranger, '/crews?for_me=1')).body, [], 'no matching role: nothing');
  await post(designer, `/crews/${crew.slug}/join`, { crewRole: 'production_designer' });
  assert.deepEqual((await get(designer, '/crews?for_me=1')).body, [], 'asked already: left out');
});

test('only the Producer makes or unmakes a Co-lead; a project in a private Room stays there', async () => {
  const tmp = await person({ name: 'Co Two', handle: 'cotwo' });
  await post(nadia, `/crews/${crew.slug}/invite`, { profileId: tmp.id, crewRole: 'writer', standing: 'co_lead' });
  const inv = (await get(tmp, '/crew-invites')).body.find((r) => r.crew.slug === crew.slug);
  assert.equal((await post(tmp, `/crew-requests/${inv.id}/answer`, { decision: 'accepted' })).status, 200);
  assert.deepEqual((await post(andre, `/crews/${crew.slug}/members/${tmp.id}`, { standing: 'member' })).body.errors, ['Only the Producer can make or unmake a Co-lead.']);
  const tmp2 = await person({ name: 'Would Be Co', handle: 'wouldbeco' });
  assert.deepEqual((await post(andre, `/crews/${crew.slug}/invite`, { profileId: tmp2.id, crewRole: 'editor', standing: 'co_lead' })).body.errors, ['Only the Producer can make someone a Co-lead.']);
  assert.equal((await post(andre, `/crews/${crew.slug}/invite`, { profileId: tmp2.id, crewRole: 'editor', standing: 'member' })).status, 200);
  assert.equal((await post(nadia, `/crews/${crew.slug}/members/${tmp.id}/remove`)).status, 200);
  const sp = crypto.randomUUID(); const pr = crypto.randomUUID();
  await w.db.batch([
    w.db.prepare("insert into spaces (id, slug, name, visibility, kind) values (?1, 'secret-room', 'Secret Room', 'private', 'group')").bind(sp),
    w.db.prepare("insert into projects (id, title, kind, stage, summary, owner_id, space_id) values (?1, 'Hush', 'project', 'Post', 'Private.', ?2, ?3)").bind(pr, nadia.id, sp),
  ]);
  assert.deepEqual((await post(nadia, `/crews/${crew.slug}/projects`, { projectId: pr })).body.errors, ['Projects in a private Room stay in that Room.']);
});

test('remote crews: In person, Remote or Both; Remote OK roles reach editors anywhere; the Remote filter', async () => {
  const remote = (await post(nadia, '/crews', { name: 'Anywhere Post House', workMode: 'remote', openRoles: [{ crewRole: 'colorist', remoteOk: true }] })).body;
  assert.equal((await post(admin, `/crews/${remote.slug}/decide`, { decision: 'approved' })).status, 200);
  assert.deepEqual((await post(nadia, '/crews', { name: 'Odd Mode Crew', workMode: 'sometimes' })).body.errors, ['Pick In person, Remote or Both.']);
  // A local crew keeps its home base and marks one role Remote OK.
  assert.equal((await post(nadia, `/crews/${crew.slug}/edit`, { workMode: 'both', openRoles: ['production_designer', { crewRole: 'editor', remoteOk: true }] })).status, 200);
  const page = (await get(nadia, `/crews/${crew.slug}`)).body;
  assert.equal(page.work_mode, 'both');
  assert.deepEqual([page.open_roles, page.remote_roles], [['production_designer', 'editor'], ['editor']]);
  const rem = (await get(nadia, `/crews/${remote.slug}`)).body;
  assert.deepEqual([rem.work_mode, rem.home_base, rem.remote_roles], ['remote', '', ['colorist']]);
  // The Remote filter: remote or both, or any Remote OK role.
  assert.deepEqual((await get(stranger, '/crews?remote=1')).body.map((c) => c.slug).sort(), [remote.slug, crew.slug].sort());
  // An editor far away still sees the local crew's Remote OK editor role; a remote crew never shows as "near".
  const ed = await person({ name: 'Far Editor', handle: 'fareditor' });
  await w.db.prepare('update profiles set location = ?2 where id = ?1').bind(ed.id, 'Lisbon, Portugal').run();
  await w.db.prepare("insert into profile_roles (profile_id, role_id, rank) values (?1, 'editor', 1)").bind(ed.id).run();
  const forEd = (await get(ed, '/crews?for_me=1')).body;
  assert.deepEqual(forEd.map((c) => [c.slug, c.matched_roles, c.remote]), [[crew.slug, ['editor'], true]]);
  assert.ok(!(await get(nadia, '/crews?near=1')).body.some((c) => c.slug === remote.slug));
  await post(nadia, `/crews/${crew.slug}/edit`, { workMode: 'in_person', openRoles: ['production_designer'] });
});

test('a Producer who deletes their account hands the crew to the longest-serving Co-lead', async () => {
  const boss = await person({ name: 'Boss Gone', handle: 'bossgone' });
  const co = await person({ name: 'Co Stays', handle: 'costays' });
  const made = (await post(boss, '/crews', { name: 'Leaving Soon', invites: [{ profileId: co.id, crewRole: 'director', standing: 'co_lead' }] })).body;
  await post(admin, `/crews/${made.slug}/decide`, { decision: 'approved' });
  const inv = (await get(co, '/crew-invites')).body.find((r) => r.crew.slug === made.slug);
  await post(co, `/crew-requests/${inv.id}/answer`, { decision: 'accepted' });
  await post(boss, `/crews/${made.slug}/gear`, { item: 'Tripod' });
  assert.equal((await post(boss, '/account/delete', { confirmHandle: 'bossgone' })).status, 200);
  const page = (await get(co, `/crews/${made.slug}`)).body;
  assert.deepEqual(page.members.map((x) => [x.card.display_name, x.crew_role]), [['Co Stays', 'producer']]);
  assert.deepEqual(page.gear, []);
});

test('handing over, leaving and taking out keep the group in step', async () => {
  const space = (await w.db.prepare('select space_id from crews where id = ?1').bind(crew.id).first()).space_id;
  assert.equal((await post(nadia, `/crews/${crew.slug}/producer`, { profileId: andre.id, oldProducerRole: 'director' })).status, 200);
  const page = (await get(nadia, `/crews/${crew.slug}`)).body;
  assert.deepEqual(page.members.find((m) => m.card.id === nadia.id).crew_role, 'director');
  assert.deepEqual(page.members.find((m) => m.card.id === nadia.id).standing, 'co_lead');
  assert.deepEqual(page.members.find((m) => m.card.id === andre.id).crew_role, 'producer');
  assert.deepEqual((await post(nadia, `/crews/${crew.slug}/members/${andre.id}/remove`)).body.errors, ["The Producer can't be taken out of the crew."]);
  assert.equal((await post(tomas, `/crews/${crew.slug}/members/${tomas.id}/remove`)).status, 200, 'a member can leave');
  assert.equal(await w.db.prepare('select 1 from space_members where space_id = ?1 and profile_id = ?2').bind(space, tomas.id).first(), null);
  assert.equal((await post(nadia, `/crews/${crew.slug}/members/${lena.id}/remove`)).status, 200, 'a Co-lead takes a member out');
  assert.equal(await w.db.prepare('select 1 from space_members where space_id = ?1 and profile_id = ?2').bind(space, lena.id).first(), null);
});

test('a declined crew stays with the member who asked, with the note; archived crews leave the directory', async () => {
  const made = (await post(june, '/crews', { name: 'Queens Horror Club' })).body;
  assert.equal((await post(admin, `/crews/${made.slug}/decide`, { decision: 'declined', note: 'Please add a tagline and ask again.' })).status, 200);
  const seen = (await get(june, '/crews')).body.find((c) => c.slug === made.slug);
  assert.deepEqual([seen.status, seen.decision_note], ['declined', 'Please add a tagline and ask again.']);
  assert.equal((await get(stranger, '/crews')).body.find((c) => c.slug === made.slug), undefined);
  assert.equal((await post(june, `/crews/${made.slug}/join`, { crewRole: 'writer' })).body.errors[0], 'This crew is waiting for approval.');
  assert.equal((await post(admin, `/crews/${crew.slug}/decide`, { decision: 'archived' })).status, 200);
  assert.equal((await get(stranger, '/crews')).body.find((c) => c.slug === crew.slug), undefined);
  assert.equal((await get(stranger, `/crews/${crew.slug}`)).body, null);
  assert.equal((await post(admin, `/crews/${crew.slug}/decide`, { decision: 'restored' })).status, 200);
});

test('signed-out visitors and accounts that cannot sign in cannot start crews', async () => {
  const bot = await person({ name: 'Helper Bot', handle: 'helperbot', ai: 1 });
  assert.equal((await post(bot, '/crews', { name: 'Bot Crew' })).status, 401);
  assert.equal((await post(null, '/crews', { name: 'Ghost Crew' })).status, 401);
});
