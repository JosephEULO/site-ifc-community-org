// Chapters (migrations/0029_chapters.sql; Joey, Nov 18 and 20, 2026): ten local chapters, all closed to start, the area
// rule ("Only filmmakers from that chapter area can participate", "Others a visit", "Unless invited"), invites by the
// Super Admin and coordinators, holds by the Super Admin, all logged. Behind the chapters switch, which starts off.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { placeInArea, takesPartIn, isChapterSubdomain, foldText } from '../src/modules/chapters.js';

let w;
let n = 0;
const NYC = 'c4a7e000-0000-4000-8000-000000000001';
const PARIS = 'c4a7e000-0000-4000-8000-000000000008';
const NYC_SPACE = '77777777-7777-4777-8777-000000000001';
const OTHER_SPACE = '77777777-7777-4777-8777-000000000002';
const DAY = 86400e3;

async function person({ name = 'Test Person', handle, role = 'member', tier = 'community', place = null } = {}) {
  const id = crypto.randomUUID();
  const token = 'chp' + String(++n).padStart(4, '0') + 'z'.repeat(40);
  handle ??= 'ch' + n;
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, tier, location) values (?1, ?2, ?3, ?4, ?5, ?6, ?7)').bind(id, `${handle}@example.test`, name, handle, role, tier, ''),
    w.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + DAY).toISOString()),
    ...(place ? [w.db.prepare('insert into member_places (profile_id, country_code, region, city) values (?1, ?2, ?3, ?4)').bind(id, ...place)] : []),
  ]);
  return { id, token, handle, name };
}
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const get = (who, path) => w.call(path, { token: who?.token });
const setModule = (id, on) => w.db.prepare('insert into community_modules (id, enabled) values (?1, ?2) on conflict (id) do update set enabled = excluded.enabled').bind(id, on ? 1 : 0).run();
const errors = (r) => r.body?.errors;
const audits = async (summary) => (await w.db.prepare('select * from audit_log where summary = ?1 order by id').bind(summary).all()).results;
const join = (space, ...people) => w.db.batch(people.map((p) => w.db.prepare('insert or ignore into space_members (space_id, profile_id) values (?1, ?2)').bind(space, p.id)));
const AREA_NO = 'The New York City chapter is for filmmakers in its area. You can look around, and the Super Admin can let you in.';
const draftOf = (c, over = {}) => ({ slug: c.slug, name: c.name, area: c.area, description: c.description, spaceId: c.space_id, timeZone: c.time_zone,
  language: c.language, isOpen: c.is_open, guestPreview: c.guest_preview, ...over });
async function makePost(author, space, kind = 'post') {
  const id = crypto.randomUUID();
  await w.db.prepare("insert into posts (id, author_id, space_id, visibility, body, kind, created_at) values (?1, ?2, ?3, 'members', 'Night shoot this Friday', ?4, ?5)")
    .bind(id, author.id, space, kind, new Date().toISOString()).run();
  return id;
}
async function makeEvent(space) {
  const id = crypto.randomUUID();
  await w.db.prepare(`insert into events (id, title, kind, starts_at, location, summary, approval, status, space_id) values (?1, 'Brooklyn meetup', 'meetup', ?2, 'Brooklyn', 'Bring a camera.', 'approved', 'scheduled', ?3)`)
    .bind(id, new Date(Date.now() + 7 * DAY).toISOString(), space).run();
  return id;
}

