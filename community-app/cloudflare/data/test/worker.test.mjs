// Runs the data Worker in a local copy of Cloudflare's runtime with a local D1, applies the migrations,
// and checks every access rule as a visitor, a member, a moderator and the Super Admin.
// Run: node --test test/   (needs miniflare installed: npm i -D miniflare)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { Miniflare } from 'miniflare';

const root = new URL('..', import.meta.url).pathname;
let mf, db;
const tokens = {};
const hash = (t) => createHash('sha256').update(t).digest('hex');

async function call(path, { method = 'GET', as, body, headers = {} } = {}) {
  const h = { ...headers };
  if (as) h.Authorization = 'Bearer ' + tokens[as];
  if (body) h['Content-Type'] = 'application/json';
  const res = await mf.dispatchFetch('http://data.local' + path, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, body: await res.json().catch(() => null), headers: res.headers };
}

before(async () => {
  mf = new Miniflare({
    // modulesRoot is community-app/: kit modules' routes (modules/<id>/worker) sit outside cloudflare/data.
    modules: true, scriptPath: root + 'src/index.js', modulesRoot: new URL('../../../', import.meta.url).pathname,
    modulesRules: [{ type: 'ESModule', include: ['**/*.js'] }],
    compatibilityDate: '2026-08-01', d1Databases: { DB: 'test-db' },
    bindings: { ALLOWED_ORIGINS: 'https://ifc-staging.pages.dev' },
  });
  db = await mf.getD1Database('DB');
  for (const f of readdirSync(root + 'migrations').sort()) {
    const sql = readFileSync(root + 'migrations/' + f, 'utf8');
    // D1 exec wants one statement per line; split on ";" at line ends, keeping trigger bodies together.
    const stmts = [];
    let cur = '';
    for (const line of sql.split('\n')) {
      if (/^\s*--/.test(line)) continue;
      cur += line + '\n';
      if (/;\s*$/.test(line) && !/begin\s*$/i.test(cur.trim()) && (!/\bbegin\b/i.test(cur) || /\bend;\s*$/i.test(cur.trim()))) { stmts.push(cur.trim()); cur = ''; }
    }
    for (const s of stmts) await db.prepare(s).run();
  }
  const people = [['member', 'member'], ['other', 'member'], ['mod', 'moderator'], ['admin', 'super_admin']];
  for (const [who, role] of people) {
    tokens[who] = randomBytes(32).toString('hex');
    await db.prepare('insert into profiles (id, email, display_name, platform_role) values (?1, ?2, ?3, ?4)').bind('p-' + who, who + '@example.test', who, role).run();
    await db.prepare("insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, '2099-01-01T00:00:00.000Z')").bind(hash(tokens[who]), 'p-' + who).run();
  }
  tokens.expired = randomBytes(32).toString('hex');
  await db.prepare("insert into sessions (token_hash, profile_id, expires_at) values (?1, 'p-member', '2000-01-01T00:00:00.000Z')").bind(hash(tokens.expired)).run();
});
after(() => mf?.dispose());

const card = (email, extra = {}) => ({ email, first_name: 'Ana', last_name: 'Diaz', role: 'Director', country: 'US', city: 'Newark', why_joining: ['learn_and_grow'], ...extra });

