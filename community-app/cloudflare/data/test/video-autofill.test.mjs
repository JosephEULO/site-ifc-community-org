// Fill in video details (modules/video_autofill, REEL-002) in the real Worker, every migration applied, YouTube and Vimeo
// faked: off, on and off again. It sits here, not in the module, so a pull request's quick checks run it (they pick up
// changed files in this folder). The module's own rules: modules/video_autofill/tests/worker/lookup.test.mjs.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';

let w;
const asked = [];
const PATH = '/m/video-autofill/lookup';
const session = async (role = 'member', tier = 'community') => {
  const id = crypto.randomUUID();
  await w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, tier) values (?1, ?2, ?3, ?4, ?5, ?6)')
    .bind(id, `${role}.${id.slice(0, 6)}@example.test`, 'Test ' + role, 'h' + id.slice(0, 8), role, tier).run();
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();
  return token;
};
const outbound = async (request) => {
  const url = new URL(request.url);
  asked.push(`${url.hostname}${url.pathname}`);
  const page = url.searchParams.get('url') ?? '';
  if (page.includes('PRIVATE0000')) return new Response('Unauthorized', { status: 401 });
  if (url.hostname === 'vimeo.com') return new Response(JSON.stringify({ title: 'A Vimeo reel', duration: 95 }));
  return new Response(JSON.stringify({ title: 'A YouTube reel' }));
};
before(async () => { w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789', APP_ORIGIN: 'https://site.example' }, outbound }); });
after(() => w?.mf.dispose());

test('closed until the switch is on, for the team too, and nobody is asked', async () => {
  const body = { url: 'https://vimeo.com/123456789' };
  assert.equal((await w.call(PATH, { token: await session(), body, method: 'POST' })).status, 404);
  assert.equal((await w.call(PATH, { token: await session('super_admin'), body, method: 'POST' })).status, 404);
  assert.deepEqual(asked, []);
});

test('on: a member gets the title and length, visitors must sign in, other links are refused', async () => {
  await w.db.prepare("insert into community_modules (id, enabled) values ('video_autofill', 1)").run();
  const token = await session();
  const ask = (url) => w.call(PATH, { token, body: { url }, method: 'POST' });
  assert.equal((await w.call(PATH, { body: { url: 'https://vimeo.com/123456789' }, method: 'POST' })).status, 401);
  assert.deepEqual((await ask('https://vimeo.com/123456789')).body, { found: true, title: 'A Vimeo reel', seconds: 95 });
  assert.deepEqual((await ask('https://youtu.be/abcDEF12345')).body, { found: true, title: 'A YouTube reel', seconds: null });
  assert.deepEqual((await ask('https://youtu.be/PRIVATE0000')).body, { found: false, reason: 'hidden' });
  const before = asked.length;
  assert.equal((await ask('http://127.0.0.1/x')).status, 400);
  assert.equal((await ask('https://youtu.be/abcDEF12345'.padEnd(3000, 'x'))).status, 400);
  assert.equal(asked.length, before);
  assert.ok(asked.every((a) => a === 'vimeo.com/api/oembed.json' || a === 'www.youtube.com/oembed'), asked.join());
});

test('switched off again: closed at once', async () => {
  await w.db.prepare("update community_modules set enabled = 0 where id = 'video_autofill'").run();
  assert.equal((await w.call(PATH, { token: await session(), body: { url: 'https://vimeo.com/123456789' }, method: 'POST' })).status, 404);
});