let admin; let brooklyn; let columbus; let queens; let coord; let visitorMember;

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  await w.db.batch([
    w.db.prepare("insert into spaces (id, slug, name, tagline, visibility, kind) values (?1, 'nyc-chapter', 'New York City Chapter', 'Local talk', 'members', 'group')").bind(NYC_SPACE),
    w.db.prepare("insert into spaces (id, slug, name, tagline, visibility, kind) values (?1, 'night-crew', 'Night Crew', '', 'members', 'group')").bind(OTHER_SPACE),
  ]);
  admin = await person({ name: 'Joey Admin', handle: 'joeyadm', role: 'super_admin' });
  brooklyn = await person({ name: 'Bea Brooklyn', handle: 'beabk', tier: 'filmmaker', place: ['US', 'New York', 'Brooklyn'] });
  columbus = await person({ name: 'Cal Columbus', handle: 'calcol', tier: 'filmmaker', place: ['US', 'Ohio', 'Columbus'] });
  queens = await person({ name: 'Quinn Queens', handle: 'quinnq', tier: 'filmmaker', place: ['US', 'New York', 'Queens'] });
  coord = await person({ name: 'Cora Coordinator', handle: 'coracoord', tier: 'filmmaker', place: ['US', 'Florida', 'Orlando'] });
  visitorMember = await person({ name: 'Vic Elsewhere', handle: 'vicels', place: ['GB', 'England', 'Leeds'] });
  await join(NYC_SPACE, brooklyn, columbus, queens, visitorMember);
});
after(() => w?.mf.dispose());

test('the rules as plain functions: places compare without case or accents; invites and holds come before the place', () => {
  const areas = [{ country_code: 'FR', region: 'Île-de-France', city: '' }, { country_code: 'US', region: 'New York', city: 'Brooklyn' }];
  assert.equal(placeInArea({ country_code: 'FR', region: 'ile-de-france', city: 'Paris' }, areas), true);
  assert.equal(placeInArea({ country_code: 'US', region: 'New York', city: 'BROOKLYN ' }, areas), true);
  assert.equal(placeInArea({ country_code: 'US', region: 'New York', city: 'Albany' }, areas), false);
  assert.equal(placeInArea(null, areas), false);
  assert.equal(foldText('São Paulo'), 'sao paulo');
  const place = { country_code: 'US', region: 'Ohio', city: 'Columbus' };
  assert.equal(takesPartIn({ place, areas, access: null }), false);
  assert.equal(takesPartIn({ place, areas, access: 1 }), true, 'an invite');
  assert.equal(takesPartIn({ place: { country_code: 'US', region: 'New York', city: 'Brooklyn' }, areas, access: 0 }), false, 'a hold');
  assert.equal(takesPartIn({ place, areas, access: 0, coordinator: true }), true, 'coordinators come first');
  assert.equal(isChapterSubdomain('nyc'), true);
  assert.equal(isChapterSubdomain('www'), false);
  assert.equal(isChapterSubdomain('-nyc'), false);
});

test('the switch starts off: nothing changes for anyone, and only the Super Admin sees the ten closed chapters', async () => {
  assert.equal((await w.db.prepare("select enabled from community_modules where id = 'chapters'").first()).enabled, 0);
  assert.equal((await w.db.prepare("select enabled from community_modules where id = 'guest_preview'").first()).enabled, 0);
  assert.deepEqual((await get(brooklyn, '/chapters')).body, []);
  assert.deepEqual((await get(null, '/chapters')).body, []);
  assert.equal((await get(brooklyn, '/chapters/slug/nyc')).body, null);
  const all = (await get(admin, '/chapters')).body;
  assert.deepEqual(all.map((c) => c.slug), ['nyc', 'newjersey', 'chicago', 'philly', 'orlando', 'vegas', 'london', 'paris', 'bangkok', 'brazil']);
  assert.ok(all.every((c) => c.is_open === false && c.guest_preview === false));
  assert.equal(all[0].modules.events, true, 'the ten start with the community pages on');
  assert.equal(all[7].language, 'fr');
  assert.deepEqual(all[1].areas.map((a) => [a.country_code, a.region, a.city]), [['US', 'New Jersey', '']]);

  // Link the Space while it's off: the area rule still changes nothing, for posts, comments, reactions, events or RSVPs.
  assert.equal((await post(admin, `/chapters/${NYC}/edit`, draftOf(all[0], { spaceId: NYC_SPACE }))).body, true);
  const made = await post(columbus, '/posts', { body: 'Hello from Ohio', audience: NYC_SPACE });
  assert.equal(made.status, 200, JSON.stringify(made.body));
  assert.equal((await post(columbus, `/posts/${made.body.id}/comments`, { body: 'Me again' })).status, 200);
  assert.equal((await post(columbus, `/posts/${made.body.id}/react`, { kind: 'heart' })).status, 200);
  const ev = await makeEvent(NYC_SPACE);
  assert.equal((await post(columbus, `/events/${ev}/rsvp`, { status: 'going' })).body, 'going');
  assert.deepEqual(errors(await post(columbus, `/chapters/${NYC}/join`)), ['Chapters are switched off right now.']);
});

