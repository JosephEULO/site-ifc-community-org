// Member themes (THEMES-001; migrations/0085_member_themes.sql, src/modules/memberThemes.js). Switch member_themes, off to
// start. While on, each member saves and reads back their own theme; unknown themes are refused. Made-up people only.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { THEME_IDS } from '../src/themeIds.generated.js';

let w;
let n = 0;
async function person(role = 'member') {
  const id = crypto.randomUUID();
  const token = 'tok-th' + String(++n).padStart(4, '0') + 't'.repeat(40);
  await w.db.batch([
    w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, ?5, '')")
      .bind(id, `th${n}@example.test`, `Theming ${n}`, `thperson${n}`, role),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return { id, token };
}
const get = (who, path) => w.call(path, { token: who?.token });
const put = (who, path, body = {}) => w.call(path, { method: 'PUT', token: who?.token, body });
const switchTo = (on) => w.db.prepare("insert or replace into community_modules (id, enabled) values ('member_themes', ?1)").bind(on ? 1 : 0).run();
const palette = async (who) => (await w.db.prepare('select palette from account_settings where profile_id = ?1').bind(who.id).first())?.palette ?? null;

let boss; let ann; let ben;
before(async () => {
  w = await startWorker();
  boss = await person('super_admin');
  ann = await person();
  ben = await person();
});
after(async () => { await w?.mf.dispose(); });

test('the migration seeds the switch off, and the ten themes are known', async () => {
  assert.equal((await w.db.prepare("select enabled from community_modules where id = 'member_themes'").first()).enabled, 0);
  assert.deepEqual([...THEME_IDS], ['golden_hour', 'noir', 'technicolor', 'blue_hour', 'darkroom', 'neon_night', 'script_paper', 'daylight', 'matinee', 'location_scout']);
});

test('off: 404 module_off for members and the Super Admin, and nothing is saved', async () => {
  for (const who of [ann, boss]) {
    const r = await get(who, '/me/theme');
    assert.equal(r.status, 404); assert.equal(r.body.error, 'module_off');
    const p = await put(who, '/me/theme', { theme: 'noir' });
    assert.equal(p.status, 404); assert.equal(p.body.error, 'module_off');
  }
  assert.equal(await palette(ann), null);
});

test('on: each member saves and reads back their own theme; signed-out callers are refused', async () => {
  await switchTo(true);
  assert.equal((await get(null, '/me/theme')).status, 401);
  assert.equal((await put(null, '/me/theme', { theme: 'noir' })).status, 401);
  assert.deepEqual({ ...(await get(ann, '/me/theme')).body }, { theme: null, themes: [...THEME_IDS] });
  const saved = await put(ann, '/me/theme', { theme: 'matinee' });
  assert.equal(saved.status, 200); assert.equal(saved.body.theme, 'matinee');
  assert.equal((await get(ann, '/me/theme')).body.theme, 'matinee');
  assert.equal(await palette(ann), 'matinee');
  // Another member's choice is their own.
  assert.equal((await get(ben, '/me/theme')).body.theme, null);
  await put(ben, '/me/theme', { theme: 'location_scout' });
  assert.equal((await get(ann, '/me/theme')).body.theme, 'matinee');
  assert.equal((await get(ben, '/me/theme')).body.theme, 'location_scout');
  // Back to "not chosen".
  assert.equal((await put(ann, '/me/theme', { theme: null })).status, 200);
  assert.equal((await get(ann, '/me/theme')).body.theme, null);
});

test('on: unknown or malformed themes are refused and change nothing', async () => {
  await put(ann, '/me/theme', { theme: 'noir' });
  for (const body of [{ theme: 'sepia' }, { theme: 'NOIR' }, { theme: 3 }, { theme: ['noir'] }, {}, { palette: 'noir' }]) {
    const r = await put(ann, '/me/theme', body);
    assert.equal(r.status, 400, JSON.stringify(body));
  }
  assert.equal(await palette(ann), 'noir');
});

test('a saved theme that has since been dropped reads as not chosen', async () => {
  await w.db.prepare("update account_settings set palette = 'sepia_dream' where profile_id = ?1").bind(ann.id).run();
  assert.equal((await get(ann, '/me/theme')).body.theme, null);
});

test('switched off again: the routes close, and the saved choice is kept for when it comes back', async () => {
  await put(ben, '/me/theme', { theme: 'technicolor' });
  await switchTo(false);
  assert.equal((await get(ben, '/me/theme')).status, 404);
  assert.equal(await palette(ben), 'technicolor');
  await switchTo(true);
  assert.equal((await get(ben, '/me/theme')).body.theme, 'technicolor');
});
