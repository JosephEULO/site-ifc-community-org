// Teen (13-17) membership, module 04: place rules (switch teen_jurisdiction_rules; migrations/0071_teen_place_rules.sql).
// The code decides no law: a lawyer's rows do, and anything missing or unreviewed means teens can't join from that place.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { placeDecision, checkPlaceEdit, placeCode, parsePlaceCode, reviewOverdue, PLACE_DEFAULTS } from '../src/rules/teenPlaces.js';
import { placeRuleFor } from '../src/modules/teenPlaces.js';

// The rule, on its own ----------------------------------------------------------------------------------------------

const reviewed = (code, extra = {}) => ({
  code, allow_teens: 'allow', min_age: PLACE_DEFAULTS.minAge, guardian_consent_until_age: PLACE_DEFAULTS.guardianConsentUntilAge,
  age_of_majority: PLACE_DEFAULTS.ageOfMajority, covers_regions: 0, extra_steps: null, review_status: 'reviewed', ...extra,
});

test('place codes: country, or country-region; anything else is refused', () => {
  assert.equal(placeCode('us', null), 'US');
  assert.equal(placeCode('US', 'nj'), 'US-NJ');
  assert.equal(placeCode('USA', null), null);
  assert.equal(placeCode('US', 'N J'), null);
  assert.deepEqual(parsePlaceCode('US-NJ'), { country: 'US', region: 'NJ' });
  assert.deepEqual(parsePlaceCode('GB'), { country: 'GB', region: null });
  assert.equal(parsePlaceCode('us'), null);
});

test('fail closed: no row, an unreviewed row, or a blocked place all mean no', () => {
  assert.equal(placeDecision({ country: 'FR', age: 15, rows: {} }).reason, 'no_place_rule');
  assert.equal(placeDecision({ country: 'GB', age: 15, rows: { GB: reviewed('GB', { review_status: 'needs_legal_review', covers_regions: 1 }) } }).reason, 'place_not_reviewed');
  assert.equal(placeDecision({ country: 'GB', age: 15, rows: { GB: reviewed('GB', { allow_teens: 'block', covers_regions: 1 }) } }).reason, 'place_blocked');
  assert.equal(placeDecision({ country: 'GB', age: 15, rows: { GB: reviewed('GB', { allow_teens: 'something', covers_regions: 1 }) } }).reason, 'place_blocked');
  assert.equal(placeDecision({ country: 'GB', age: undefined, rows: { GB: reviewed('GB', { covers_regions: 1 }) } }).reason, 'age_unknown');
  assert.equal(placeDecision({ country: '??', age: 15, rows: {} }).reason, 'place_unknown');
});

test('an allowed place with a minimum of 14 refuses a 13-year-old', () => {
  const rows = { GB: reviewed('GB', { min_age: 14, covers_regions: 1 }) };
  assert.equal(placeDecision({ country: 'GB', age: 13, rows }).reason, 'under_place_minimum');
  const ok = placeDecision({ country: 'GB', age: 14, rows });
  assert.equal(ok.allowed, true);
  assert.equal(ok.needsGuardian, true);
  assert.equal(ok.minor, true);
  // Never under the app's own floor, whatever a row says.
  assert.equal(placeDecision({ country: 'GB', age: 12, rows: { GB: reviewed('GB', { min_age: 10, covers_regions: 1 }) } }).reason, 'under_place_minimum');
});

test('most specific wins; a country row speaks for its regions only when the lawyer says so', () => {
  const country = reviewed('US');
  assert.equal(placeDecision({ country: 'US', region: 'NJ', age: 15, rows: { US: country } }).reason, 'no_place_rule');
  assert.equal(placeDecision({ country: 'US', age: 15, rows: { US: country } }).reason, 'region_needed');
  const covers = reviewed('US', { covers_regions: 1 });
  assert.equal(placeDecision({ country: 'US', region: 'NJ', age: 15, rows: { US: covers } }).allowed, true);
  // A region's own row wins over its country, in both directions.
  assert.equal(placeDecision({ country: 'US', region: 'NJ', age: 15, rows: { US: covers, 'US-NJ': reviewed('US-NJ', { allow_teens: 'block' }) } }).reason, 'place_blocked');
  assert.equal(placeDecision({ country: 'US', region: 'NJ', age: 15, rows: { US: reviewed('US', { allow_teens: 'block' }), 'US-NJ': reviewed('US-NJ') } }).allowed, true);
  // Allow with steps hands the lawyer's steps to the age gate.
  const steps = placeDecision({ country: 'US', region: 'NY', age: 16, rows: { 'US-NY': reviewed('US-NY', { allow_teens: 'allow_with_steps', extra_steps: 'Step text' }) } });
  assert.equal(steps.extraSteps, 'Step text');
});