test('reading: closed chapters are hidden from members and visitors; open ones show, with members only to members', async () => {
  await setModule('chapters', true);
  assert.deepEqual((await get(brooklyn, '/chapters')).body, [], 'all ten are still closed');
  assert.equal((await get(null, '/chapters/slug/nyc')).body, null);
  const nyc = (await get(admin, '/chapters/slug/nyc')).body;
  assert.equal(nyc.space_id, NYC_SPACE);
  assert.equal((await post(admin, `/chapters/${NYC}/edit`, draftOf(nyc, { isOpen: true }))).body, true);
  assert.deepEqual((await get(brooklyn, '/chapters')).body.map((c) => c.slug), ['nyc']);
  assert.deepEqual((await get(null, '/chapters')).body.map((c) => c.slug), ['nyc']);
  const mine = (await get(brooklyn, '/chapters/slug/nyc')).body;
  assert.equal(mine.takes_part, true);
  assert.equal((await get(columbus, '/chapters/slug/nyc')).body.takes_part, false);
  assert.equal((await get(null, '/chapters/slug/nyc')).body.takes_part, false);
  assert.equal((await get(null, '/chapters/slug/paris')).body, null, 'still closed');
  assert.equal((await post(brooklyn, `/chapters/${NYC}/join`)).body, true);
  assert.deepEqual((await get(columbus, '/chapters/slug/nyc')).body.member_ids, [brooklyn.id]);
  assert.deepEqual((await get(null, '/chapters/slug/nyc')).body.member_ids, [], 'visitors don’t see who joined');
  assert.equal((await get(null, '/chapters/slug/nyc')).body.member_count, 1);
  assert.deepEqual((await get(columbus, `/members/${brooklyn.id}/chapters`)).body, [NYC]);
  assert.deepEqual((await get(null, `/members/${brooklyn.id}/chapters`)).body, []);
  assert.deepEqual(errors(await post(columbus, `/chapters/${NYC}/join`)), ['This chapter is for filmmakers in its area. Its coordinators can invite you.']);
  assert.deepEqual(errors(await post(brooklyn, `/chapters/${PARIS}/join`)), ['That chapter isn’t here.'], 'closed chapters can’t be joined');
});

