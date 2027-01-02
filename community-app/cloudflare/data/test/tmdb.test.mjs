// Piece 11 on the data service: "Import credits from IMDb" (the tmdb-credits Edge Function and _shared/tmdb.ts).
// TMDB is a fake answered through Miniflare's outbound service; nothing leaves the machine.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { creditsFrom, imdbNameId } from '../src/modules/tmdb.js';
import { cleanPortfolio } from '../src/rules/profile.js';

const V3 = '0123456789abcdef0123456789abcdef';
const V4 = 'eyJ' + 'a'.repeat(120);
let seen = [];
let answer = {};
const outbound = async (req) => {
  const url = new URL(req.url);
  seen.push({ host: url.hostname, path: url.pathname, query: Object.fromEntries(url.searchParams), auth: req.headers.get('Authorization') });
  if (url.hostname === 'image.tmdb.org') {
    const a = Object.entries(answer).find(([k]) => url.pathname.endsWith(k))?.[1];
    return a ? new Response(a.raw ?? '', { status: a.status ?? 200, headers: a.headers ?? {} }) : new Response('missing', { status: 404 });
  }
  if (url.hostname !== 'api.themoviedb.org') return new Response('no', { status: 404 });
  const a = Object.entries(answer).find(([k]) => url.pathname.endsWith(k))?.[1];
  return a ? new Response(JSON.stringify(a.body), { status: a.status ?? 200 }) : new Response('{}', { status: 404 });
};