test('every route declares a module and an access rule', async () => {
  const { router } = await import(root + 'src/index.js').catch(() => ({}));
  // The Worker itself refuses to start without them (createRouter throws); this checks the table directly too.
  if (router) for (const r of router.routes) { assert.equal(typeof r.allow, 'function', r.path); assert.ok(r.module, r.path); }
  const { createRouter } = await import(root + 'src/router.js');
  assert.throws(() => createRouter([{ method: 'GET', path: '/x', module: 'core', handler: () => {} }]), /no access rule/);
  // A parameter name the router can't read (not lowercase) is refused at start, never a route that silently can't match.
  assert.throws(() => createRouter([{ method: 'GET', path: '/x/:someId', module: 'core', allow: () => true, handler: () => {} }]), /isn't lowercase/);
  assert.doesNotThrow(() => createRouter([{ method: 'GET', path: '/x/:some_id/y', module: 'core', allow: () => true, handler: () => {} }]));
});

test('unknown paths are refused', async () => {
  assert.equal((await call('/nope')).status, 404);
  assert.equal((await call('/health', { method: 'DELETE' })).status, 405);
});

test('sign-in: visitors, expired sessions and made-up tokens are visitors', async () => {
  assert.equal((await call('/me')).status, 401);
  assert.equal((await call('/me', { as: 'expired' })).status, 401);
  tokens.fake = randomBytes(32).toString('hex');
  assert.equal((await call('/me', { as: 'fake' })).status, 401);
  const me = await call('/me', { as: 'member' });
  assert.equal(me.status, 200);
  assert.equal(me.body.me.id, 'p-member');
});

test('Admin onboarding list: Super Admin only', async () => {
  assert.equal((await call('/admin/onboarding')).status, 401);
  assert.equal((await call('/admin/onboarding', { as: 'member' })).status, 403);
  assert.equal((await call('/admin/onboarding', { as: 'mod' })).status, 403);
  assert.equal((await call('/admin/onboarding', { as: 'admin' })).status, 200);
});

test('front site settings: anyone reads, only the Super Admin changes', async () => {
  const r = await call('/front-site-settings');
  assert.equal(r.status, 200);
  assert.equal(r.body.sections.about, true);
  assert.deepEqual(r.body.hero, {});
  const change = { sections: { about: false } };
  assert.equal((await call('/admin/front-site-settings', { method: 'PUT', body: change })).status, 401);
  assert.equal((await call('/admin/front-site-settings', { method: 'PUT', body: change, as: 'mod' })).status, 403);
  assert.equal((await call('/admin/front-site-settings', { method: 'PUT', body: { sections: { nope: true } }, as: 'admin' })).status, 400);
  assert.equal((await call('/admin/front-site-settings', { method: 'PUT', body: change, as: 'admin' })).status, 200);
  assert.equal((await call('/front-site-settings')).body.sections.about, false);
  const audit = await db.prepare("select count(*) as n from audit_log where area = 'front_site'").first();
  assert.equal(audit.n, 1);
});

test('onboarding card: off until switched on, then same answers as file 67', async () => {
  const ip = { 'cf-connecting-ip': '203.0.113.1' };
  assert.equal((await call('/onboarding-signup', { method: 'POST', body: card('a@example.test'), headers: ip })).body.result, 'off');
  await db.prepare("update community_modules set enabled = 1 where id = 'onboarding'").run();
  assert.deepEqual((await call('/onboarding-signup', { method: 'POST', body: card('bad'), headers: ip })).body, { result: 'invalid', field: 'email' });
  assert.equal((await call('/onboarding-signup', { method: 'POST', body: card('x@example.test', { role: 'other' }), headers: ip })).body.field, 'role_other');
  assert.equal((await call('/onboarding-signup', { method: 'POST', body: card('x@example.test', { why_joining: ['hack'] }), headers: ip })).body.field, 'why_joining');
  assert.equal((await call('/onboarding-signup', { method: 'POST', body: card('x@example.test', { work_link: 'javascript:alert(1)' }), headers: ip })).body.field, 'work_link');
  assert.equal((await call('/onboarding-signup', { method: 'POST', body: card('A@Example.test'), headers: ip })).body.result, 'ok');
  // Same email again: still "ok", one card, newer answers while still new.
  assert.equal((await call('/onboarding-signup', { method: 'POST', body: card('a@example.test', { city: 'Elizabeth' }), headers: ip })).body.result, 'ok');
  const row = await db.prepare("select count(*) as n, max(city) as city, max(why_joining) as why from onboarding_signups where email = 'a@example.test'").first();
  assert.deepEqual(row, { n: 1, city: 'Elizabeth', why: '["learn_and_grow"]' });
  // An invited card keeps its answers.
  await db.prepare("update onboarding_signups set status = 'invited' where email = 'a@example.test'").run();
  await call('/onboarding-signup', { method: 'POST', body: card('a@example.test', { city: 'Trenton' }), headers: ip });
  assert.equal((await db.prepare("select city from onboarding_signups where email = 'a@example.test'").first()).city, 'Elizabeth');
});

test('onboarding card: 5 an hour per connection, then slow_down, and nothing saved past the limit', async () => {
  const ip = { 'cf-connecting-ip': '198.51.100.7' };
  for (let i = 0; i < 5; i++) assert.equal((await call('/onboarding-signup', { method: 'POST', body: card(`r${i}@example.test`), headers: ip })).body.result, 'ok');
  assert.equal((await call('/onboarding-signup', { method: 'POST', body: card('r9@example.test'), headers: ip })).body.result, 'slow_down');
  assert.equal((await db.prepare("select count(*) as n from onboarding_signups where email = 'r9@example.test'").first()).n, 0);
  // Another connection still gets in.
  assert.equal((await call('/onboarding-signup', { method: 'POST', body: card('s1@example.test'), headers: { 'cf-connecting-ip': '198.51.100.8' } })).body.result, 'ok');
});

test('onboarding card: 300 a day overall, then busy', async () => {
  const now = new Date().toISOString();
  await db.batch(Array.from({ length: 300 }, (_, i) => db.prepare('insert into onboarding_signup_attempts (ip_hash, created_at) values (?1, ?2)').bind('fill' + i, now)));
  assert.equal((await call('/onboarding-signup', { method: 'POST', body: card('late@example.test'), headers: { 'cf-connecting-ip': '192.0.2.50' } })).body.result, 'busy');
});

test('CORS: only listed sites get the allow header', async () => {
  const ok = await call('/health', { headers: { Origin: 'https://ifc-staging.pages.dev' } });
  assert.equal(ok.headers.get('access-control-allow-origin'), 'https://ifc-staging.pages.dev');
  const no = await call('/health', { headers: { Origin: 'https://evil.example' } });
  assert.equal(no.headers.get('access-control-allow-origin'), null);
});