test('Super Admin edits: settings, pages, places, order and new chapters, each logged; members and coordinators can’t', async () => {
  const paris = (await get(admin, '/chapters/slug/paris')).body;
  assert.deepEqual(errors(await post(brooklyn, `/chapters/${PARIS}/edit`, draftOf(paris, { description: 'Mine' }))), ['Only the Super Admin and this chapter’s coordinators can change it.']);
  assert.equal((await post(brooklyn, '/chapters', draftOf(paris, { slug: 'rome', name: 'Rome' }))).status, 403);
  const bad = await post(admin, '/chapters', draftOf(paris, { slug: 'www', name: 'x', timeZone: 'Mars/Base', language: 'de' }));
  assert.deepEqual(errors(bad), ['A chapter name is 2 to 80 characters.', 'The subdomain is 1 to 32 lowercase letters, numbers or dashes (not at the start or end), and not one the Collective keeps, like www or api.',
    'Pick a time zone from the list.', 'Pick one of the site’s languages.']);
  assert.deepEqual(errors(await post(admin, '/chapters', draftOf(paris, { name: 'Paris Two' }))), ['Another chapter already uses that address.']);
  assert.deepEqual(errors(await post(admin, '/chapters', draftOf(paris, { slug: 'rome', name: 'Rome', spaceId: NYC_SPACE }))), ['That Space already belongs to another chapter.']);
  const rome = (await post(admin, '/chapters', draftOf(paris, { slug: 'rome', name: 'Rome', area: 'Rome, Italy', timeZone: 'Europe/Rome', language: 'en' }))).body;
  assert.equal(typeof rome, 'string');
  const romeRow = (await get(admin, '/chapters/slug/rome')).body;
  assert.deepEqual(romeRow.modules, {}, 'a new chapter starts with no pages on');
  assert.equal(romeRow.position, 11);
  assert.equal((await audits('Added the Rome chapter')).length, 1);

  assert.equal((await post(admin, `/chapters/${PARIS}/edit`, draftOf(paris, { timeZone: 'Europe/Paris', guestPreview: true, area: 'Île-de-France' }))).body, true);
  const edited = await audits('Edited the Paris chapter');
  assert.equal(JSON.parse(edited.at(-1).detail).changed, 'Changed area, guest preview on');
  assert.equal((await post(admin, `/chapters/${PARIS}/modules`, { moduleId: 'events', enabled: false })).body, true);
  assert.equal((await get(admin, '/chapters/slug/paris')).body.modules.events, false);
  assert.equal((await audits('Turned events off for the Paris chapter')).length, 1);
  assert.deepEqual(errors(await post(admin, `/chapters/${PARIS}/modules`, { moduleId: 'rough-cuts', enabled: true })), ['That didn’t work. Try again.']);
  assert.equal((await post(brooklyn, `/chapters/${PARIS}/modules`, { moduleId: 'events', enabled: true })).status, 403);

  const place = (await post(admin, `/chapters/${PARIS}/areas`, { countryCode: 'fr', region: 'Normandie', city: 'Rouen' })).body;
  assert.deepEqual([place.country_code, place.region, place.city], ['FR', 'Normandie', 'Rouen']);
  assert.deepEqual(errors(await post(admin, `/chapters/${PARIS}/areas`, { countryCode: 'FR', region: 'normandie', city: 'rouen' })), ['That place is already on the list.']);
  assert.deepEqual(errors(await post(admin, `/chapters/${PARIS}/areas`, { countryCode: 'France', region: '', city: 'Rouen' })), ['Pick a country.', 'Add the state or region the city is in.']);
  assert.equal((await audits("Added Rouen, Normandie, FR to the Paris chapter's area")).length, 1);
  assert.equal((await post(admin, `/chapters/${PARIS}/areas/${place.id}/remove`)).body, true);
  assert.equal((await audits("Took Rouen, Normandie, FR out of the Paris chapter's area")).length, 1);

  assert.equal((await post(admin, `/chapters/${rome}/move`, { direction: 'up' })).body, true);
  assert.deepEqual((await get(admin, '/chapters')).body.slice(-2).map((c) => c.slug), ['rome', 'brazil']);
  await w.db.prepare("update chapters set is_open = 1 where id = ?1").bind(rome).run();
  await w.db.prepare("insert into chapter_members (chapter_id, profile_id, joined_at) values (?1, ?2, 'before archive')").bind(rome, brooklyn.id).run();
  assert.equal((await post(brooklyn, `/chapters/${rome}/archive`)).status, 403);
  assert.equal((await post(admin, `/chapters/${rome}/remove`)).body, true);
  const archived = (await get(admin, '/chapters/slug/rome')).body;
  assert.equal(archived.id, rome);
  assert.ok(archived.archived_at);
  assert.equal(archived.is_open, false);
  assert.deepEqual(archived.member_ids, [brooklyn.id]);
  assert.notEqual((await post(admin, `/chapters/${rome}/join`)).body, true);
  assert.equal((await get(brooklyn, '/chapters/slug/rome')).body, null);
  assert.equal((await post(brooklyn, `/chapters/${rome}/restore`)).status, 403);
  assert.equal((await post(admin, `/chapters/${rome}/archive`)).body, true);
  assert.equal((await audits('Archived the Rome chapter')).length, 1);
  assert.equal((await post(admin, `/chapters/${rome}/restore`)).body, true);
  const restored = (await get(admin, '/chapters/slug/rome')).body;
  assert.equal(restored.archived_at, null);
  assert.equal(restored.is_open, true);
  assert.deepEqual(restored.member_ids, [brooklyn.id]);
  assert.equal((await audits('Restored the Rome chapter')).length, 1);
});

