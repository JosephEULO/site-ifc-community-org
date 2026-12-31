// profile_photos' data-service routes, in the real Worker (Miniflare) with every migration applied. The rules that matter
// most: a photo and its file reach only the people the member (and a moderator) lets see it, and removing one removes the
// files too. Made-up members and made-up bytes in a local storage; nothing is uploaded anywhere.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';

let w; let media; let n = 0;
const session = async (name, more = {}) => {
  const id = crypto.randomUUID();
  await w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, tier) values (?1, ?2, ?3, ?4, ?5, ?6)')
    .bind(id, `${name}.${id.slice(0, 6)}@example.test`, name, 'h' + id.slice(0, 8), more.role ?? 'member', 'community').run();
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();
  return { id, token };
};
const block = (a, b) => w.db.prepare('insert into member_blocks (blocker_id, blocked_id) values (?1, ?2)').bind(a.id, b.id).run();
const turn = (id, on) => w.db.prepare('insert into community_modules (id, enabled) values (?1, ?2) on conflict (id) do update set enabled = excluded.enabled').bind(id, on ? 1 : 0).run();
const openProfile = (who) => w.db.prepare("insert into account_settings (profile_id, profile_visible_to) values (?1, 'everyone') on conflict (profile_id) do update set profile_visible_to = 'everyone'").bind(who.id).run();
const P = '/m/profile-photos';
const go = (who, path, method, body) => w.call(P + path, { method: method ?? 'GET', ...(who ? { token: who.token } : {}), ...(body ? { body } : {}) });
/** The two files a real upload leaves: the WebP that is shown, and the copy as it was uploaded. */
const uploaded = async (who) => {
  const file = `photo${String(++n).padStart(8, '0')}`;
  await media.put(`portfolio/${who.id}/${file}.webp`, 'webp', { httpMetadata: { contentType: 'image/webp' } });
  await media.put(`originals/portfolio/${who.id}/${file}.jpg`, 'jpg', { httpMetadata: { contentType: 'image/jpeg' } });
  return `${who.id}/${file}.webp`;
};
const add = async (who, more = {}) => {
  const r = await go(who, '/photos', 'POST', { path: await uploaded(who), collection: 'stills', description: '', visibleTo: 'members', ...more });
  assert.equal(r.status, 201, r.text);
  return r.body;
};
const list = (who, of) => go(who, `/members/${of.id}`);
const ids = async (who, of) => (await list(who, of)).body.photos.map((p) => p.id);
/** What the media service asks before it hands out a link. */
const mayRead = async (who, path) => (await w.call('/media/can-read', { method: 'POST', ...(who ? { token: who.token } : {}), body: { bucket: 'portfolio', path } })).body.allowed;

let maya; let theo; let mod; let boss;
before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' }, r2: ['MEDIA'] });
  media = await w.mf.getR2Bucket('MEDIA');
  [maya, theo] = [await session('Maya'), await session('Theo')];
  mod = await session('Mod', { role: 'moderator' });
  boss = await session('Boss', { role: 'super_admin' });
});
after(() => w?.mf.dispose());

test('closed for everyone until its switch has been turned on, and off again for members', async () => {
  for (const who of [null, maya, mod, boss]) assert.equal((await list(who, maya)).status, 404);
  await turn('profile_photos', false);
  assert.equal((await list(maya, maya)).status, 404);
  assert.equal((await go(maya, '/photos', 'POST', { path: await uploaded(maya), collection: 'stills', visibleTo: 'members' })).status, 404);
  await turn('profile_photos', true);
  assert.deepEqual((await list(maya, maya)).body, { mine: true, limit: 40, photos: [] });
});

test('a member adds a photo; others get the picture and its words, and only the member sees who it is for', async () => {
  const p = await add(maya, { collection: 'on_set', description: '  Night shoot,\n  Newark ' });
  assert.equal(p.description, 'Night shoot, Newark');
  assert.deepEqual([p.collection, p.visibleTo, p.hidden], ['on_set', 'members', false]);
  const seen = (await list(theo, maya)).body;
  assert.equal(seen.mine, false);
  assert.deepEqual(Object.keys(seen.photos[0]).sort(), ['collection', 'createdAt', 'description', 'id', 'path']);
});

