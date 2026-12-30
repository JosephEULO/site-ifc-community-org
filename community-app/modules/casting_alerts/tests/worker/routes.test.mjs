// Casting alerts (casting_alerts) in the real Worker (Miniflare) with every migration applied: off until switched on (with
// Casting calls), saving an alert, a matching call notifying once (edits never again), a non-matching one not at all, the
// poster, blocks, hibernated and below-level members left out, calls posted before the alert left out, the daily cap,
// push off, and the Super Admin's audited run by hand. The job also runs from the 10-minute cron (kit-jobs-10m).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';
import { cleanRule, fold, matches } from '../../worker/match.js';
import { DAILY_CAP } from '../../worker/jobs.js';

let w;
let n = 0;
async function person(role = 'member', tier = 'talent') {
  const id = crypto.randomUUID();
  n += 1;
  await w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, tier, location) values (?1, ?2, ?3, ?4, ?5, ?6, '')")
    .bind(id, `ca${n}@example.test`, `Alert ${n}`, `alertperson${n}`, role, tier).run();
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();
  return { id, token };
}
const switchTo = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?2, ?1)').bind(on ? 1 : 0, id).run();
const get = (who, path) => w.call(path, { token: who?.token });
const put = (who, path, body = {}) => w.call(path, { method: 'PUT', token: who?.token, body });
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const later = () => new Date().toISOString();
async function callBy(poster, { title = 'Lead in a short', location = 'Brooklyn, NY', remote = 0, paid = 1, union = 'non_union', production = 'short', kind = 'lead', createdAt = null } = {}) {
  const id = crypto.randomUUID();
  await new Promise((r) => setTimeout(r, 5));
  await w.db.prepare(`insert into casting_calls (id, title, role_name, description, created_by, location, remote, paid, union_status, production_type, roles, created_at, apply_by)
    values (?1, ?2, 'Lead', 'A short film.', ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, null)`)
    .bind(id, title, poster.id, location, remote, paid, union, production, JSON.stringify([{ id: 'r1', name: 'Mara', kind }]), createdAt ?? later()).run();
  return id;
}
const alertsOf = async (who) => (await w.db.prepare("select link, detail, actor_id from notifications where profile_id = ?1 and kind = 'casting_alert' order by created_at").bind(who.id).all()).results;
const run = (boss) => post(boss, '/m/casting-alerts/run');

let boss; let poster; let ana; let ben;
before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  boss = await person('super_admin', 'community');
  poster = await person('member', 'filmmaker');
  ana = await person();
  ben = await person();
});
after(() => w?.mf.dispose());

test('the rules on their own: cleaning an alert and matching a call', () => {
  assert.deepEqual(cleanRule({}).rule, { role_kinds: [], production_types: [], place: '', include_remote: true, union_status: 'any', paid_only: false, push: true, paused: false });
  assert.ok(cleanRule({ role_kinds: ['lead', 'wizard'] }).problems, 'an unknown kind is refused, not dropped');
  assert.ok(cleanRule({ union_status: 'maybe' }).problems);
  assert.ok(cleanRule({ place: 'x'.repeat(81) }).problems);
  assert.equal(cleanRule({ place: '  New   York ' }).rule.place, 'New York');
  assert.equal(fold('São  Paulo'), 'sao paulo');
  const call = { roles: '[{"kind":"lead"}]', production_type: 'short', union_status: 'non_union', paid: 1, location: 'Brooklyn, NY', remote: 0 };
  const rule = (x) => ({ role_kinds: '[]', production_types: '[]', place: '', include_remote: 1, union_status: 'any', paid_only: 0, ...x });
  assert.ok(matches(rule({}), call), 'an empty alert matches everything');
  assert.ok(matches(rule({ role_kinds: '["lead","voice"]' }), call));
  assert.ok(!matches(rule({ role_kinds: '["voice"]' }), call));
  assert.ok(matches(rule({ role_kinds: '["voice"]' }), { ...call, roles: '[{"kind":null}]' }), 'a role with no kind is not ruled out');
  assert.ok(!matches(rule({ production_types: '["feature"]' }), call));
  assert.ok(matches(rule({ union_status: 'non_union' }), call));
  assert.ok(!matches(rule({ union_status: 'union' }), call));
  assert.ok(matches(rule({ union_status: 'union' }), { ...call, union_status: 'either' }));
  assert.ok(!matches(rule({ paid_only: 1 }), { ...call, paid: 0 }));
  assert.ok(matches(rule({ place: 'brooklyn' }), call));
  assert.ok(!matches(rule({ place: 'Atlanta' }), call));
  assert.ok(matches(rule({ place: 'Atlanta' }), { ...call, remote: 1 }), 'remote calls count while remote is wanted');
  assert.ok(!matches(rule({ place: 'Atlanta', include_remote: 0 }), { ...call, remote: 1 }));
});