test('coordinators: picked by the Super Admin, they moderate the Space, edit the description only, invite and take invites back (logged); holds are the Super Admin’s', async () => {
  assert.equal((await post(coord, `/chapters/${NYC}/coordinators`, { profileId: coord.id })).status, 403);
  assert.equal((await post(admin, `/chapters/${NYC}/coordinators`, { profileId: coord.id })).body, true);
  assert.equal((await audits('Made Cora Coordinator a coordinator of the New York City chapter')).length, 1);
  assert.ok(await w.db.prepare('select 1 from space_moderators where space_id = ?1 and profile_id = ?2').bind(NYC_SPACE, coord.id).first());
  assert.ok(await w.db.prepare('select 1 from space_members where space_id = ?1 and profile_id = ?2').bind(NYC_SPACE, coord.id).first());
  const nyc = (await get(coord, '/chapters/slug/nyc')).body;
  assert.deepEqual(nyc.coordinator_ids, [coord.id]);
  assert.equal(nyc.takes_part, true, 'a coordinator takes part wherever they live');

  assert.equal((await post(coord, `/chapters/${NYC}/edit`, draftOf(nyc, { description: 'Five boroughs, one crew.' }))).body, true);
  assert.deepEqual(errors(await post(coord, `/chapters/${NYC}/edit`, draftOf(nyc, { name: 'Gotham' }))), ['Only the Super Admin can change a chapter’s name, subdomain, area, Space, order or settings.']);
  assert.equal((await post(coord, `/chapters/${NYC}/cover`, { cover: { path: `chapter/${NYC}/banner/a.webp`, focusX: 40, focusY: 60, zoom: 1.2 } })).body, true);
  assert.deepEqual(errors(await post(coord, `/chapters/${NYC}/cover`, { cover: { path: `chapter/${PARIS}/banner/a.webp` } })), ['That picture can’t be used.']);
  assert.deepEqual((await get(brooklyn, '/chapters/slug/nyc')).body.cover, { path: `chapter/${NYC}/banner/a.webp`, focusX: 40, focusY: 60, zoom: 1.2 });
  assert.deepEqual(errors(await post(coord, `/chapters/${PARIS}/edit`, draftOf((await get(admin, '/chapters/slug/paris')).body, { description: 'x' }))), ['Only the Super Admin and this chapter’s coordinators can change it.']);

  // Invites: the coordinator invites Columbus, who then takes part; the coordinator can't hold anyone or lift a hold.
  assert.equal((await post(coord, `/chapters/${NYC}/access`, { profileId: columbus.id, allowed: true })).body, true);
  assert.equal((await audits('Invited Cal Columbus to the New York City chapter')).length, 1);
  assert.equal((await audits('Invited Cal Columbus to the New York City chapter'))[0].actor_id, coord.id);
  assert.equal((await get(columbus, '/chapters/slug/nyc')).body.takes_part, true);
  const list = (await get(coord, `/chapters/${NYC}/access`)).body;
  assert.deepEqual(list.map((a) => [a.profile_id, a.allowed, a.set_by]), [[columbus.id, true, coord.id]]);
  assert.deepEqual((await get(brooklyn, `/chapters/${NYC}/access`)).body, [], 'members see no one’s invites');
  assert.deepEqual(errors(await post(brooklyn, `/chapters/${NYC}/access`, { profileId: columbus.id, allowed: true })), ['Only the Super Admin and the chapter’s coordinators invite members.']);
  assert.deepEqual(errors(await post(coord, `/chapters/${NYC}/access`, { profileId: queens.id, allowed: false })), ['Only the Super Admin keeps members out or lets them back.']);

  // Take-back, then invite again for the area tests below.
  assert.equal((await post(coord, `/chapters/${NYC}/access`, { profileId: columbus.id, allowed: null })).body, true);
  assert.equal((await audits("Took back Cal Columbus's invite to the New York City chapter")).length, 1);
  assert.equal((await get(columbus, '/chapters/slug/nyc')).body.takes_part, false);

  // The Super Admin holds Queens (inside the area); the coordinator can't undo it.
  assert.equal((await post(admin, `/chapters/${NYC}/access`, { profileId: queens.id, allowed: false })).body, true);
  assert.equal((await audits('Kept Quinn Queens out of the New York City chapter')).length, 1);
  assert.deepEqual(errors(await post(coord, `/chapters/${NYC}/access`, { profileId: queens.id, allowed: true })), ['Only the Super Admin keeps members out or lets them back.']);
  assert.deepEqual(errors(await post(coord, `/chapters/${NYC}/access`, { profileId: queens.id, allowed: null })), ['Only the Super Admin keeps members out or lets them back.']);
  assert.deepEqual(errors(await post(queens, `/chapters/${NYC}/join`)), ['This chapter is for filmmakers in its area. Its coordinators can invite you.'], 'a hold keeps them out of joining');
});

