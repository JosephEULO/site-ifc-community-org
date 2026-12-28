// Chapter sites (owner, Dec 13: "Chapter subdomains should be on and working"). A live chapter's own site,
// https://<slug>.<base>, is one of the app's sites: CORS, sign-in hand-offs, the "I'm human" check's host name, presence
// and the media Worker accept it without being listed in ALLOWED_ORIGINS. Archived and unknown chapters, other labels
// and lookalikes stay refused. And editing a chapter's description, cover and picture: the Super Admin always (member or
// not), its coordinators while chapters is on, nobody else. Made-up chapters only (Testlandia…), never NYC.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { allowedRedirectFor } from '../src/auth/accounts.js';
import { chapterBase, forgetChapterOrigins, isAllowedOrigin, isChapterHost } from '../src/origins.js';

const COMMUNITY = 'https://community.theindiefilmcollective.org';
const site = (slug) => `https://${slug}.theindiefilmcollective.org`;
let w, admin, coordinator, member;
let n = 0;
async function person(role = 'member') {
  const id = crypto.randomUUID();
  const token = 'cs' + String(++n).padStart(4, '0') + 'q'.repeat(40);
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, tier, location) values (?1, ?2, ?3, ?4, ?5, ?6, ?7)')
      .bind(id, `cs${n}@example.test`, `Site Person ${n}`, `csp${n}`, role, 'community', ''),
    w.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)')
      .bind(await sha256Hex(token), id, new Date(Date.now() + 20 * 86400e3).toISOString()),
  ]);
  return { id, token };
}
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const setModule = (id, on) => w.db.prepare('insert into community_modules (id, enabled) values (?1, ?2) on conflict (id) do update set enabled = excluded.enabled').bind(id, on ? 1 : 0).run();
const env = () => ({ DB: w.db, APP_ORIGIN: COMMUNITY, ALLOWED_ORIGINS: COMMUNITY });
async function chapter(slug) {
  const r = await post(admin, '/chapters', { slug, name: slug[0].toUpperCase() + slug.slice(1), area: 'Testland', description: '', spaceId: null, timeZone: 'America/New_York', language: 'en', isOpen: true, guestPreview: false });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
}
const draft = (description) => ({ slug: 'testlandia', name: 'Testlandia', area: 'Testland', description, spaceId: null, timeZone: 'America/New_York', language: 'en', isOpen: true, guestPreview: false });

let live, archived;
before(async () => {
  w = await startWorker({ bindings: {
    AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789', APP_ORIGIN: COMMUNITY, ALLOWED_ORIGINS: COMMUNITY,
    GOOGLE_CLIENT_ID: 'test-client', GOOGLE_CLIENT_SECRET: 'test-secret', AUTH_CALLBACK_URL: 'https://data.local/auth/google/callback',
  } });
  admin = await person('super_admin');
  coordinator = await person();
  member = await person();
  await setModule('chapters', true);
  live = await chapter('testlandia');
  archived = await chapter('testarchive');
  assert.equal((await post(admin, `/chapters/${archived}/archive`)).body, true);
  assert.equal((await post(admin, `/chapters/${live}/coordinators`, { profileId: coordinator.id })).body, true);
  forgetChapterOrigins();
});
after(() => w?.mf.dispose());

test('the chapter domain is the community site’s domain, or CHAPTER_SITE_DOMAIN; none in dev or rehearsal', () => {
  assert.equal(chapterBase({ APP_ORIGIN: COMMUNITY }), 'theindiefilmcollective.org');
  assert.equal(chapterBase({ APP_ORIGIN: 'https://ifc-web-rehearsal.example.workers.dev' }), null);
  assert.equal(chapterBase({ APP_ORIGIN: 'http://localhost:5173' }), null);
  assert.equal(chapterBase({ CHAPTER_SITE_DOMAIN: 'Example.Test', APP_ORIGIN: COMMUNITY }), 'example.test');
});

