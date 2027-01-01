// Piece 11 on the data service: media. Each test names the Supabase function, row rule or trigger it checks against
// (20261112101800_media_storage.sql, 20261114183000_r2_media_access.sql, 20261117100000_challenges.sql,
// 20261114160000_staff_edits.sql, 20261112101500_page_admin.sql).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { playerSite } from '../src/modules/media.js';

let w;
let n = 0;
const SPACE = '88888888-8888-4888-8888-000000000001';
const SECRET = '88888888-8888-4888-8888-000000000002';
const EVENT = '88888888-8888-4888-8888-000000000003';
const PROJECT = '88888888-8888-4888-8888-000000000004';
const HERO = '88888888-8888-4888-8888-000000000005';
const RES = '88888888-8888-4888-8888-000000000006';
const CHALLENGE = '88888888-8888-4888-8888-000000000007';
const FILE = 'Abcdefgh1234.webp';

async function person({ name = 'Test Person', handle, role = 'member', extra = {} } = {}) {
  const id = crypto.randomUUID();
  const token = 'tok' + String(++n).padStart(4, '0') + 'm'.repeat(40);
  handle ??= 'md' + n;
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, ?5, ?6)').bind(id, `${handle}@example.test`, name, handle, role, ''),
    w.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  for (const [k, v] of Object.entries(extra)) await w.db.prepare(`update profiles set ${k} = ?2 where id = ?1`).bind(id, v).run();
  return { id, token, handle };
}
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const canUpload = async (who, path, bucket) => (await post(who, '/media/can-upload', { path, ...(bucket ? { bucket } : {}) })).body;
const canRead = async (who, bucket, path) => (await post(who, '/media/can-read', { bucket, path })).body.allowed;
const setModule = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?1, ?2)').bind(id, on ? 1 : 0).run();
const errors = (r) => r.body?.errors;
const audits = async (who) => (await w.db.prepare('select area, summary, detail, target_kind, target_id, before, after from audit_log where actor_id = ?1 order by id').bind(who.id).all()).results;
const pic = (path, extra = {}) => ({ path, focusX: 50, focusY: 40, zoom: 1, ...extra });

let admin; let mod; let ana; let ben; let host; let spaceMod; let gone; let bot;

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  // These tests start from switches with no row (0007_module_rows.sql now seeds them), as the private.*_on rules read it.
  await w.db.prepare("delete from community_modules where id in ('challenges')").run();
  admin = await person({ name: 'Joey Admin', handle: 'joeyadmin', role: 'super_admin' });
  mod = await person({ name: 'Mo Moderator', handle: 'momod', role: 'moderator' });
  ana = await person({ name: 'Ana Reyes', handle: 'anareyes' });
  ben = await person({ name: 'Ben Ode', handle: 'benode' });
  host = await person({ name: 'Hal Host', handle: 'halhost' });
  spaceMod = await person({ name: 'Sam Spacemod', handle: 'samspace' });
  gone = await person({ name: 'Gone Member', handle: 'gonemember' });
  bot = await person({ name: 'Guide Bot', handle: 'guidebot', extra: { is_ai: 1 } });
  const later = new Date(Date.now() + 7 * 86400e3).toISOString();
  const earlier = new Date(Date.now() - 86400e3).toISOString();
  await w.db.batch([
    w.db.prepare("insert into spaces (id, slug, name, visibility, kind, banner_shade) values (?1, 'club', 'Club', 'public', 'group', 35)").bind(SPACE),
    w.db.prepare("insert into spaces (id, slug, name, visibility, kind) values (?1, 'hush', 'Hush', 'private', 'group')").bind(SECRET),
    w.db.prepare('insert into space_moderators (space_id, profile_id) values (?1, ?2)').bind(SPACE, spaceMod.id),
    w.db.prepare("insert into events (id, title, kind, starts_at, location, summary, created_by) values (?1, 'Mixer', 'meetup', ?2, 'Online', 'Hi', ?3)").bind(EVENT, later, host.id),
    w.db.prepare("insert into projects (id, title, kind, stage, summary) values (?1, 'Short', 'project', 'development', 'A short')").bind(PROJECT),
    w.db.prepare('insert into hero_sliders (id, profile_id) values (?1, ?2)').bind(HERO, ana.id),
    w.db.prepare("insert into resource_categories (id, label, sort_order) values ('budgets', 'Budgets', 4)"),
    w.db.prepare("insert into resources (id, title, category_id, current_version, min_tier) values (?1, 'Budget', 'budgets', 1, 'studio')").bind(RES),
    w.db.prepare("insert into resource_versions (resource_id, version, file_path, file_name) values (?1, 1, 'budgets/budget.xlsx', 'Budget.xlsx')").bind(RES),
    w.db.prepare(`insert into challenges (id, slug, title, kind, summary, kickoff_at, production_starts_at, production_ends_at, deadline_at, published)
      values (?1, 'stc', 'Script to Screen', 'script_to_screen', 'Write it', ?2, ?2, ?3, ?3, 1)`).bind(CHALLENGE, earlier, later),
    w.db.prepare('update profiles set deleted_at = ?2 where id = ?1').bind(gone.id, earlier),
  ]);
});
after(() => w?.mf.dispose());