test('the area rule in the chapter’s Space: a member from the area writes; a visitor reads only; an invited member writes; a hold keeps a member out', async () => {
  const p = await makePost(brooklyn, NYC_SPACE);
  // From the area: post, comment, react.
  assert.equal((await post(brooklyn, '/posts', { body: 'Shoot Friday?', audience: NYC_SPACE })).status, 200);
  assert.equal((await post(brooklyn, `/posts/${p}/comments`, { body: 'Count me in' })).status, 200);
  // A visitor (Columbus, no invite now): every write in the Space is refused, with the chapter's words.
  assert.deepEqual(errors(await post(columbus, '/posts', { body: 'Hello', audience: NYC_SPACE })), [AREA_NO]);
  assert.deepEqual(errors(await post(columbus, `/posts/${p}/comments`, { body: 'Hi' })), [AREA_NO]);
  assert.deepEqual(errors(await post(columbus, `/posts/${p}/react`, { kind: 'applause' })), [AREA_NO]);
  assert.equal((await get(columbus, `/posts/${p}`)).status, 200, 'visitors still read');
  const ev = await makeEvent(NYC_SPACE);
  assert.deepEqual(errors(await post(columbus, `/events/${ev}/rsvp`, { status: 'going' })), [AREA_NO]);
  assert.equal((await post(brooklyn, `/events/${ev}/rsvp`, { status: 'going' })).body, 'going');
  const made = await post(columbus, '/events', { title: 'Ohio comes to NYC', kind: 'Meetup', startsAt: new Date(Date.now() + 9 * DAY).toISOString(), endsAt: null,
    location: 'Brooklyn', online: false, spaceId: NYC_SPACE, summary: 'A visit from Ohio to Brooklyn.', description: '', status: 'scheduled' });
  assert.deepEqual(errors(made), [AREA_NO]);
  // Outside the chapter's Space nothing changes.
  assert.equal((await post(columbus, '/posts', { body: 'Hello crew', audience: OTHER_SPACE })).status, 200);
  // Leeds (no invite) is refused too; the Super Admin always takes part.
  assert.deepEqual(errors(await post(visitorMember, `/posts/${p}/comments`, { body: 'Hi from Leeds' })), [AREA_NO]);
  assert.equal((await post(admin, `/posts/${p}/comments`, { body: 'Welcome all' })).status, 200);

  // Invited: Columbus writes like a local, and can join.
  assert.equal((await post(coord, `/chapters/${NYC}/access`, { profileId: columbus.id, allowed: true })).body, true);
  assert.equal((await post(columbus, `/posts/${p}/comments`, { body: 'Thanks for the invite' })).status, 200);
  assert.equal((await post(columbus, `/events/${ev}/rsvp`, { status: 'interested' })).body, 'interested');
  assert.equal((await post(columbus, `/chapters/${NYC}/join`)).body, true);

  // Held: Queens lives in Queens but is kept out.
  assert.deepEqual(errors(await post(queens, `/posts/${p}/comments`, { body: 'Hello' })), [AREA_NO]);
  assert.deepEqual(errors(await post(queens, '/posts', { body: 'Hello', audience: NYC_SPACE })), [AREA_NO]);
  // Lifting the hold: their place decides again.
  assert.equal((await post(admin, `/chapters/${NYC}/access`, { profileId: queens.id, allowed: null })).body, true);
  assert.equal((await audits('Stopped keeping Quinn Queens out of the New York City chapter')).length, 1);
  assert.equal((await post(queens, `/posts/${p}/comments`, { body: 'Back in' })).status, 200);
});