test('origins: a live chapter’s site is allowed; archived, unknown, lookalikes and odd forms are refused', async () => {
  assert.equal(await isAllowedOrigin(env(), site('testlandia')), true);
  assert.equal(await isAllowedOrigin(env(), COMMUNITY), true, 'the listed sites as before');
  for (const bad of [
    site('testarchive'), site('nosuchchapter'),
    'https://testlandia.theindiefilmcollective.org.evil.com', 'https://evil.testlandia.theindiefilmcollective.org',
    'https://testlandiatheindiefilmcollective.org', 'http://testlandia.theindiefilmcollective.org',
    'https://testlandia.theindiefilmcollective.org:8443', 'https://testlandia.theindiefilmcollective.org/', 'https://user@testlandia.theindiefilmcollective.org',
    'https://TESTLANDIA.theindiefilmcollective.org.', '', 'null',
  ]) assert.equal(await isAllowedOrigin(env(), bad), false, bad);
  // Where there are no chapter sites (no community.<base>), nothing beyond the list.
  assert.equal(await isAllowedOrigin({ DB: w.db, ALLOWED_ORIGINS: 'https://ifc-staging.pages.dev' }, site('testlandia')), false);
});

test('the "I’m human" check’s host name: a live chapter’s host only', async () => {
  assert.equal(await isChapterHost(env(), 'testlandia.theindiefilmcollective.org'), true);
  assert.equal(await isChapterHost(env(), 'testarchive.theindiefilmcollective.org'), false);
  assert.equal(await isChapterHost(env(), 'testlandia.theindiefilmcollective.org.evil.com'), false);
});

test('sign-in hand-offs come back to a live chapter’s site, never an archived one or a lookalike', async () => {
  assert.equal(await allowedRedirectFor(env(), `${site('testlandia')}/auth/callback?x=1#frag`), `${site('testlandia')}/auth/callback?x=1`);
  assert.equal(await allowedRedirectFor(env(), `${COMMUNITY}/auth/callback`), `${COMMUNITY}/auth/callback`);
  for (const bad of [`${site('testarchive')}/auth/callback`, 'https://testlandia.theindiefilmcollective.org.evil.com/auth/callback',
    'https://u:p@testlandia.theindiefilmcollective.org/auth/callback', 'not a url']) assert.equal(await allowedRedirectFor(env(), bad), null, bad);
  // And through the Worker: Google's start sends a chapter's site on to Google, and refuses an archived one.
  const ok = await w.call(`/auth/google/start?redirect_to=${encodeURIComponent(`${site('testlandia')}/auth/callback`)}`);
  assert.equal(ok.status, 302);
  assert.match(ok.headers.get('Location'), /^https:\/\/accounts\.google\.com\//);
  const no = await w.call(`/auth/google/start?redirect_to=${encodeURIComponent(`${site('testarchive')}/auth/callback`)}`);
  assert.deepEqual([no.status, no.body.error], [400, 'bad_redirect']);
});

test('CORS: a live chapter’s site gets credentialed CORS (email sign-in, then a session there); others get none', async () => {
  const pre = await w.call('/auth/email/start', { method: 'OPTIONS', headers: { Origin: site('testlandia') } });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('Access-Control-Allow-Origin'), site('testlandia'));
  assert.match(pre.headers.get('Access-Control-Allow-Headers'), /Authorization/);
  // A session (a bearer token, kept in that site's own storage) works from the chapter's site.
  const me = await w.call('/me', { token: member.token, headers: { Origin: site('testlandia') } });
  assert.equal(me.status, 200);
  assert.equal(me.body.me.id, member.id);
  assert.equal(me.headers.get('Access-Control-Allow-Origin'), site('testlandia'));
  for (const bad of [site('testarchive'), 'https://testlandia.theindiefilmcollective.org.evil.com']) {
    assert.equal((await w.call('/health', { headers: { Origin: bad } })).headers.get('Access-Control-Allow-Origin'), null, bad);
  }
});

test('the media Worker’s question: GET /origins/allowed', async () => {
  const ask = async (o) => (await w.call(`/origins/allowed?origin=${encodeURIComponent(o)}`)).body.allowed;
  assert.equal(await ask(site('testlandia')), true);
  assert.equal(await ask(site('testarchive')), false);
  assert.equal(await ask('https://testlandia.theindiefilmcollective.org.evil.com'), false);
});