let w; let off; let bad; let bearer;
const token = 'tok-tmdb' + 'a'.repeat(40);
async function seed(worker) {
  const id = crypto.randomUUID();
  await worker.db.batch([
    worker.db.prepare("insert into profiles (id, email, display_name, handle) values (?1, 'm@example.test', 'Maya', 'maya')").bind(id),
    worker.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
}
const ask = (worker, body, who = token) => worker.call('/tmdb/credits', { method: 'POST', token: who, body });

before(async () => {
  [w, off, bad, bearer] = await Promise.all([
    startWorker({ bindings: { TMDB_API_KEY: V3 }, outbound }),
    startWorker({ outbound }),
    startWorker({ bindings: { TMDB_API_KEY: 'not-a-key' }, outbound }),
    startWorker({ bindings: { TMDB_API_KEY: V4 }, outbound }),
  ]);
  await Promise.all([w, off, bad, bearer].map(seed));
});
after(() => Promise.all([w, off, bad, bearer].map((x) => x?.mf.dispose())));

test('the IMDb address and the credit list, as _shared/tmdb.ts reads them', () => {
  assert.equal(imdbNameId('https://www.imdb.com/name/nm0000001/'), 'nm0000001');
  assert.equal(imdbNameId(' https://m.imdb.com/fr/name/NM12345678?ref=x '), 'nm12345678');
  assert.equal(imdbNameId('https://pro.imdb.com/name/nm1234567'), 'nm1234567');
  assert.equal(imdbNameId('http://www.imdb.com/name/nm0000001/'), null);
  assert.equal(imdbNameId('https://www.imdb.com/title/tt0000001/'), null);
  const list = creditsFrom({
    cast: [{ credit_id: 'c1', media_type: 'movie', title: 'Old Film', release_date: '2010-01-01', character: 'Ann', poster_path: '/abc12345.jpg' },
      { credit_id: 'c2', media_type: 'tv', name: 'Talk Show', first_air_date: '2020-01-01', character: 'Self - Guest' },
      { credit_id: 'c3', media_type: 'tv', name: 'Series', first_air_date: '2022-05-01', character: 'Bea' },
      { media_type: 'movie', title: 'No id' }],
    crew: [{ credit_id: 'k1', media_type: 'movie', title: 'Paper Saints', release_date: '2021-03-01', job: 'Editor', department: 'Editing', poster_path: '../evil.jpg' },
      { credit_id: 'k2', media_type: 'movie', title: 'Undated', job: 'Writer', department: 'Writing' }],
  });
  assert.deepEqual(list.map((c) => c.id), ['c3', 'k1', 'c1', 'k2'], 'newest first, "Self" rows and rows without an id left out');
  assert.deepEqual(list[0], { id: 'c3', kind: 'cast', title: 'Series', media: 'tv', year: '2022', role: 'Bea', department: 'Acting' });
  assert.deepEqual(list[1], { id: 'k1', kind: 'crew', title: 'Paper Saints', media: 'movie', year: '2021', role: 'Editor', department: 'Editing' });
  assert.deepEqual(list[2], { id: 'c1', kind: 'cast', title: 'Old Film', media: 'movie', year: '2010', role: 'Ann', department: 'Acting', poster: 'https://image.tmdb.org/t/p/w185/abc12345.jpg' });
  assert.deepEqual(creditsFrom(null), []);
});

test('refusals in the Edge Function’s words: sign-in, the address, the switch, TMDB’s answers', async () => {
  const visitor = await w.call('/tmdb/credits', { method: 'POST', body: { imdbUrl: 'https://www.imdb.com/name/nm0000001/' } });
  assert.equal(visitor.status, 401);
  assert.deepEqual(visitor.body.errors, ['Sign in first.']);
  assert.equal((await w.call('/tmdb/credits', { token })).status, 405, 'POST only');
  const notJson = await w.mf.dispatchFetch('https://data.local/tmdb/credits', { method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: '{nope' });
  assert.equal(notJson.status, 400);
  assert.deepEqual((await notJson.json()).errors, ['That request can’t be read.']);
  const wrong = await ask(w, { imdbUrl: 'https://example.com' });
  assert.equal(wrong.status, 400);
  assert.deepEqual(wrong.body.errors, ['Use your IMDb name page, like https://www.imdb.com/name/nm0000000/.']);
  seen = [];
  for (const worker of [off, bad]) {
    const r = await ask(worker, { imdbUrl: 'https://www.imdb.com/name/nm0000001/' });
    assert.equal(r.status, 503);
    assert.deepEqual(r.body.errors, ['Importing credits isn’t switched on yet.']);
  }
  assert.equal(seen.length, 0, 'TMDB isn’t asked without a usable key');

  answer = { '/find/nm0000002': { body: { person_results: [] } } };
  const nobody = await ask(w, { imdbUrl: 'https://www.imdb.com/name/nm0000002/' });
  assert.equal(nobody.status, 404);
  assert.deepEqual(nobody.body.errors, ['TMDB has no one with that IMDb page yet, so add your credits by hand.']);
  answer = { '/find/nm0000003': { status: 500, body: {} } };
  const down = await ask(w, { imdbUrl: 'https://www.imdb.com/name/nm0000003/' });
  assert.equal(down.status, 502);
  assert.deepEqual(down.body.errors, ['TMDB couldn’t be reached. Try again in a minute.']);
  answer = { '/find/nm0000004': { body: { person_results: [{ id: 9, name: 'X' }] } }, '/person/9/combined_credits': { status: 429, body: {} } };
  assert.equal((await ask(w, { imdbUrl: 'https://www.imdb.com/name/nm0000004/' })).status, 502);
});

test('finds the person and their credits, with a v3 key as api_key and a v4 token as a Bearer header; nothing is saved', async () => {
  answer = {
    '/find/nm0000001': { body: { person_results: [{ id: 42, name: 'Maya Okafor' }] } },
    '/person/42/combined_credits': { body: { cast: [{ credit_id: 'c1', media_type: 'movie', title: 'Night Bus', release_date: '2024-02-02', character: 'Dee' }], crew: [] } },
  };
  seen = [];
  const r = await ask(w, { imdbUrl: 'https://www.imdb.com/name/nm0000001/' });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { person: { name: 'Maya Okafor' }, credits: [{ id: 'c1', kind: 'cast', title: 'Night Bus', media: 'movie', year: '2024', role: 'Dee', department: 'Acting' }] });
  assert.deepEqual(seen.map((s) => [s.host, s.path]), [['api.themoviedb.org', '/3/find/nm0000001'], ['api.themoviedb.org', '/3/person/42/combined_credits']]);
  assert.deepEqual(seen[0].query, { external_source: 'imdb_id', api_key: V3 });
  assert.equal(seen[0].auth, null);
  seen = [];
  assert.equal((await ask(bearer, { imdbUrl: 'https://www.imdb.com/name/nm0000001/' })).status, 200);
  assert.deepEqual(seen[0].query, { external_source: 'imdb_id' });
  assert.equal(seen[0].auth, `Bearer ${V4}`);
  assert.equal((await w.db.prepare("select count(*) as n from audit_log").first()).n, 0);
});

test('GET /tmdb/poster/:size/:file proxies valid TMDB posters with cache and security headers and refuses bad inputs', async () => {
  seen = [];
  for (const bad of ['/tmdb/poster/original/abc12345.jpg', '/tmdb/poster/w999/abc12345.jpg', '/tmdb/poster/w185/evil.svg', '/tmdb/poster/w185/a.jpg']) {
    const r = await w.mf.dispatchFetch(`https://data.local${bad}`);
    assert.equal(r.status, 400, bad);
  }
  assert.equal(seen.length, 0, 'invalid paths never contact image.tmdb.org');

  const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
  answer = {
    '/t/p/w185/abc12345.jpg': { status: 200, raw: jpg, headers: { 'Content-Type': 'image/jpeg; charset=binary' } },
    '/t/p/w185/notimg12.jpg': { status: 200, raw: '<html>oops</html>', headers: { 'Content-Type': 'text/html' } },
  };
  const ok = await w.mf.dispatchFetch('https://data.local/tmdb/poster/w185/abc12345.jpg');
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('Content-Type'), 'image/jpeg');
  assert.equal(ok.headers.get('Cache-Control'), 'public, max-age=86400, immutable');
  assert.equal(ok.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(ok.headers.get('Cross-Origin-Resource-Policy'), 'cross-origin');
  assert.deepEqual(new Uint8Array(await ok.arrayBuffer()), jpg);

  assert.equal((await w.mf.dispatchFetch('https://data.local/tmdb/poster/w185/notimg12.jpg')).status, 502);
  assert.equal((await w.mf.dispatchFetch('https://data.local/tmdb/poster/w185/missing1.jpg')).status, 404);
});

test('cleanPortfolio validates TMDB posters on credit sections only and leaves other sections untouched', () => {
  const valid = 'https://image.tmdb.org/t/p/w185/abc12345.jpg';
  const out = cleanPortfolio({
    'acting-credits': [
      { id: 'c1', values: { title: 'A', poster: `  ${valid}  ` } },
      { id: 'c2', values: { title: 'B', poster: 'https://evil.example/x.jpg' } },
      { id: 'c3', values: { title: 'C', poster: 'https://image.tmdb.org/t/p/original/abc12345.jpg' } },
      { id: 'c4', values: { title: 'D', poster: '' } },
    ],
    gallery: [
      { id: 'g1', values: { caption: 'Still', poster: 'https://custom.example/keep.jpg' } },
    ],
  });
  assert.equal(out['acting-credits'][0].values.poster, valid);
  assert.equal('poster' in out['acting-credits'][1].values, false);
  assert.equal('poster' in out['acting-credits'][2].values, false);
  assert.equal('poster' in out['acting-credits'][3].values, false);
  assert.equal(out.gallery[0].values.poster, 'https://custom.example/keep.jpg');
});