test('poll votes and answer upvotes in the chapter’s Space follow the area rule (Code check L1)', async () => {
  const poll = await makePost(brooklyn, NYC_SPACE);
  { const r = await post(brooklyn, `/posts/${poll}/poll`, { options: ['Friday', 'Saturday'] }); assert.equal(r.status, 200, JSON.stringify(r.body)); }
  assert.deepEqual(errors(await post(visitorMember, `/posts/${poll}/poll/vote`, { choice: 1 })), [AREA_NO]);
  { const r = await post(queens, `/posts/${poll}/poll/vote`, { choice: 1 }); assert.equal(r.status, 200, JSON.stringify(r.body)); }

  const q = await makePost(brooklyn, NYC_SPACE, 'question');
  const answer = (await post(queens, `/posts/${q}/comments`, { body: 'Try the Navy Yard' })).body.id;
  assert.deepEqual(errors(await post(visitorMember, `/comments/${answer}/answer-vote`, { up: true })), [AREA_NO]);
  assert.equal((await post(brooklyn, `/comments/${answer}/answer-vote`, { up: true })).body, true);
  assert.equal((await post(columbus, `/comments/${answer}/answer-vote`, { up: true })).body, true, 'invited');
  // Taking a vote back is always allowed.
  assert.equal((await post(visitorMember, `/comments/${answer}/answer-vote`, { up: false })).body, true);

  // Switching the module off: nothing changes for anyone again.
  await setModule('chapters', false);
  assert.equal((await post(visitorMember, `/posts/${poll}/poll/vote`, { choice: 1 })).status, 200);
  assert.equal((await post(visitorMember, `/comments/${answer}/answer-vote`, { up: true })).body, true);
  await setModule('chapters', true);
});

