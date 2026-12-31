// Every switch a migration numbered 0053 or later seeds off, on a database without its row (the Worker deployed before the migration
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
import { invitationCardRoutes } from '../src/modules/invitationCard.js';
import { signupCardEditRoutes } from '../src/modules/signupCardEdit.js';
import { emailSendControlRoutes } from '../src/modules/emailSendControls.js';
import { emailSentCopyRoutes } from '../src/modules/emailSentCopy.js';
import { memberActionRoutes } from '../src/modules/memberActions.js';
import { memberThemeRoutes } from '../src/modules/memberThemes.js';
import { teenRoutes } from '../src/modules/teen.js';
import { memberActivityPageRoutes } from '../src/modules/memberActivityPage.js';
import { auditionRoutes } from '../src/modules/auditions.js';
import { teenPlaceRoutes } from '../src/modules/teenPlaces.js';
import { feedbackCardRoutes } from '../src/modules/feedbackCard.js';
import { newsletterSubscriberRoutes } from '../src/modules/newsletterSubscribers.js';
import { messengerCallRoutes } from '../src/modules/messengerCalls.js';
import { memberLevelRoutes } from '../src/modules/memberLevels.js';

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

test('every switch a migration from 0053 on seeds off is in SEEDED_OFF (a new migration must add its switch there)', async () => {
  const { readdirSync, readFileSync } = await import('node:fs');
  const { root } = await import('./helpers.mjs');
  const seeded = new Map();
  for (const f of readdirSync(root + 'migrations').filter((f) => /^\d{4}_/.test(f) && Number(f.slice(0, 4)) >= 53)) {
    // Any spelling of a row seeded off: insert [or ignore|or replace] into community_modules (id, enabled[, ...]) values ('x', 0...
    const sql = readFileSync(root + 'migrations/' + f, 'utf8');
    for (const m of sql.matchAll(/insert\s+(?:or\s+\w+\s+)?into\s+community_modules\s*\(\s*id\s*,\s*enabled\b[^)]*\)\s*values\s*((?:\(\s*'[a-z_0-9]+'\s*,\s*\d[^)]*\)\s*,?\s*)+)/gi)) {
      for (const v of m[1].matchAll(/\(\s*'([a-z_0-9]+)'\s*,\s*(\d)/g)) if (v[2] === '0') seeded.set(v[1], f);
    }
  }
  assert.ok(seeded.size >= 13, `${seeded.size} switches found`);
  const missing = [...seeded].filter(([id]) => !SEEDED_OFF.has(id)).map(([id, f]) => `${id} (${f})`);
  assert.deepEqual(missing, [], 'add these to SEEDED_OFF in src/moduleGate.js');
  // And nothing in SEEDED_OFF that no migration seeds off.
  assert.deepEqual([...SEEDED_OFF].filter((id) => !seeded.has(id)), []);
});

test('no switch row: every route of those modules is 404 module_off, for the Super Admin too', async () => {
  const routes = [...conductRoutes, ...feedbackRoutes, ...builderRoutes, ...betaPointsRoutes, ...collectivePlusRoutes, ...tourRoutes,
    ...hibernationRoutes, ...frontDoorRoutes, ...emailTrackingRoutes, ...invitationCardRoutes, ...emailSendControlRoutes, ...emailSentCopyRoutes, ...signupCardEditRoutes, ...auditionRoutes, ...teenRoutes, ...teenPlaceRoutes, ...feedbackCardRoutes, ...memberActionRoutes, ...memberThemeRoutes, ...memberActivityPageRoutes, ...newsletterSubscriberRoutes, ...messengerCallRoutes, ...memberLevelRoutes, ...betaRewardsRoutes].filter((r) => SEEDED_OFF.has(r.module));
  assert.ok(routes.length >= 30, `${routes.length} routes`);
  for (const r of routes) {
    const path = r.path.replace(/:[a-z_]+/g, UUID); // as the router reads a parameter
    const res = await w.call(path, { method: r.method, token, ...(r.method === 'GET' ? {} : { body: {} }) });
    assert.equal(res.status, 404, `${r.method} ${r.path}`);
    assert.equal(res.body.error, 'module_off', `${r.method} ${r.path}`);
  }
});

test('once the row exists (even off) the module’s own rules apply again, from the very next request', async () => {
  // Missing: closed (and not remembered), then the migration seeds the row: the next request sees it.
  assert.equal((await w.call('/tour/me', { token })).status, 404);
  await w.db.prepare("insert into community_modules (id, enabled) values ('guided_tour', 0)").run();
  // The tour's own reads answer as before (the app reads them while the tour is off).
  assert.equal((await w.call('/tour/me', { token })).status, 200);
  assert.equal((await w.call('/tour/me', { token })).status, 200, 'remembered: the same answer without reading the row again');
});

test('admin_card_v2 before migration 0064 (no row): the new invitation routes are 404, and the Onboarding list still works', async () => {
  await w.db.prepare("insert or replace into community_modules (id, enabled) values ('onboarding', 1)").run();
  await w.db.prepare("delete from community_modules where id = 'admin_card_v2'").run();
  for (const path of ['/admin/onboarding/archive', '/admin/onboarding/resend', '/admin/onboarding/bulk-invite']) {
    const res = await w.call(path, { method: 'POST', token, body: { signupId: UUID, email: '1', signupIds: [UUID] } });
    assert.deepEqual([res.status, res.body.error], [404, 'module_off'], path);
  }
  const list = await w.call('/admin/onboarding', { token });
  assert.equal(list.status, 200);
  assert.ok(Array.isArray(list.body.cards));
  for (const c of list.body.cards) for (const k of ['archived_at', 'referral', 'source']) assert.equal(k in c, false, k);
});