test('uploads: the incoming path rules, and who is asking (public.can_upload_media, private.can_write_picture)', async () => {
  assert.deepEqual(await canUpload(null, `${ana.id}/post/${FILE}`), { allowed: false, user_id: null }, 'visitors never upload');
  assert.deepEqual(await canUpload(ana, `${ana.id}/post/${FILE}`), { allowed: true, user_id: ana.id });
  assert.equal((await canUpload(ana, `${ben.id}/post/${FILE}`)).allowed, false, 'only into their own folder');
  assert.equal((await canUpload(ana, `${ana.id}/post/short.webp`)).allowed, false, 'file names are 8 to 64 safe characters');
  assert.equal((await canUpload(ana, `${ana.id}/post/${FILE.replace('.webp', '.svg')}`)).allowed, false, 'images only');
  assert.equal((await canUpload(ana, `${ana.id}/post/x/${FILE}`)).allowed, false);
  assert.equal((await canUpload(ana, `${ana.id}/portfolio/${FILE}`)).allowed, true);
  assert.equal((await canUpload(ana, `${ana.id}/poster/${FILE}`)).allowed, false, 'video thumbnails are the Super Admin’s');
  assert.equal((await canUpload(admin, `${admin.id}/poster/${FILE}`)).allowed, true);
  assert.equal((await canUpload(ana, `${ana.id}/other/${FILE}`)).allowed, false);
  assert.equal((await canUpload(gone, `${gone.id}/post/${FILE}`)).allowed, false, 'a deleted account uploads nothing');
  assert.deepEqual(await canUpload(ana, ''), { allowed: false, user_id: ana.id });

  const picture = (who, kind, owner, slot = 'banner') => canUpload(who, `${who.id}/picture/${kind}/${owner}/${slot}/${FILE}`).then((r) => r.allowed);
  assert.equal(await picture(ana, 'profile', ana.id), true, 'their own banner');
  assert.equal(await picture(ana, 'profile', ana.id, 'cover'), false, 'only banner and avatar slots');
  assert.equal(await picture(ana, 'profile', ben.id), false);
  assert.equal(await picture(mod, 'profile', ben.id, 'avatar'), true, 'moderators change members’ pictures');
  assert.equal(await picture(mod, 'profile', gone.id), false, 'not a deleted member’s');
  assert.equal(await picture(mod, 'profile', spaceMod.id), false, 'never a Room moderator’s (Joey, Nov 27)');
  assert.equal(await picture(mod, 'profile', admin.id), false, 'nor the Super Admin’s, for a Moderator');
  assert.equal(await picture(admin, 'profile', mod.id), true, 'the Super Admin changes a Moderator’s (SA-001)');
  assert.equal(await picture(admin, 'profile', spaceMod.id), true, 'and a Room moderator’s (SA-001)');
  assert.equal(await picture(admin, 'profile', ben.id), true, 'the Super Admin changes a member’s');
  assert.equal(await picture(ana, 'profile', ana.id.toUpperCase()), false, 'owners are lower-case ids');
  assert.equal(await picture(spaceMod, 'space', SPACE), true, 'a Space’s own moderator');
  assert.equal(await picture(ana, 'space', SPACE), false);
  assert.equal(await picture(mod, 'space', SPACE), true);
  assert.equal(await picture(host, 'event', EVENT), true, 'the event’s host');
  assert.equal(await picture(ana, 'event', EVENT), false);
  assert.equal(await picture(ana, 'project', PROJECT), false);
  assert.equal(await picture(mod, 'project', PROJECT), true);
  assert.equal(await picture(ana, 'hero', HERO), true, 'a profile banner slider is its member’s');
  assert.equal(await picture(ben, 'hero', HERO), false);
  assert.equal(await picture(mod, 'site', 'front_banner'), false, 'site banners are the Super Admin’s');
  assert.equal(await picture(admin, 'site', 'front_banner'), true);
  assert.equal(await picture(admin, 'site', 'elsewhere'), false);
  assert.equal(await picture(mod, 'resource', RES), true);
  assert.equal(await picture(ana, 'resource', RES), false);
  assert.equal(await picture(admin, 'space', crypto.randomUUID()), false, 'the owner has to exist');
});