test('archiving or renaming a chapter takes its address away at once (on the Worker that made the change)', async () => {
  // Asked through the Worker: its remembered answers are cleared by the edit itself.
  const allowed = async (o) => (await w.call(`/origins/allowed?origin=${encodeURIComponent(o)}`)).body.allowed;
  const c = await chapter('testmoving');
  assert.equal(await allowed(site('testmoving')), true);
  assert.equal((await post(admin, `/chapters/${c}/edit`, { slug: 'testmoved', name: 'Testmoving', area: 'Testland', description: '', spaceId: null, timeZone: 'America/New_York', language: 'en', isOpen: true, guestPreview: false })).body, true);
  assert.equal(await allowed(site('testmoving')), false);
  assert.equal(await allowed(site('testmoved')), true);
  assert.equal((await post(admin, `/chapters/${c}/archive`)).body, true);
  assert.equal(await allowed(site('testmoved')), false);
});

test('editing: the Super Admin (not a member), and the coordinator while chapters is on; a plain member gets 403', async () => {
  const pic = (slot) => ({ path: `chapter/${live}/${slot}/2400/abcdefgh12.webp`, focusX: 40, focusY: 60, zoom: 1.2 });
  assert.equal(Boolean(await w.db.prepare('select 1 from chapter_members where chapter_id = ?1 and profile_id = ?2').bind(live, admin.id).first()), false, 'not a member');
  assert.equal((await post(admin, `/chapters/${live}/edit`, draft('Made by the Super Admin.'))).body, true);
  assert.equal((await post(admin, `/chapters/${live}/cover`, { cover: pic('banner') })).body, true);
  assert.equal((await post(admin, `/chapters/${live}/picture`, { picture: pic('avatar') })).body, true);
  const row = await w.db.prepare('select description, cover, picture from chapters where id = ?1').bind(live).first();
  assert.equal(row.description, 'Made by the Super Admin.');
  assert.deepEqual(JSON.parse(row.picture), { path: `chapter/${live}/avatar/2400/abcdefgh12.webp`, focusX: 40, focusY: 60, zoom: 1.2 });
  const one = (await w.call('/chapters/slug/testlandia', { token: member.token })).body;
  assert.equal(one.picture.path, `chapter/${live}/avatar/2400/abcdefgh12.webp`);

  assert.equal((await post(coordinator, `/chapters/${live}/edit`, draft('Made by the coordinator.'))).body, true);
  assert.equal((await post(coordinator, `/chapters/${live}/picture`, { picture: null })).body, true);
  assert.equal((await post(coordinator, `/chapters/${live}/cover`, { cover: pic('banner') })).body, true);

  for (const [path, body] of [['edit', draft('Not mine.')], ['cover', { cover: null }], ['picture', { picture: null }]]) {
    const r = await post(member, `/chapters/${live}/${path}`, body);
    assert.equal(r.status, 403, `${path}: ${JSON.stringify(r.body)}`);
  }
  // The coordinator only while chapters is on; the Super Admin always.
  await setModule('chapters', false);
  assert.equal((await post(coordinator, `/chapters/${live}/picture`, { picture: null })).status, 403);
  assert.equal((await post(admin, `/chapters/${live}/picture`, { picture: null })).body, true);
  await setModule('chapters', true);
  // A picture from another chapter's folder isn't this chapter's.
  assert.equal((await post(admin, `/chapters/${live}/picture`, { picture: { path: `chapter/${archived}/avatar/1/x.webp` } })).status, 400);
});

test('uploads: the chapter’s picture (avatar) and cover (banner) for its editors only', async () => {
  const can = async (who, slot) => (await post(who, '/media/can-upload', { path: `${who.id}/picture/chapter/${live}/${slot}/abcdefgh12.png` })).body.allowed;
  assert.deepEqual([await can(admin, 'avatar'), await can(admin, 'banner')], [true, true]);
  assert.deepEqual([await can(coordinator, 'avatar'), await can(coordinator, 'banner')], [true, true]);
  assert.deepEqual([await can(member, 'avatar'), await can(member, 'banner')], [false, false]);
});