test('only a finished upload of your own, once, as a JPG, PNG or WebP', async () => {
  const good = { collection: 'stills', description: '', visibleTo: 'members' };
  const mine = await uploaded(maya);
  const tryAdd = async (body) => (await go(maya, '/photos', 'POST', { ...good, path: mine, ...body })).status;
  assert.equal(await tryAdd({ path: await uploaded(theo) }), 400, 'someone else\'s file');
  assert.equal(await tryAdd({ path: `${maya.id}/neverarrived1.webp` }), 400, 'no such file');
  assert.equal(await tryAdd({ path: mine.replace('.webp', '.gif') }), 400, 'a GIF');
  assert.equal(await tryAdd({ path: `${maya.id}/../${theo.id}/x.webp` }), 400);
  await media.put(`portfolio/${maya.id}/notapicture1.webp`, 'x', { httpMetadata: { contentType: 'text/html' } });
  assert.equal(await tryAdd({ path: `${maya.id}/notapicture1.webp` }), 400, 'not a picture');
  for (const bad of [{ collection: 'holiday' }, { collection: undefined }, { visibleTo: 'friends' }, { visibleTo: undefined }, { description: 5 }, { description: 'x'.repeat(301) }]) {
    assert.equal(await tryAdd(bad), 400, JSON.stringify(bad));
  }
  assert.equal(await tryAdd({}), 201);
  assert.equal(await tryAdd({}), 400, 'the same file twice');
  assert.ok((await go(null, '/photos', 'POST', { ...good, path: mine })).status >= 401);
});

test('who sees which photo: the list and the file always agree', async () => {
  const ana = await session('Ana');
  const [all, members, me] = [await add(ana, { visibleTo: 'everyone' }), await add(ana, { visibleTo: 'members' }), await add(ana, { visibleTo: 'me' })];
  const check = async (who, want, why) => {
    assert.deepEqual(await ids(who, ana), want.map((p) => p.id), `${why}: the list`);
    for (const p of [all, members, me]) assert.equal(await mayRead(who, p.path), want.includes(p), `${why}: the file for ${p.visibleTo}`);
  };
  await check(ana, [all, members, me], 'the member');
  await check(theo, [all, members], 'another member');
  await check(mod, [all, members], 'a moderator');
  await check(boss, [all, members, me], 'the Super Admin');
  await check(null, [], 'a visitor, members-only profile');
  await openProfile(ana);
  await check(null, [all], 'a visitor, open profile');
});

test('a block hides photos both ways, files too', async () => {
  const [kim, lee] = [await session('Kim'), await session('Lee')];
  const [k, l] = [await add(kim, { visibleTo: 'everyone' }), await add(lee, { visibleTo: 'everyone' })];
  assert.equal(await mayRead(lee, k.path), true);
  await block(kim, lee);
  assert.deepEqual([await ids(lee, kim), await ids(kim, lee)], [[], []]);
  assert.deepEqual([await mayRead(lee, k.path), await mayRead(kim, l.path)], [false, false]);
  assert.equal((await go(lee, `/photos/${k.id}/report`, 'POST', { reason: 'spam' })).status, 404);
});

test('a member who is gone or hibernated has no photos here', async () => {
  const [gia, hal] = [await session('Gia'), await session('Hal')];
  const [g, h] = [await add(gia), await add(hal)];
  await w.db.prepare('update profiles set trashed_at = ?2 where id = ?1').bind(gia.id, new Date().toISOString()).run();
  assert.deepEqual([await ids(theo, gia), await mayRead(theo, g.path)], [[], false]);
  await turn('account_hibernation', true);
  await w.db.prepare('insert into member_activity (profile_id, last_active_at, hibernated_at, updated_at) values (?1, ?2, ?2, ?2)').bind(hal.id, new Date().toISOString()).run();
  assert.deepEqual([await ids(theo, hal), await mayRead(theo, h.path)], [[], false]);
  await turn('account_hibernation', false);
});

test('other portfolio files keep the rule they had', async () => {
  assert.equal(await mayRead(theo, `${maya.id}/someotherfile1.webp`), true);
  assert.equal(await mayRead(null, `${maya.id}/someotherfile1.webp`), false);
});

test('a photo on the profile keeps its file: no upload under its name, whatever the ending', async () => {
  const p = await add(maya);
  const name = p.path.split('/')[1].replace('.webp', '');
  const may = async (who, file) => (await w.call('/media/can-upload', { method: 'POST', token: who.token, body: { path: `${who.id}/portfolio/${file}` } })).body.allowed;
  for (const ext of ['jpg', 'png', 'webp', 'gif', 'JPG']) assert.equal(await may(maya, `${name}.${ext}`), false, ext);
  assert.equal(await may(maya, 'anothername1.jpg'), true);
  assert.equal(await may(theo, `${name}.jpg`), true, 'a name is taken per member');
});