/** The site photos "Change photo" can name: the keys of STUDIO_PHOTOS in the app. */
const SITE_PHOTOS = [...readFileSync(new URL('../../../src/features/studio/photos.ts', import.meta.url), 'utf8').matchAll(/^ {2}'([a-z0-9-]+)': \{ src/gm)].map((m) => m[1]);

test('Change photo: each site photo’s place takes the Super Admin’s upload and nobody else’s', async () => {
  for (const id of ['home-hero', 'lab-card', 'lab-card-wide', 'lounge-header', 'discover-header', 'events-header-v2', 'profile-cover']) assert.ok(SITE_PHOTOS.includes(id), id);
  const may = (who, owner, slot = 'banner') => canUpload(who, `${who.id}/picture/site/${owner}/${slot}/${FILE}`).then((r) => r.allowed);
  for (const id of SITE_PHOTOS) {
    assert.equal(await may(admin, `studio_${id}`), true, id);
    assert.equal(await may(mod, `studio_${id}`), false, `${id}, a Moderator`);
    assert.equal(await may(ana, `studio_${id}`), false, `${id}, a member`);
  }
  assert.equal(await may(admin, 'studio_home-hero', 'avatar'), false, 'only as a banner');
  for (const odd of ['studio_', 'studio_Home', 'studio_a.b', 'studio_a b', 'xstudio_a', `studio_${'a'.repeat(41)}`]) assert.equal(await may(admin, odd), false, odd);
});

test('Change photo: what the Super Admin saves is what everyone gets, and can be put back', async () => {
  const at = (id, file = FILE) => pic(`site/studio_${id}/banner/2400/${file}`);
  const save = (who, id, picture) => post(who, `/site/photos/${id}`, { picture });
  const seen = async (who) => (await w.call('/site/photos', { token: who?.token })).body.photos;
  await w.db.prepare("insert into site_images (slot, picture) values ('home_banner', ?1) on conflict (slot) do update set picture = excluded.picture").bind(JSON.stringify(pic('site/home_banner/banner/2400/Abcdefgh1234.webp'))).run();
  const kept = (await w.db.prepare('select slot, picture, shade from site_images order by slot').all()).results;
  assert.deepEqual(await seen(null), {}, 'nothing replaced yet');

  for (const who of [null, ana, mod, spaceMod]) assert.ok([401, 403].includes((await save(who, 'home-hero', at('home-hero'))).status), 'only the Super Admin');
  await setModule('view_as', true);
  const asMember = await w.call('/site/photos/home-hero', { method: 'POST', token: admin.token, body: { picture: at('home-hero') }, headers: { 'X-View-As': 'community' } });
  assert.equal(asMember.status, 403, 'not while viewing the site as a member');
  await setModule('view_as', false);
  assert.deepEqual(await seen(null), {});

  const first = await save(admin, 'home-hero', at('home-hero'));
  assert.deepEqual([first.status, first.body], [200, { id: 'home-hero', picture: at('home-hero') }]);
  for (const who of [null, ana, admin]) assert.deepEqual(await seen(who), { 'home-hero': at('home-hero') }, 'visitors and members too');
  const row = await w.db.prepare("select * from site_images where slot = 'studio:home-hero'").first();
  assert.equal(row.updated_by, admin.id);

  const lines = async () => (await audits(admin)).filter((l) => l.target_kind === 'site_photo');
  assert.equal((await save(admin, 'home-hero', at('home-hero'))).status, 200);
  assert.equal((await lines()).length, 1, 'the same picture again writes nothing');
  await save(admin, 'home-hero', { ...at('home-hero', 'Second123456.webp'), zoom: 1.5 });
  await save(admin, 'lounge-header', at('lounge-header'));
  assert.deepEqual(Object.keys(await seen(ana)), ['home-hero', 'lounge-header']);
  assert.equal((await seen(ana))['home-hero'].zoom, 1.5);

  assert.deepEqual((await save(admin, 'home-hero', null)).body, { id: 'home-hero', picture: null });
  assert.deepEqual(Object.keys(await seen(ana)), ['lounge-header'], 'the built-in photo again');
  const log = await lines();
  assert.deepEqual(log.map((l) => [l.area, l.summary, l.target_id]), [
    ['site', 'Changed the site photo "home-hero"', 'home-hero'], ['site', 'Changed the site photo "home-hero"', 'home-hero'],
    ['site', 'Changed the site photo "lounge-header"', 'lounge-header'], ['site', 'Reset the site photo "home-hero"', 'home-hero']]);
  assert.equal(JSON.parse(log[3].before).path, 'site/studio_home-hero/banner/2400/Second123456.webp');

  const bad = [at('lounge-header'), pic(`profile/${ana.id}/banner/2400/${FILE}`), { url: 'https://elsewhere.test/a.webp', focusX: 50, focusY: 50, zoom: 1 },
    { ...at('home-hero'), focusX: 101 }, { ...at('home-hero'), zoom: 4 }, { ...at('home-hero'), extra: 1 }, at('home-hero', '../x.webp'), 'x', []];
  for (const picture of bad) assert.equal((await save(admin, 'home-hero', picture)).status, 400, JSON.stringify(picture));
  for (const id of ['Home', 'a_b', 'a'.repeat(41)]) assert.equal((await save(admin, id, at(id))).status, 400, id);
  await save(admin, 'lounge-header', null);
  assert.deepEqual((await w.db.prepare('select slot, picture, shade from site_images order by slot').all()).results, kept, 'the site’s other banners are untouched');
});

test('challenge scripts: their own, while the challenge takes entries (private.can_upload_challenge_script)', async () => {
  const path = (who, c = CHALLENGE) => `${c}/${who.id}/Abcdefgh1234.pdf`;
  assert.equal((await canUpload(ana, path(ana), 'challenge-scripts')).allowed, false, 'challenges are off unless switched on');
  await setModule('challenges', true);
  assert.deepEqual(await canUpload(ana, path(ana), 'challenge-scripts'), { allowed: true, user_id: ana.id });
  assert.equal((await canUpload(ana, path(ben), 'challenge-scripts')).allowed, false, 'only into their own folder');
  assert.equal((await canUpload(bot, path(bot), 'challenge-scripts')).allowed, false, 'AI accounts don’t enter');
  assert.equal((await canUpload(gone, path(gone), 'challenge-scripts')).allowed, false);
  assert.equal((await canUpload(ana, path(ana, crypto.randomUUID()), 'challenge-scripts')).allowed, false);
  await w.db.prepare('update challenges set deadline_at = ?2 where id = ?1').bind(CHALLENGE, new Date(Date.now() - 1000).toISOString()).run();
  assert.equal((await canUpload(ana, path(ana), 'challenge-scripts')).allowed, false, 'not after the deadline');
  await w.db.prepare('update challenges set deadline_at = ?2 where id = ?1').bind(CHALLENGE, new Date(Date.now() + 86400e3).toISOString()).run();

  assert.equal(await canRead(ana, 'challenge-scripts', path(ana)), true, 'the writer reads their script (private.can_read_challenge_script)');
  assert.equal(await canRead(ben, 'challenge-scripts', path(ana)), false);
  assert.equal(await canRead(null, 'challenge-scripts', path(ana)), false);
  assert.equal(await canRead(mod, 'challenge-scripts', path(ana)), true, 'the challenge team');
  await setModule('challenges', false);
  assert.equal(await canRead(mod, 'challenge-scripts', path(ana)), false, 'moderators only while challenges are on');
  assert.equal(await canRead(admin, 'challenge-scripts', path(ana)), true);
});

test('reading private files (public.can_read_media)', async () => {
  assert.equal(await canRead(null, 'pictures', 'anything'), true);
  assert.equal(await canRead(null, 'unknown', 'x'), false);
  // post-images: their own uploads, or files of a post the asker may see.
  const pub = crypto.randomUUID(); const club = crypto.randomUUID();
  await w.db.batch([
    w.db.prepare("insert into posts (id, author_id, visibility) values (?1, ?2, 'public')").bind(pub, ben.id),
    w.db.prepare("insert into posts (id, author_id, visibility, space_id) values (?1, ?2, 'space', ?3)").bind(club, ben.id, SECRET),
    w.db.prepare('insert into post_files (post_id, path) values (?1, ?2), (?3, ?4)').bind(pub, `${ben.id}/a.webp`, club, `${ben.id}/b.webp`),
  ]);
  assert.equal(await canRead(null, 'post-images', `${ben.id}/a.webp`), true, 'a public post’s picture');
  assert.equal(await canRead(ana, 'post-images', `${ben.id}/b.webp`), false, 'a private Space’s post');
  assert.equal(await canRead(ben, 'post-images', `${ben.id}/b.webp`), true, 'their own upload');
  assert.equal(await canRead(ana, 'post-images', `${ben.id}/unattached.webp`), false);
  await w.db.prepare('insert into space_members (space_id, profile_id) values (?1, ?2)').bind(SECRET, ana.id).run();
  assert.equal(await canRead(ana, 'post-images', `${ben.id}/b.webp`), true, 'once in the Space');
  // portfolio: anyone signed in, visitors only for public profiles.
  assert.equal(await canRead(ana, 'portfolio', `${ben.id}/p.webp`), true);
  assert.equal(await canRead(null, 'portfolio', `${ben.id}/p.webp`), false, 'profiles are members-only by default');
  await w.db.prepare("update account_settings set profile_visible_to = 'everyone' where profile_id = ?1").bind(ben.id).run();
  assert.equal(await canRead(null, 'portfolio', `${ben.id}/p.webp`), true);
  assert.equal(await canRead(ana, 'portfolio', 'not-a-member/p.webp'), false);
  // originals: the Super Admin only.
  assert.equal(await canRead(mod, 'originals', 'post-images/x.jpg'), false);
  assert.equal(await canRead(admin, 'originals', 'post-images/x.jpg'), true);
  // resources: a version's file, for those who may open the resource (tier, library access, the team).
  assert.equal(await canRead(null, 'resources', 'budgets/budget.xlsx'), false);
  assert.equal(await canRead(ana, 'resources', 'budgets/budget.xlsx'), false, 'below the resource’s tier');
  assert.equal(await canRead(mod, 'resources', 'budgets/budget.xlsx'), true);
  await w.db.prepare("update profiles set tier = 'studio' where id = ?1").bind(ana.id).run();
  assert.equal(await canRead(ana, 'resources', 'budgets/budget.xlsx'), true);
  assert.equal(await canRead(ana, 'resources', 'budgets/other.xlsx'), false, 'only files that belong to a resource');
  await w.db.prepare('update resources set trashed_at = ?2 where id = ?1').bind(RES, new Date().toISOString()).run();
  assert.equal(await canRead(ana, 'resources', 'budgets/budget.xlsx'), false, 'not once the resource is in the trash');
  assert.equal(await canRead(mod, 'resources', 'budgets/budget.xlsx'), false);
  await w.db.prepare('update resources set trashed_at = null where id = ?1').bind(RES).run();
});

test('video links: the database’s own check (public.video_link_site, private.player_site)', async () => {
  const site = async (url) => (await post(null, '/media/video-link', { url })).body.site;
  assert.equal(await site(' https://youtu.be/dQw4w9WgXcQ '), 'YouTube');
  assert.equal(await site('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3'), 'YouTube');
  assert.equal(await site('http://vimeo.com/123456789'), 'Vimeo', 'http works for the reel sites');
  assert.equal(await site('https://soundcloud.com/artist/track'), 'SoundCloud');
  assert.equal(await site('https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC'), 'Spotify');
  assert.equal(await site('https://band.bandcamp.com/album/one'), 'Bandcamp');
  assert.equal(await site('https://cdn.test/film.MP4'), 'Media file');
  assert.equal(await site('http://cdn.test/film.mp4'), null, 'media files over https only');
  assert.equal(await site('https://user@youtu.be/dQw4w9WgXcQ'), null, 'no sign-in parts in the address');
  assert.equal(await site('https://youtu.be/dQw4w9 WgXcQ'), null);
  assert.equal(await site('https://example.com/watch'), null);
  assert.equal(await site(42), null);
  assert.equal(playerSite('https://m.youtube.com/shorts/dQw4w9WgXcQ'), 'YouTube');
  assert.equal(playerSite('https://music.youtube.com/watch?v=dQw4w9WgXcQ'), 'YouTube');
});

test('member pictures: own, or as a moderator, with guard_profile and audit_profile', async () => {
  const set = (who, id, slot, picture) => post(who, `/profiles/${id}/picture`, { slot, picture });
  assert.deepEqual(errors(await set(null, ana.id, 'avatar', pic('profile/a/avatar/800/x.webp'))), ['You can only change your own pictures.']);
  assert.deepEqual(errors(await set(ben, ana.id, 'avatar', pic('profile/a/avatar/800/x.webp'))), ['You can only change your own pictures.']);
  assert.deepEqual(errors(await set(ana, ana.id, 'avatar', { path: 'x', focusX: 50, focusY: 50, zoom: 9 })), ['That position can’t be used.']);
  assert.deepEqual(errors(await set(ana, ana.id, 'avatar', { path: '../x', focusX: 50, focusY: 50, zoom: 1 })), ['That picture can’t be used.']);
  assert.deepEqual(errors(await set(ana, ana.id, 'cover', pic('x'))), ['That picture can’t be used.']);

  const mine = await set(ana, ana.id, 'avatar', pic('profile/a/avatar/800/x.webp'));
  assert.equal(mine.status, 200);
  assert.equal(mine.body.id, ana.id);
  assert.deepEqual(mine.body.avatar, pic('profile/a/avatar/800/x.webp'), 'the profile row as GET /profiles/:id gives it');
  assert.ok(Array.isArray(mine.body.profile_roles));
  assert.deepEqual(await audits(ana), [], 'no audit line for their own picture');

  const byMod = await set(mod, ana.id, 'banner', pic('profile/a/banner/2400/y.webp'));
  assert.deepEqual(byMod.body.banner, pic('profile/a/banner/2400/y.webp'));
  await set(mod, ana.id, 'avatar', null);
  await set(mod, ana.id, 'avatar', null);
  const lines = await audits(mod);
  assert.deepEqual(lines.map((l) => [l.area, l.summary, l.target_kind, l.target_id]), [
    ['member', 'Changed Ana Reyes\'s banner', 'member', ana.id],
    ['member', 'Removed Ana Reyes\'s profile picture', 'member', ana.id],
  ], 'one line per change; an unchanged picture writes nothing');
  assert.deepEqual(JSON.parse(lines[1].before), { avatar: pic('profile/a/avatar/800/x.webp') });
  assert.deepEqual(JSON.parse(lines[1].after), { avatar: null });

  assert.deepEqual(errors(await set(mod, admin.id, 'avatar', pic('x'))), ['You can only change your own pictures.'], 'Moderators never change other staff’s pictures (Joey, Nov 27)');
  assert.equal((await set(admin, mod.id, 'avatar', pic('profile/m/avatar/800/z.webp'))).status, 200, 'the Super Admin changes anyone’s (SA-001)');
  assert.deepEqual(errors(await set(mod, spaceMod.id, 'banner', pic('x'))), ['You can only change your own pictures.'], 'Room moderators are protected too');
  assert.deepEqual(errors(await set(admin, gone.id, 'avatar', pic('x'))), ['This account was deleted.']);
  await w.db.prepare('update profiles set trashed_at = ?2 where id = ?1').bind(ben.id, new Date().toISOString()).run();
  assert.deepEqual(errors(await set(mod, ben.id, 'avatar', pic('x'))), ['You can only change your own pictures.'], 'trashed members are hidden from others');
  assert.equal((await set(ben, ben.id, 'avatar', pic('x'))).status, 200, 'but not from themselves');
  await w.db.prepare('update profiles set trashed_at = null where id = ?1').bind(ben.id).run();
});

test('Space pictures: its moderators and the team, with the gradient and audit_space', async () => {
  const set = (who, id, body) => post(who, `/spaces/${id}/picture`, body);
  const denied = ['Only moderators and the super-admin can change this Space’s pictures.'];
  assert.deepEqual(errors(await set(null, SPACE, { slot: 'banner', picture: pic('space/s/banner/2400/x.webp') })), denied);
  assert.deepEqual(errors(await set(ana, SPACE, { slot: 'banner', picture: pic('space/s/banner/2400/x.webp') })), denied);
  assert.deepEqual(errors(await set(mod, SECRET, { slot: 'banner', picture: pic('x') })), denied, 'a private Space the moderator isn’t in');
  assert.deepEqual(errors(await set(spaceMod, SPACE, { slot: 'banner', picture: pic('x'), shade: 90 })), ['The gradient goes from 0 to 80%.']);
  assert.deepEqual(errors(await set(spaceMod, SPACE, { slot: 'banner', picture: { url: 'http://x.test/a.jpg', focusX: 1, focusY: 1, zoom: 1 } })), ['That picture can’t be used.']);

  const r = await set(spaceMod, SPACE, { slot: 'banner', picture: pic('space/s/banner/2400/x.webp'), shade: 50.4 });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.cover, pic('space/s/banner/2400/x.webp'));
  assert.equal(r.body.banner_shade, 50);
  assert.deepEqual(r.body.space_moderators, [{ profile_id: spaceMod.id }], 'the Space as SPACE_SELECT gave it');
  assert.equal(r.body.show_avatar, true);
  const lines = await audits(spaceMod);
  assert.deepEqual(lines.map((l) => [l.summary, l.detail, l.target_kind]), [
    ['Changed the banner of Club', '{}', 'space'],
    ['Changed the banner gradient of Club', '"35% → 50%"', null],
  ], 'only the first line carries the change');
  assert.deepEqual(JSON.parse(lines[0].before), { cover: null, banner_shade: 35 });
  assert.deepEqual(JSON.parse(lines[0].after), { cover: pic('space/s/banner/2400/x.webp'), banner_shade: 50 });

  const icon = await set(mod, SPACE, { slot: 'avatar', picture: pic('space/s/avatar/800/y.webp') });
  assert.deepEqual(icon.body.icon, pic('space/s/avatar/800/y.webp'));
  assert.equal(icon.body.banner_shade, 50, 'the gradient stays');
  assert.deepEqual((await audits(mod)).map((l) => l.summary).slice(-1), ['Changed the picture of Club']);
  const removed = await set(admin, SPACE, { slot: 'banner', picture: null, shade: 10 });
  assert.equal(removed.body.cover, null);
  assert.equal(removed.body.banner_shade, 50, 'no gradient without a banner (as the app sends it)');
  await w.db.prepare('update spaces set trashed_at = ?2 where id = ?1').bind(SPACE, new Date().toISOString()).run();
  assert.deepEqual(errors(await set(spaceMod, SPACE, { slot: 'avatar', picture: null })), denied, 'trashed Spaces are hidden');
});