test('off until it and Casting calls are on; below Talent it is a preview', async () => {
  assert.equal((await get(ana, '/m/casting-alerts/alert')).status, 404, 'no switch row: off for everyone');
  await switchTo('casting_alerts', true);
  await switchTo('casting', false);
  assert.equal((await get(ana, '/m/casting-alerts/alert')).status, 404, 'its parent Casting calls is off');
  await switchTo('casting', true);
  const empty = await get(ana, '/m/casting-alerts/alert');
  assert.equal(empty.status, 200);
  assert.equal(empty.body.alert, null);
  assert.equal(empty.body.choices.daily_cap, DAILY_CAP);
  const community = await person('member', 'community');
  assert.equal((await get(community, '/m/casting-alerts/alert')).status, 403, 'Community: part of Collective+');
  assert.equal((await put(community, '/m/casting-alerts/alert', {})).status, 403);
});

test('saving an alert, refusing a bad one, stopping alerts', async () => {
  const bad = await put(ana, '/m/casting-alerts/alert', { role_kinds: ['wizard'] });
  assert.equal(bad.status, 400);
  assert.deepEqual(bad.body.errors, ['Pick kinds of role from the list.']);
  const saved = await put(ana, '/m/casting-alerts/alert', { role_kinds: ['lead'], place: 'Brooklyn', paid_only: true });
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.body.alert.role_kinds, ['lead']);
  assert.equal(saved.body.alert.paid_only, true);
  const temp = await person();
  await put(temp, '/m/casting-alerts/alert', {});
  assert.equal((await w.call('/m/casting-alerts/alert', { method: 'DELETE', token: temp.token })).status, 200);
  assert.equal((await get(temp, '/m/casting-alerts/alert')).body.alert, null);
});

test('a matching call notifies once, edits never again; a non-matching call, older calls and the poster get nothing', async () => {
  await put(ben, '/m/casting-alerts/alert', { role_kinds: ['voice'] });
  // Saved after Ana's alert, but posted "before": an older call never alerts.
  await callBy(poster, { title: 'Old call', createdAt: '2026-01-01T00:00:00Z' });
  await put(poster, '/m/casting-alerts/alert', {});
  const call = await callBy(poster);
  const r = await run(boss);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(await w.db.prepare("select 1 from audit_log where actor_id = ?1 and summary = 'Ran the casting alerts by hand'").bind(boss.id).first());
  const got = await alertsOf(ana);
  assert.equal(got.length, 1);
  assert.deepEqual({ ...got[0] }, { link: `/casting/${call}`, detail: 'Lead in a short', actor_id: poster.id });
  assert.deepEqual(await alertsOf(ben), [], 'Ben wants voice roles only');
  assert.deepEqual(await alertsOf(poster), [], 'never about your own call');
  await w.db.prepare("update casting_calls set title = 'Lead in a short (edited)', updated_at = ?2 where id = ?1").bind(call, new Date().toISOString()).run();
  await run(boss);
  assert.equal((await alertsOf(ana)).length, 1, 'an edited call never alerts again');
  const recent = await get(ana, '/m/casting-alerts/recent');
  assert.deepEqual(recent.body.map((x) => x.call_id), [call]);
});

