// The module catalog (GET /admin/modules/catalog, Super Admin only) and the rule that every route's module has a switch.
//
// Owner rule (Dec 13, 2026): every module ships with an on/off switch in both Super Admin areas. Every route declares a
// `module:`; this file fails CI when a route's module is
//   - a catalog switch that no data-service code reads (unless listed in KNOWN_GAPS below), or
//   - not a catalog switch at all and not one of the always-on INFRASTRUCTURE areas below.
// So a new module can't be added without a switch: add it to the app's COMMUNITY_MODULES (adminStore.ts), run
// `pnpm gen:modules`, and read the switch where the module's routes run (moduleOn / switchOn / ... with env and its id).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { startWorker, root } from './helpers.mjs';
import { MODULE_CATALOG } from '../src/moduleCatalog.js';

/** Route modules that are parts of the platform, not switchable modules: always on by design. */
const INFRASTRUCTURE = new Set(['core', 'auth', 'accounts', 'admin', 'billing', 'crews', 'feed', 'films', 'guide', 'lab', 'media',
  'moderation', 'notifications', 'operations', 'search', 'senders', 'services', 'spaces', 'stream', 'support']);
/** Switched per Space (Admin > Modules, each Space's switches; the space_modules table), not community-wide. */
const PER_SPACE = new Set(['discussions']);
/**
 * Catalog switches whose routes don't read the switch on the data service yet (the app hides them when off, the API still
 * answers). Each needs a check; remove it from here when it gets one (this test then insists). Never add to this list.
 */
const KNOWN_GAPS = new Set([]); // emptied by R-001: casting, discovery, front_site, jobs, lounge_chat, polls, resources and talent are read in src/moduleGate.js

const sources = () => {
  const files = [];
  const walk = (dir) => { for (const e of readdirSync(dir, { withFileTypes: true })) { if (e.isDirectory()) walk(dir + e.name + '/'); else if (e.name.endsWith('.js')) files.push(dir + e.name); } };
  walk(root + 'src/');
  return files.map((f) => readFileSync(f, 'utf8'));
};
const routeModules = () => [...new Set(sources().join('\n').matchAll(/\bmodule: '([a-z_]+)'/g).toArray().map((m) => m[1]))].sort();
/** A switch read: someOn(env, '<id>') or a community_modules query for that id. */
const switchRead = (code, id) => new RegExp(`\\b[A-Za-z]+On\\(\\s*env\\s*,\\s*'${id}'|community_modules where id = '${id}'`).test(code);

test('every route module is a switch that is read, a known gap, or listed infrastructure', () => {
  const code = sources().join('\n');
  const catalog = new Set(MODULE_CATALOG.modules.map((m) => m.id));
  const problems = [];
  for (const id of routeModules()) {
    if (catalog.has(id)) {
      const read = switchRead(code, id);
      if (!read && !KNOWN_GAPS.has(id)) problems.push(`${id}: a switch, but no route code reads it (moduleOn(env, '${id}') or similar)`);
      if (read && KNOWN_GAPS.has(id)) problems.push(`${id}: now read; remove it from KNOWN_GAPS`);
    } else if (!INFRASTRUCTURE.has(id) && !PER_SPACE.has(id)) {
      problems.push(`${id}: not a module switch. Add it to COMMUNITY_MODULES (adminStore.ts) and run pnpm gen:modules, or explain why it is infrastructure`);
    }
  }
  for (const id of INFRASTRUCTURE) if (catalog.has(id)) problems.push(`${id}: listed as infrastructure but it is a switch`);
  for (const id of KNOWN_GAPS) if (!catalog.has(id)) problems.push(`${id}: in KNOWN_GAPS but not a switch`);
  assert.deepEqual(problems, []);
});

let w, admin, member;
const session = async (role) => {
  const id = crypto.randomUUID();
  await w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role) values (?1, ?2, ?3, ?4, ?5)')
    .bind(id, `${role}.${id.slice(0, 6)}@example.test`, 'Test ' + role, 'h' + id.slice(0, 8), role).run();
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();
  return token;
};
before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  admin = await session('super_admin');
  member = await session('member');
});
after(() => w?.mf.dispose());