test('a member who deletes their account takes their photos along: the rows, the files and the addresses', async () => {
  const kit = await session('Kit');
  const kept = [await add(kit, { visibleTo: 'everyone' }), await add(kit, { visibleTo: 'me' })];
  const { handle } = await w.db.prepare('select handle from profiles where id = ?1').bind(kit.id).first();
  assert.equal((await w.call('/account/delete', { method: 'POST', token: kit.token, body: { confirmHandle: handle } })).status, 200);
  assert.deepEqual((await list(theo, kit)).body.photos, []);
  for (const p of kept) {
    assert.equal(await media.head(`portfolio/${p.path}`), null);
    assert.equal(await media.head(`originals/portfolio/${p.path.replace('.webp', '.jpg')}`), null);
    await media.put(`portfolio/${p.path}`, 'webp', { httpMetadata: { contentType: 'image/webp' } }); // as if it had stayed behind
    assert.deepEqual([await mayRead(theo, p.path), await mayRead(null, p.path), await mayRead(boss, p.path)], [false, false, true]);
  }
});

test('changing a photo: your own only, and only what was sent', async () => {
  const p = await add(maya, { description: 'Before' });
  const r = await go(maya, `/photos/${p.id}`, 'PUT', { visibleTo: 'me' });
  assert.deepEqual([r.body.visibleTo, r.body.description, r.body.collection], ['me', 'Before', 'stills']);
  assert.equal(await mayRead(theo, p.path), false);
  assert.equal((await go(theo, `/photos/${p.id}`, 'PUT', { description: 'Mine now' })).status, 404);
  assert.equal((await go(boss, `/photos/${p.id}`, 'PUT', { description: 'Mine now' })).status, 404);
  assert.equal((await go(maya, `/photos/${p.id}`, 'PUT', { collection: 'nope' })).status, 400);
});

test('order: new photos go last, and a new order needs every photo once', async () => {
  const oz = await session('Oz');
  const [a, b, c] = [await add(oz), await add(oz), await add(oz)];
  assert.deepEqual(await ids(oz, oz), [a.id, b.id, c.id]);
  assert.equal((await go(oz, '/order', 'PUT', { ids: [c.id, a.id, b.id] })).status, 200);
  assert.deepEqual(await ids(theo, oz), [c.id, a.id, b.id]);
  for (const bad of [[a.id, b.id], [a.id, a.id, b.id], [a.id, b.id, (await add(maya)).id], 'x']) assert.equal((await go(oz, '/order', 'PUT', { ids: bad })).status, 409);
  assert.deepEqual(await ids(theo, oz), [c.id, a.id, b.id]);
  const d = await add(oz);
  assert.equal((await ids(oz, oz)).at(-1), d.id);
});

test('removing a photo takes it off the profile and deletes both of its files, and nothing else', async () => {
  const [p, keep] = [await add(maya), await add(maya)];
  const original = (x) => `originals/portfolio/${x.path.replace('.webp', '.jpg')}`;
  assert.equal((await go(theo, `/photos/${p.id}`, 'DELETE')).status, 404);
  assert.equal((await go(mod, `/photos/${p.id}`, 'DELETE')).status, 404);
  assert.ok(await media.head(`portfolio/${p.path}`));
  assert.equal((await go(maya, `/photos/${p.id}`, 'DELETE')).status, 200);
  assert.deepEqual([await media.head(`portfolio/${p.path}`), await media.head(original(p))], [null, null]);
  assert.ok((await media.head(`portfolio/${keep.path}`)) && (await media.head(original(keep))));
  assert.equal((await ids(maya, maya)).includes(p.id), false);
  assert.equal((await go(maya, `/photos/${p.id}`, 'DELETE')).status, 404);
});

test('the Super Admin can remove a photo, and it is written down; not while viewing the site as a member', async () => {
  const p = await add(maya, { visibleTo: 'me' });
  await turn('view_as', true);
  const asMember = { token: boss.token, headers: { 'X-View-As': 'community' } };
  assert.ok((await w.call(`${P}/photos/${p.id}`, { method: 'DELETE', ...asMember })).status >= 400);
  assert.equal((await w.call(`${P}/members/${maya.id}`, asMember)).body.photos.some((x) => x.id === p.id), false);
  assert.equal((await w.call('/media/can-read', { method: 'POST', ...asMember, body: { bucket: 'portfolio', path: p.path } })).body.allowed, false);
  await turn('view_as', false);
  assert.ok(await media.head(`portfolio/${p.path}`));
  assert.equal((await go(boss, `/photos/${p.id}`, 'DELETE')).status, 200);
  const line = await w.db.prepare('select summary, target_id from audit_log where actor_id = ?1 order by at desc limit 1').bind(boss.id).first();
  assert.deepEqual({ ...line }, { summary: 'Removed a photo from Maya\'s profile', target_id: maya.id });
});