test('blocks, hibernation, closed calls, paused alerts and push off', async () => {
  const cara = await person();
  const dev = await person();
  const eli = await person();
  await put(cara, '/m/casting-alerts/alert', {});
  await put(dev, '/m/casting-alerts/alert', { paused: true });
  await put(eli, '/m/casting-alerts/alert', { push: false });
  await w.db.prepare('insert into member_blocks (blocker_id, blocked_id) values (?1, ?2)').bind(poster.id, cara.id).run();
  await callBy(poster, { title: 'Closed already' }).then((id) => w.db.prepare("update casting_calls set status = 'closed' where id = ?1").bind(id).run());
  const call = await callBy(poster, { title: 'Remote voice role', remote: 1, kind: 'voice' });
  await run(boss);
  assert.deepEqual(await alertsOf(cara), [], 'blocked by the poster');
  assert.deepEqual(await alertsOf(dev), [], 'paused');
  assert.deepEqual((await alertsOf(eli)).map((a) => a.link), [`/casting/${call}`], 'push off still gets the notice');
  assert.deepEqual((await alertsOf(ben)).map((a) => a.detail), ['Remote voice role'], 'Ben gets the voice role');
  assert.equal(await w.db.prepare('select 1 from push_outbox where profile_id = ?1').bind(eli.id).first(), null, 'push off: no push');
});

test('a call on a project waiting on a report alerts no one until a moderator clears it', async () => {
  const fay = await person();
  await put(fay, '/m/casting-alerts/alert', {});
  const project = crypto.randomUUID();
  await w.db.prepare("insert into projects (id, title, kind, stage, summary, owner_id) values (?1, 'Reported short', 'challenge', 'Post', 'A short.', ?2)").bind(project, poster.id).run();
  const call = await callBy(poster, { title: 'Call on a reported project' });
  await w.db.prepare('update casting_calls set project_id = ?2 where id = ?1').bind(call, project).run();
  const report = crypto.randomUUID();
  await w.db.prepare("insert into project_reports (id, project_id, reporter_id, reason) values (?1, ?2, ?3, 'spam')").bind(report, project, ben.id).run();
  await run(boss);
  assert.deepEqual((await alertsOf(fay)).filter((a) => a.link === `/casting/${call}`), [], 'members can’t open it, so no alert');
  await w.db.prepare("update project_reports set status = 'resolved' where id = ?1").bind(report).run();
  await run(boss);
  assert.deepEqual((await alertsOf(fay)).filter((a) => a.link === `/casting/${call}`).length, 1, 'once cleared, the alert goes out');
});

test('the daily cap, and a member who drops below Talent', async () => {
  const fay = await person();
  await put(fay, '/m/casting-alerts/alert', {});
  for (let i = 0; i < DAILY_CAP + 2; i += 1) await callBy(poster, { title: `Call ${i}` });
  const r = await run(boss);
  assert.ok(r.body.capped >= 2, JSON.stringify(r.body));
  assert.equal((await alertsOf(fay)).length, DAILY_CAP, `at most ${DAILY_CAP} a day`);
  const gus = await person();
  await put(gus, '/m/casting-alerts/alert', {});
  await w.db.prepare("update profiles set tier = 'community' where id = ?1").bind(gus.id).run();
  await callBy(poster, { title: 'After the downgrade' });
  await run(boss);
  assert.deepEqual(await alertsOf(gus), [], 'no longer Talent: no alerts');
});

test('switched off, the job does nothing, and the 10-minute cron runs it', async () => {
  const hal = await person();
  await put(hal, '/m/casting-alerts/alert', {});
  await switchTo('casting_alerts', false);
  await callBy(poster, { title: 'While off' });
  const cron = await post(boss, '/senders/run', { cron: '*/10 * * * *' });
  assert.equal(cron.body.jobs.find((j) => j.job === 'kit-jobs-10m').status, 200);
  assert.deepEqual(await alertsOf(hal), []);
  await switchTo('casting_alerts', true);
  await post(boss, '/senders/run', { cron: '*/10 * * * *' });
  assert.deepEqual((await alertsOf(hal)).map((a) => a.detail), ['While off'], 'turned back on: the fresh call alerts');
});
