// Every switch migrations 0053 and later seed off, on a database without its row (the Worker deployed before the migration
// ran): each of these modules' routes answers 404 module_off, for the Super Admin too, and never reaches a handler that
// would read a table or column the migration has not made yet (moduleGate.js SEEDED_OFF). Made-up people only.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { SEEDED_OFF } from '../src/moduleGate.js';
import { conductRoutes } from '../src/modules/conduct.js';
import { feedbackRoutes } from '../src/modules/feedback.js';
import { builderRoutes } from '../src/modules/builder.js';
import { betaPointsRoutes } from '../src/modules/betaPoints.js';
import { collectivePlusRoutes } from '../src/modules/collectivePlus.js';
import { tourRoutes } from '../src/modules/tour.js';
import { hibernationRoutes } from '../src/modules/hibernation.js';
import { frontDoorRoutes } from '../src/modules/frontDoorV2.js';
import { emailTrackingRoutes } from '../src/modules/emailTracking.js';
import { betaRewardsRoutes } from '../src/modules/betaRewards.js';

const UUID = '00000000-0000-4000-8000-000000000001';
let w; let token;

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  const id = crypto.randomUUID();
  token = 'premig' + crypto.randomUUID().replace(/-/g, '') + 'm'.repeat(12);
  await w.db.batch([
    w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location, created_at) values (?1, 'boss.premig@example.test', 'Rae Okafor', 'premigboss', 'super_admin', '', ?2)").bind(id, new Date().toISOString()),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
    ...[...SEEDED_OFF].map((m) => w.db.prepare('delete from community_modules where id = ?1').bind(m)),
  ]);
});
after(async () => { await w?.mf.dispose(); });

test('every switch migrations 0053 and later add is seeded off by its migration', async () => {
  const { readdirSync, readFileSync } = await import('node:fs');
  const { root } = await import('./helpers.mjs');
  const seeded = new Set();
  for (const f of readdirSync(root + 'migrations').filter((f) => /^(005[3-9]|00[6-9]\d|0[1-9]\d\d)_/.test(f))) {
    for (const m of readFileSync(root + 'migrations/' + f, 'utf8').matchAll(/community_modules \(id, enabled\) values \('([a-z_0-9]+)', 0\)/g)) seeded.add(m[1]);
  }
  assert.deepEqual([...seeded].sort(), [...SEEDED_OFF].sort());
});

test('no switch row: every route of those modules is 404 module_off, for the Super Admin too', async () => {
  const routes = [...conductRoutes, ...feedbackRoutes, ...builderRoutes, ...betaPointsRoutes, ...collectivePlusRoutes, ...tourRoutes,
    ...hibernationRoutes, ...frontDoorRoutes, ...emailTrackingRoutes, ...betaRewardsRoutes].filter((r) => SEEDED_OFF.has(r.module));
  assert.ok(routes.length >= 30, `${routes.length} routes`);
  for (const r of routes) {
    const path = r.path.replace(/:[a-z_]+/g, UUID); // as the router reads a parameter
    const res = await w.call(path, { method: r.method, token, ...(r.method === 'GET' ? {} : { body: {} }) });
    assert.equal(res.status, 404, `${r.method} ${r.path}`);
    assert.equal(res.body.error, 'module_off', `${r.method} ${r.path}`);
  }
});

test('once the row exists (even off) the module’s own rules apply again', async () => {
  await w.db.prepare("insert into community_modules (id, enabled) values ('guided_tour', 0)").run();
  // The tour's own reads answer as before (the app reads them while the tour is off).
  assert.equal((await w.call('/tour/me', { token })).status, 200);
  await w.db.prepare("delete from community_modules where id = 'guided_tour'").run();
  assert.equal((await w.call('/tour/me', { token })).status, 404);
});
