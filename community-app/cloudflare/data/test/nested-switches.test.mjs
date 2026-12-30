// Nested switches (Dec 13, 2026, the owner: "parent-off really turns the children off"). A feature folds under the module
// it belongs to (the catalog's `gate`). While that module is off the feature counts as off everywhere on the data service,
// but its own row is never touched, so switching the module back on brings back exactly what was set before.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { MODULE_CATALOG } from '../src/moduleCatalog.js';
import { isKitModule } from '../src/entitlements.js';
import { gateOf, gateOpen, moduleOn } from '../src/modules.js';
import { chatPhotosOn, deleteForMeOn } from '../src/modules/chat.js';
import { engagementOn } from '../src/modules/engagement.js';
import { serviceModuleOn } from '../src/modules/services.js';

/** A stand-in D1 holding only community_modules rows, for the switch readers. */
const fakeEnv = (rows, extra = {}) => {
  const read = (id) => (id in rows ? { enabled: rows[id] ? 1 : 0 } : null);
  return {
    ...extra,
    DB: {
      prepare: (sql) => {
        const literal = /where id = '([a-z_]+)'/.exec(sql)?.[1];
        return { bind: (id) => ({ first: async () => read(id) }), first: async () => read(literal) };
      },
    },
  };
};

test('gates come from the catalog: one level deep for existing switches, never a core area or a menu group', () => {
  const ids = new Set(MODULE_CATALOG.modules.map((m) => m.id));
  for (const m of MODULE_CATALOG.modules) {
    if (!m.gate) continue;
    assert.ok(ids.has(m.gate), `${m.id}: gate ${m.gate} is a switch`);
    assert.equal(m.gate, m.parent, `${m.id}: the gate is the parent`);
    // Existing switches' gates are one level deep (gateOpen reads one level). A kit module that names a parent keeps it
    // (SWITCH-CHAIN-001), so a gate may itself be gated when a kit module is involved; kitModuleOn walks that chain.
    if (!isKitModule(m.id) && !isKitModule(m.gate)) assert.equal(gateOf(m.gate), null, `${m.gate}: gates are one level deep`);
    assert.ok(!m.gate.startsWith('core_') && !m.gate.startsWith('group_'), m.id);
  }
  assert.equal(gateOf('chat_photos'), 'messages');
  assert.equal(gateOf('newsletter_signup'), 'newsletter');
  assert.equal(gateOf('comment_reactions'), null, 'under a core area: no gate');
  assert.equal(gateOf('messages'), null);
});

test('readers: parent off turns the child off; parent back on restores it; the child row is not read differently', async () => {
  // A gate with no row reads as the app reads it: on unless the module starts off.
  assert.equal(await gateOpen(fakeEnv({}), 'chat_photos'), true, 'messages starts on');
  assert.equal(await gateOpen(fakeEnv({}), 'newsletter_signup'), false, 'newsletter starts off');
  assert.equal(await gateOpen(fakeEnv({}), 'messages'), true, 'no gate');

  const rows = { chat_photos: true, delete_notifications_messages: true, member_location: true, messages: true, members: true };
  assert.deepEqual([await chatPhotosOn(fakeEnv(rows)), await deleteForMeOn(fakeEnv(rows)), await moduleOn(fakeEnv(rows), 'member_location')], [true, true, true]);
  rows.messages = false; rows.members = false;
  assert.deepEqual([await chatPhotosOn(fakeEnv(rows)), await deleteForMeOn(fakeEnv(rows)), await moduleOn(fakeEnv(rows), 'member_location')], [false, false, false]);
  rows.messages = true; rows.members = true;
  assert.deepEqual([await chatPhotosOn(fakeEnv(rows)), await deleteForMeOn(fakeEnv(rows)), await moduleOn(fakeEnv(rows), 'member_location')], [true, true, true]);
  // A child switched off stays off with its parent on.
  rows.chat_photos = false;
  assert.equal(await chatPhotosOn(fakeEnv(rows)), false);

  // Engagement Tracker folds under Events.
  assert.equal(await engagementOn(fakeEnv({ engagement_tracker: true, events: false })), false);
  assert.equal(await engagementOn(fakeEnv({ engagement_tracker: true, events: true })), true);
  // A connector: Cloudflare Realtime folds under Live rooms (keys set, switch on).
  const keys = { CLOUDFLARE_REALTIME_APP_ID: 'app', CLOUDFLARE_REALTIME_APP_SECRET: 'secret' };
  const realtime = async (live) => serviceModuleOn(fakeEnv({ realtime_video: true, live }, keys), 'realtime_video');
  assert.deepEqual([await realtime(true), await realtime(false), await realtime(true)], [true, false, true], 'Live off: Realtime off');
});