test('edits are checked; saving without marking reviewed stores needs_legal_review', () => {
  assert.ok(checkPlaceEdit('USA', {}).problems);
  assert.ok(checkPlaceEdit('GB', { min_age: 12 }).problems);
  assert.ok(checkPlaceEdit('GB', { min_age: 14.5 }).problems);
  assert.ok(checkPlaceEdit('GB', { min_age: 16, guardian_consent_until_age: 15 }).problems);
  assert.ok(checkPlaceEdit('GB', { guardian_consent_until_age: 19, age_of_majority: 18 }).problems);
  assert.ok(checkPlaceEdit('GB', { review_status: 'reviewed' }).problems, 'reviewed needs a reviewer');
  assert.ok(checkPlaceEdit('GB', { allow_teens: 'allow_with_steps' }).problems, 'steps need describing');
  assert.ok(checkPlaceEdit('GB', { review_by: 'next June' }).problems);
  const { row } = checkPlaceEdit('GB', { allow_teens: 'allow', covers_regions: true });
  assert.equal(row.review_status, 'needs_legal_review');
  assert.equal(row.covers_regions, 1);
  assert.equal(checkPlaceEdit('US-NJ', { covers_regions: true }).row.covers_regions, 0, 'only a country row covers regions');
  assert.equal(reviewOverdue({ review_by: '2026-01-01' }, '2026-12-19'), true);
  assert.equal(reviewOverdue({ review_by: null }, '2026-12-19'), false);
});

test('no teen age numbers appear in the Worker code outside the rule files', () => {
  const root = fileURLToPath(new URL('../src/', import.meta.url));
  const allowed = new Set(['rules/teenPlaces.js', 'rules/teen.js', 'moduleCatalog.js']);
  const files = [];
  const walk = (dir) => { for (const f of readdirSync(dir)) { const p = join(dir, f); if (statSync(p).isDirectory()) walk(p); else if (p.endsWith('.js')) files.push(p); } };
  walk(root);
  const teenish = /\b(min_age|guardian_consent\w*|guardianConsent\w*|age_of_majority|minAge|ageOfMajority)\b[^;\n]{0,40}\b1[3-9]\b|\b1[3-7]\s*(?:-|to)\s*1[78]\b/;
  // Comments may name the band ("Teen (13-17) membership"); only code counts.
  const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
  const offenders = files.filter((p) => !allowed.has(relative(root, p).split('\\').join('/')) && teenish.test(code(readFileSync(p, 'utf8'))));
  assert.deepEqual(offenders.map((p) => relative(root, p)), []);
});

// In the Worker ------------------------------------------------------------------------------------------------------

let w;
let n = 0;
async function person(role = 'member') {
  const id = crypto.randomUUID();
  const token = 'tok-tp' + String(++n).padStart(4, '0') + 'f'.repeat(40);
  await w.db.batch([
    w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, ?5, '')")
      .bind(id, `place${n}@example.test`, `Place Test ${n}`, `placetester${n}`, role),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return { id, token };
}
const get = (who, path) => w.call(path, { token: who?.token });
const put = (who, path, body) => w.call(path, { method: 'PUT', token: who?.token, body });
const setRow = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?2, ?1)').bind(on ? 1 : 0, id).run();
const env = () => ({ DB: w.db });

let boss; let mod; let adult;
before(async () => {
  w = await startWorker();
  boss = await person('super_admin');
  mod = await person('moderator');
  adult = await person();
});
after(async () => { await w?.mf.dispose(); });

test('the migration seeds the switch off and placeholder rows that are all blocked and unreviewed', async () => {
  assert.equal((await w.db.prepare("select enabled from community_modules where id = 'teen_jurisdiction_rules'").first()).enabled, 0);
  const { results } = await w.db.prepare('select allow_teens, review_status from teen_place_rules').all();
  assert.ok(results.length > 0);
  for (const r of results) assert.deepEqual(r, { allow_teens: 'block', review_status: 'needs_legal_review' });
});

test('only the Super Admin can read or change place rules; the list holds no member data', async () => {
  // A member meets the closed gate (teen_membership is off); a moderator gets past it and is still refused.
  assert.equal((await get(adult, '/admin/teen/places')).status, 404);
  assert.equal((await get(mod, '/admin/teen/places')).status, 403);
  assert.equal((await put(mod, '/admin/teen/places/GB', { allow_teens: 'allow' })).status, 403);
  const list = await get(boss, '/admin/teen/places');
  assert.equal(list.status, 200);
  assert.equal(list.body.on, false);
  assert.equal(list.body.counts.reviewed, 0);
  assert.equal(list.body.counts.needsReview, list.body.counts.total);
  assert.ok(!JSON.stringify(list.body).includes('@example.test'));
});

