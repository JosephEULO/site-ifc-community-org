// video_autofill's own rules, with a made-up answer from YouTube or Vimeo: which links are looked up, which address is
// asked, and what comes back for private, broken, slow and oversized answers. No runtime needed: node --test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanSeconds, cleanTitle, detailsAddress, videoFromUrl } from '../../worker/video.js';
import { LIMIT, lookUp, siteOrigin, tooMany } from '../../worker/routes.js';

const YT = 'https://www.youtube.com/watch?v=abcDEF12345';
const VM = 'https://vimeo.com/123456789';
const answer = (body, status = 200) => async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });

test('only a YouTube or Vimeo video is looked up, at an address rebuilt from its id', () => {
  assert.deepEqual(videoFromUrl('https://youtu.be/abcDEF12345?si=tracking&t=9'), { site: 'youtube', page: YT });
  assert.deepEqual(videoFromUrl('https://player.vimeo.com/video/123456789?h=abcdef1234'), { site: 'vimeo', page: `${VM}/abcdef1234` });
  for (const bad of [
    'http://127.0.0.1/watch?v=abcDEF12345', 'https://169.254.169.254/latest/meta-data', 'https://youtube.com.example.com/watch?v=abcDEF12345',
    'https://example.com/?u=https://youtu.be/abcDEF12345', 'https://me:pw@youtube.com/watch?v=abcDEF12345', 'https://youtube.com:8443/watch?v=abcDEF12345',
    'https://www.youtube.com/watch?v=abcDEF1234', 'https://www.youtube.com/watch?v=abcDEF12345%26x=1', 'https://vimeo.com/12/../../x', 'file:///etc/passwd',
    'javascript:alert(1)', 'https://youtu.be/abcDEF12345 https://example.com', '', null, 12, {},
  ]) assert.equal(videoFromUrl(bad), null, String(bad));
  assert.equal(detailsAddress(videoFromUrl(YT)), `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(YT)}`);
  assert.equal(detailsAddress(videoFromUrl(VM)), `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(VM)}`);
});

test('the title and length come back clean, and nothing else does', async () => {
  let asked;
  const fetcher = async (url, init) => { asked = { url, init }; return new Response(JSON.stringify({ title: '  Night\u202e  reel\n2026 ', duration: 95.7, html: '<iframe>', author_name: 'Someone' })); };
  assert.deepEqual(await lookUp(videoFromUrl(VM), { origin: 'https://site.example/', fetcher }), { found: true, title: 'Night reel 2026', seconds: 95 });
  assert.equal(asked.init.redirect, 'manual');
  assert.equal(asked.init.headers.Referer, 'https://site.example/');
  assert.deepEqual(await lookUp(videoFromUrl(YT), { fetcher: answer({ title: 'Reel' }) }), { found: true, title: 'Reel', seconds: null });
  assert.equal(cleanTitle('a'.repeat(500)).length, 200);
  assert.equal(cleanTitle(' \n '), null);
  assert.equal(cleanTitle({}), null);
  for (const bad of [0, -5, NaN, Infinity, 90_000, '95', null]) assert.equal(cleanSeconds(bad), null);
});

test('private, removed or restricted videos say so; anything broken says try later', async () => {
  for (const s of [400, 401, 403, 404, 410]) assert.deepEqual(await lookUp(videoFromUrl(YT), { fetcher: answer('Unauthorized', s) }), { found: false, reason: 'hidden' });
  assert.deepEqual(await lookUp(videoFromUrl(VM), { fetcher: answer({ type: 'video', domain_status_code: 403 }) }), { found: false, reason: 'hidden' });
  const later = { found: false, reason: 'unavailable' };
  for (const s of [429, 500, 503]) assert.deepEqual(await lookUp(videoFromUrl(YT), { fetcher: answer('x', s) }), later);
  assert.deepEqual(await lookUp(videoFromUrl(YT), { fetcher: async () => new Response(null, { status: 302, headers: { Location: 'http://127.0.0.1/' } }) }), later);
  assert.deepEqual(await lookUp(videoFromUrl(YT), { fetcher: answer('<html>') }), later);
  assert.deepEqual(await lookUp(videoFromUrl(YT), { fetcher: answer(JSON.stringify({ title: 'x', pad: 'y'.repeat(70_000) })) }), later);
  assert.deepEqual(await lookUp(videoFromUrl(YT), { fetcher: async () => { throw new Error('offline'); } }), later);
  const slow = (_, { signal }) => new Promise((_ok, no) => signal.addEventListener('abort', () => no(new Error('stopped'))));
  assert.deepEqual(await lookUp(videoFromUrl(YT), { fetcher: slow, waitMs: 20 }), later);
});

test('one member can’t ask without end, and doesn’t slow anyone else', () => {
  const now = 1_000_000_000;
  for (let i = 0; i < LIMIT.tries; i++) assert.equal(tooMany('member-a', now), false);
  assert.equal(tooMany('member-a', now), true);
  assert.equal(tooMany('member-b', now), false);
  assert.equal(tooMany('member-a', now + LIMIT.windowMs + 1), false);
});

test('our own address is sent only when it is a real https one', () => {
  assert.equal(siteOrigin({ APP_ORIGIN: 'https://site.example/path' }), 'https://site.example/');
  for (const v of [undefined, '', 'nope', 'http://site.example']) assert.equal(siteOrigin({ APP_ORIGIN: v }), null);
});