let w; let n = 0; let admin; let ana;
async function person(role = 'member') {
  const id = crypto.randomUUID();
  const token = 'tok-ns' + String(++n).padStart(4, '0') + 'b'.repeat(40);
  await w.db.batch([
    w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, ?5, '')")
      .bind(id, `ns${n}@example.test`, 'Test person ' + n, 'ns' + n, role),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return { id, token };
}
const setSwitch = (id, on) => w.call(`/admin/modules/${id}`, { method: 'POST', token: admin.token, body: { on } });
const row = async (id) => (await w.db.prepare('select enabled from community_modules where id = ?1').bind(id).first())?.enabled ?? null;
const catalog = async () => new Map((await w.call('/admin/modules/catalog', { token: admin.token })).body.modules.map((m) => [m.id, m]));

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  admin = await person('super_admin');
  ana = await person();
});
after(() => w?.mf.dispose());

test('API: Members off closes Member location for members; back on restores it; the child switch is untouched', async () => {
  assert.equal((await setSwitch('member_location', true)).status, 200);
  const before = await row('member_location');
  assert.equal((await w.call(`/places/${ana.id}`, { token: ana.token })).status, 200);

  assert.equal((await setSwitch('members', false)).status, 200);
  const off = await w.call(`/places/${ana.id}`, { token: ana.token });
  assert.equal(off.status, 404);
  assert.equal(off.body.error, 'module_off');
  assert.equal((await w.call('/places/needed', { token: ana.token })).status, 404);
  assert.equal(await row('member_location'), before, 'child row unchanged while the parent is off');
  let m = await catalog();
  assert.deepEqual([m.get('member_location').on, m.get('member_location').effective], [true, false]);
  // The team still gets through, as with every module switch.
  assert.equal((await w.call(`/places/${ana.id}`, { token: admin.token })).status, 200);

  assert.equal((await setSwitch('members', true)).status, 200);
  assert.equal((await w.call(`/places/${ana.id}`, { token: ana.token })).status, 200);
  assert.equal(await row('member_location'), before, 'child row unchanged after');
  m = await catalog();
  assert.deepEqual([m.get('member_location').on, m.get('member_location').effective], [true, true]);
});

test('API: a child switched off stays off when its parent comes back on', async () => {
  await setSwitch('member_location', false);
  await setSwitch('members', false);
  await setSwitch('members', true);
  assert.equal(await row('member_location'), 0);
  assert.equal((await catalog()).get('member_location').effective, false);
  await setSwitch('member_location', true);
});

test('API: Events off turns the Engagement Tracker off even though its own switch is on', async () => {
  await setSwitch('engagement_tracker', true);
  assert.equal((await w.call('/engagement/me', { token: ana.token })).status, 200);
  await setSwitch('events', false);
  assert.equal((await w.call('/engagement/me', { token: ana.token })).status, 404);
  assert.equal(await row('engagement_tracker'), 1);
  await setSwitch('events', true);
  assert.equal((await w.call('/engagement/me', { token: ana.token })).status, 200);
  assert.equal(await row('engagement_tracker'), 1);
});