test('every save is audited with before and after; a bad edit changes nothing', async () => {
  const bad = await put(boss, '/admin/teen/places/GB', { min_age: 9 });
  assert.equal(bad.status, 400);
  assert.match(bad.body.errors.join(' '), /whole number/);
  const saved = await put(boss, '/admin/teen/places/GB', {
    allow_teens: 'allow', min_age: 14, covers_regions: true, review_status: 'reviewed', reviewed_by: 'Outside counsel (test)', review_by: '2027-06-30',
  });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.review_status, 'reviewed');
  assert.ok(saved.body.reviewed_at);
  const audit = await w.db.prepare("select action, before, after, actor_id from audit_log where target_kind = 'teen_place_rule' and target_id = 'GB' order by created_at desc").first();
  assert.equal(audit.actor_id, boss.id);
  assert.equal(audit.action, 'edit');
  assert.equal(JSON.parse(audit.before).review_status, 'needs_legal_review');
  assert.equal(JSON.parse(audit.after).min_age, 14);
  // A new place is an audited create.
  assert.equal((await put(boss, '/admin/teen/places/fr', { allow_teens: 'block' })).status, 200);
  assert.equal((await w.db.prepare("select action from audit_log where target_kind = 'teen_place_rule' and target_id = 'FR'").first()).action, 'create');
});

test('editing a reviewed rule without re-marking it drops it back to needs legal review', async () => {
  const res = await put(boss, '/admin/teen/places/GB', { allow_teens: 'allow', min_age: 15, covers_regions: true });
  assert.equal(res.body.review_status, 'needs_legal_review');
  assert.equal(res.body.reviewed_at, null);
});

test('the read modules 02 and 03 use says no while the switch is off, then follows the reviewed row', async () => {
  await put(boss, '/admin/teen/places/GB', { allow_teens: 'allow', min_age: 14, covers_regions: true, review_status: 'reviewed', reviewed_by: 'Outside counsel (test)' });
  assert.equal((await placeRuleFor(env(), { country: 'GB', age: 15 })).reason, 'place_rules_off');
  await setRow('teen_jurisdiction_rules', true);
  assert.equal((await placeRuleFor(env(), { country: 'GB', age: 15 })).allowed, true);
  assert.equal((await placeRuleFor(env(), { country: 'GB', age: 13 })).reason, 'under_place_minimum');
  assert.equal((await placeRuleFor(env(), { country: 'US', region: 'NJ', age: 15 })).reason, 'place_not_reviewed');
  assert.equal((await placeRuleFor(env(), { country: 'DE', age: 15 })).reason, 'no_place_rule');
  await setRow('teen_jurisdiction_rules', false);
});

test('a reviewed rule that lets teens join clears the place-rule launch blocker, and only that one', async () => {
  const o = await get(boss, '/admin/teen/overview');
  assert.equal(o.status, 200);
  assert.ok(!o.body.blockers.some((b) => /place rule/.test(b)), 'GB is reviewed and allowed');
  assert.ok(o.body.blockers.some((b) => /teen_jurisdiction_rules/.test(b)), 'the switch itself is still off');
  await put(boss, '/admin/teen/places/GB', { allow_teens: 'block', covers_regions: true, review_status: 'reviewed', reviewed_by: 'Outside counsel (test)' });
  const again = await get(boss, '/admin/teen/overview');
  assert.ok(again.body.blockers.some((b) => /place rule/.test(b)), 'a reviewed block does not count');
});

test('a missing switch row closes the routes for everyone, the team too (no 500 before the migration)', async () => {
  await w.db.prepare("delete from community_modules where id = 'teen_jurisdiction_rules'").run();
  assert.equal((await get(boss, '/admin/teen/places')).status, 404);
  assert.equal((await put(boss, '/admin/teen/places/GB', { allow_teens: 'block' })).status, 404);
  assert.equal((await placeRuleFor(env(), { country: 'GB', age: 15 })).reason, 'place_rules_off');
  await setRow('teen_jurisdiction_rules', false);
});

test('while teen_membership is off, the place rules stay closed to members (nested switch)', async () => {
  await setRow('teen_jurisdiction_rules', true);
  assert.equal((await get(adult, '/admin/teen/places')).status, 404);
  await setRow('teen_jurisdiction_rules', false);
});