test('reporting: a reason, once, never your own; the reporter stops seeing it and a moderator decides', async () => {
  const [ria, sol] = [await session('Ria'), await session('Sol')];
  const p = await add(ria, { visibleTo: 'members', description: 'Set photo' });
  const report = (who, body) => go(who, `/photos/${p.id}/report`, 'POST', body);
  assert.equal((await report(ria, { reason: 'spam' })).status, 400);
  assert.equal((await report(sol, { reason: 'dull' })).status, 400);
  assert.equal((await report(sol, { reason: 'other', note: '  ' })).status, 400);
  assert.equal((await report(sol, { reason: 'spam', note: 'x'.repeat(501) })).status, 400);
  assert.equal((await report(sol, { reason: 'privacy', note: 'My face, and nobody asked me' })).status, 200);
  assert.equal((await report(sol, { reason: 'privacy' })).status, 404, 'gone for them, so there is nothing to report twice');
  assert.deepEqual([await ids(sol, ria), await mayRead(sol, p.path)], [[], false]);
  assert.deepEqual(await ids(theo, ria), [p.id], 'still up for others until someone looks');

  assert.ok((await go(theo, '/reports')).status >= 400);
  const item = (await go(mod, '/reports')).body.items.find((i) => i.id === p.id);
  assert.deepEqual(item.reports, [{ reason: 'privacy', note: 'My face, and nobody asked me' }]);
  assert.equal(JSON.stringify(item).includes(sol.id), false, 'the reporter is never named');
  assert.equal(item.owner.displayName, 'Ria');

  assert.ok((await go(theo, `/photos/${p.id}/review`, 'POST', { action: 'hide' })).status >= 400);
  assert.equal((await go(mod, `/photos/${p.id}/review`, 'POST', { action: 'burn' })).status, 400);
  assert.equal((await go(mod, `/photos/${p.id}/review`, 'POST', { action: 'hide' })).status, 200);
  assert.deepEqual([await ids(theo, ria), await mayRead(theo, p.path)], [[], false]);
  assert.equal((await list(ria, ria)).body.photos[0].hidden, true);
  assert.equal((await go(ria, `/photos/${p.id}`, 'PUT', { visibleTo: 'everyone' })).body.hidden, true, 'the member can\'t show it again');
  assert.deepEqual([await ids(mod, ria), await mayRead(mod, p.path)], [[p.id], true]);
  assert.equal((await go(mod, '/reports')).body.items.some((i) => i.id === p.id), false);

  assert.equal((await go(mod, `/photos/${p.id}/review`, 'POST', { action: 'keep' })).status, 200);
  assert.deepEqual(await ids(theo, ria), [p.id]);
  assert.deepEqual(await ids(sol, ria), [], 'the one who reported it still doesn\'t see it');
});

test('a reported photo kept to "Only me" is still there for the moderator to judge, and no other private photo is', async () => {
  const una = await session('Una');
  const [p, secret] = [await add(una), await add(una, { visibleTo: 'me' })];
  await go(theo, `/photos/${p.id}/report`, 'POST', { reason: 'sexual' });
  await go(una, `/photos/${p.id}`, 'PUT', { visibleTo: 'me' });
  assert.deepEqual(await ids(mod, una), [p.id]);
  assert.deepEqual([await mayRead(mod, p.path), await mayRead(mod, secret.path)], [true, false]);
  assert.equal((await go(mod, `/photos/${secret.id}/review`, 'POST', { action: 'hide' })).status, 404);
});

test('a moderator can\'t judge a photo of their own, and a removed photo closes its reports', async () => {
  const p = await add(mod);
  await go(theo, `/photos/${p.id}/report`, 'POST', { reason: 'spam' });
  assert.equal((await go(mod, `/photos/${p.id}/review`, 'POST', { action: 'keep' })).status, 400);
  assert.equal((await go(mod, `/photos/${p.id}`, 'DELETE')).status, 200);
  const r = await w.db.prepare('select status, photo_id, owner_id from profile_photo_reports where owner_id = ?1').bind(mod.id).first();
  assert.deepEqual({ ...r }, { status: 'removed', photo_id: null, owner_id: mod.id });
});

test('a profile holds 40 photos; one too many is refused and leaves no file behind', async () => {
  const max = await session('Max');
  for (let i = 0; i < 40; i++) await add(max);
  const path = await uploaded(max);
  const r = await go(max, '/photos', 'POST', { path, collection: 'stills', description: '', visibleTo: 'members' });
  assert.equal(r.status, 400);
  assert.match(r.body.errors[0], /up to 40/);
  assert.equal(await media.head(`portfolio/${path}`), null);
  assert.equal((await ids(max, max)).length, 40);
});

test('switched off: members get neither the list nor the files; the member keeps their own', async () => {
  const p = await add(maya, { visibleTo: 'everyone' });
  await turn('profile_photos', false);
  assert.equal((await list(theo, maya)).status, 404);
  assert.deepEqual([await mayRead(theo, p.path), await mayRead(null, p.path), await mayRead(maya, p.path)], [false, false, true]);
  await turn('profile_photos', true);
  assert.equal(await mayRead(theo, p.path), true);
});