test('GET /admin/modules/catalog: Super Admin only; each switch with its group, default and current state', async () => {
  assert.equal((await w.call('/admin/modules/catalog')).status, 401);
  assert.equal((await w.call('/admin/modules/catalog', { token: member })).status, 403);
  const r = await w.call('/admin/modules/catalog', { token: admin });
  assert.equal(r.status, 200);
  assert.equal(r.body.modules.length, MODULE_CATALOG.modules.length);
  assert.ok(r.body.groups.length > 0);
  const by = new Map(r.body.modules.map((m) => [m.id, m]));
  // signin_linking has no row: it reads as its default (on).
  assert.deepEqual([by.get('signin_apple').on, by.get('signin_linking').on, by.get('signin_linking').set], [false, true, false]);
  for (const m of r.body.modules) assert.equal(typeof m.label, 'string');

  // Switched with the same route the community app uses; the catalog follows.
  assert.equal((await w.call('/admin/modules/signin_linking', { method: 'POST', token: admin, body: { on: false } })).status, 200);
  const after = new Map((await w.call('/admin/modules/catalog', { token: admin })).body.modules.map((m) => [m.id, m]));
  assert.deepEqual([after.get('signin_linking').on, after.get('signin_linking').set], [false, true]);
  const pub = (await w.call('/modules')).body;
  assert.deepEqual(pub.find((m) => m.id === 'signin_linking'), { id: 'signin_linking', enabled: false });
});

test('catalog levels: codes, parents, core areas; a feature is effective only while its parent is on; connectors say what needs setup', async () => {
  const r = (await w.call('/admin/modules/catalog', { token: admin })).body;
  assert.deepEqual(r.levels, ['core', 'module', 'feature', 'connector', 'app', 'lab']);
  assert.ok(r.core.some((c) => c.id === 'core_signin' && c.code === 'K-SIGNIN'));
  const by = (body) => new Map(body.modules.map((m) => [m.id, m]));
  let m = by(r);
  assert.deepEqual([m.get('chat_photos').level, m.get('chat_photos').parent, m.get('chat_photos').code], ['feature', 'messages', 'F-CHAT-PHOTOS']);
  // No Turnstile keys in this test Worker: it needs setup. Apple isn't set up either.
  assert.equal(m.get('turnstile').needsSetup, true);
  assert.equal(m.get('signin_apple').needsSetup, true);
  assert.equal(m.get('messages').needsSetup, false);
  // chat_photos switched on, but Messages off: not effective.
  await w.call('/admin/modules/chat_photos', { method: 'POST', token: admin, body: { on: true } });
  await w.call('/admin/modules/messages', { method: 'POST', token: admin, body: { on: false } });
  m = by((await w.call('/admin/modules/catalog', { token: admin })).body);
  assert.deepEqual([m.get('chat_photos').on, m.get('chat_photos').effective], [true, false]);
  await w.call('/admin/modules/messages', { method: 'POST', token: admin, body: { on: true } });
  m = by((await w.call('/admin/modules/catalog', { token: admin })).body);
  assert.equal(m.get('chat_photos').effective, true);
  // A feature under a core area follows only its own switch.
  assert.equal(m.get('signin_linking').effective, m.get('signin_linking').on);
});

test('GET /admin/modules/changes: switch changes newest first, who made them, and an undo is just another change', async () => {
  assert.equal((await w.call('/admin/modules/changes', { token: member })).status, 403);
  await w.call('/admin/modules/polls', { method: 'POST', token: admin, body: { on: false } });
  await w.call('/admin/modules/polls', { method: 'POST', token: admin, body: { on: true } }); // the undo
  // An older row written before structured audit: read from its summary.
  await w.db.prepare("insert into audit_log (actor_id, area, action, detail, summary, at) values (null, 'module', 'edit', '{}', 'Turned off live', '2026-01-01T00:00:00.000Z')").run();
  // Not a switch change: skipped.
  await w.db.prepare("insert into audit_log (actor_id, area, action, detail, summary) values (null, 'module', 'edit', '{}', 'Changed who can use Events')").run();
  const r = await w.call('/admin/modules/changes', { token: admin });
  assert.equal(r.status, 200);
  const polls = r.body.filter((c) => c.module === 'polls');
  assert.deepEqual(polls.map((c) => c.on), [true, false], 'newest first');
  assert.equal(typeof polls[0].actor.name, 'string');
  assert.ok(r.body.some((c) => c.module === 'live' && c.on === false && c.actor === null));
  assert.ok(r.body.every((c) => typeof c.module === 'string' && typeof c.on === 'boolean'));
  const row = await w.db.prepare("select before, after from audit_log where area = 'module' and summary = 'Turned off polls'").first();
  assert.deepEqual([JSON.parse(row.before), JSON.parse(row.after)], [{ module: 'polls', on: true }, { module: 'polls', on: false }]);
});