test('taking the coordinator role away takes back only what it gave; a deleted account forgets its chapters', async () => {
  // Brooklyn already belonged to the Space: made coordinator, then removed, they stay a member there.
  assert.equal((await post(admin, `/chapters/${NYC}/coordinators`, { profileId: brooklyn.id })).body, true);
  assert.equal((await post(admin, `/chapters/${NYC}/coordinators/${brooklyn.id}/remove`)).body, true);
  assert.equal((await audits('Bea Brooklyn no longer coordinates the New York City chapter')).length, 1);
  assert.ok(await w.db.prepare('select 1 from space_members where space_id = ?1 and profile_id = ?2').bind(NYC_SPACE, brooklyn.id).first());
  assert.equal(await w.db.prepare('select 1 from space_moderators where space_id = ?1 and profile_id = ?2').bind(NYC_SPACE, brooklyn.id).first(), null);
  // Cora: the role made her a member and a moderator; moving the chapter to another Space moves both.
  const nyc = (await get(admin, '/chapters/slug/nyc')).body;
  assert.equal((await post(admin, `/chapters/${NYC}/edit`, draftOf(nyc, { spaceId: OTHER_SPACE }))).body, true);
  assert.equal(await w.db.prepare('select 1 from space_members where space_id = ?1 and profile_id = ?2').bind(NYC_SPACE, coord.id).first(), null);
  assert.ok(await w.db.prepare('select 1 from space_moderators where space_id = ?1 and profile_id = ?2').bind(OTHER_SPACE, coord.id).first());
  assert.equal((await post(admin, `/chapters/${NYC}/edit`, draftOf(nyc, { spaceId: NYC_SPACE }))).body, true);
  // Columbus deletes their account: their chapter rows go.
  assert.equal((await post(columbus, '/account/delete', { confirmHandle: columbus.handle })).body.ok, true);
  for (const t of ['chapter_members', 'chapter_access']) {
    assert.equal((await w.db.prepare(`select count(*) as n from ${t} where profile_id = ?1`).bind(columbus.id).first()).n, 0, t);
  }
});

test('Room chat follows the area rule; holds stay the Super Admin’s; taking a member out is logged; the Lounge and the Lab can’t be a chapter’s Space', async () => {
  await setModule('chapters', true);
  await post(admin, `/admin/spaces/${NYC_SPACE}/modules/room_chat`, { on: true });
  // Room chat in the chapter's Space (Code check M1): from the area writes, a visitor doesn't.
  assert.equal((await post(brooklyn, `/spaces/${NYC_SPACE}/chat`, { body: 'Who has a gaffer for Friday?' })).status, 200);
  assert.deepEqual(errors(await post(visitorMember, `/spaces/${NYC_SPACE}/chat`, { body: 'Hi from Leeds' })), [AREA_NO]);
  // A hold shows in the Super Admin's list but not in a coordinator's (Governor L2).
  assert.equal((await post(admin, `/chapters/${NYC}/access`, { profileId: visitorMember.id, allowed: false })).body, true);
  assert.ok((await get(admin, `/chapters/${NYC}/access`)).body.some((r) => r.profile_id === visitorMember.id && r.allowed === false));
  assert.equal((await get(coord, `/chapters/${NYC}/access`)).body.some((r) => r.allowed === false), false);
  // The Super Admin taking a member out is logged (Code check L1).
  assert.equal((await post(brooklyn, `/chapters/${NYC}/join`)).body, true);
  assert.equal((await post(admin, `/chapters/${NYC}/leave`, { profileId: brooklyn.id })).body, true);
  assert.equal(await w.db.prepare('select 1 from chapter_members where chapter_id = ?1 and profile_id = ?2').bind(NYC, brooklyn.id).first(), null);
  assert.equal((await audits('Took a member out of the New York City chapter')).length, 1);
  // The Lounge and the Lab belong to everyone (Code check L2).
  const LOUNGE = crypto.randomUUID();
  await w.db.prepare("insert into spaces (id, slug, name, tagline, visibility, kind) values (?1, 'lounge-x', 'The Lounge', '', 'members', 'lounge')").bind(LOUNGE).run();
  const nyc = (await get(admin, '/chapters/slug/nyc')).body;
  assert.deepEqual(errors(await post(admin, `/chapters/${NYC}/edit`, draftOf(nyc, { spaceId: LOUNGE }))), ['Pick a Space from the list.']);
});
