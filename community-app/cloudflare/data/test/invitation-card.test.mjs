// The Invitation Management Card redesign on the data service (FRONT-DOOR-003, migration 0064, switch admin_card_v2 off to
// start). B1: the list and the invite answer never carry a card's token or other private columns. B4: Invite, Invite
// again, Copy invite link and Remove write one audit line each (ids and counts only, never an address). Behind the switch:
// Archive, Resend one email, Bulk invite, and the referral and source line. A missing switch row reads as off, and a
// database without migration 0064 (or without the website's signup_source columns) never answers 500.
// Brevo is a fake answered here; nothing leaves the machine.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { cardExtrasV2 } from '../src/modules/onboardingShared.js';

const SITE = 'https://ifc-staging.pages.dev';
const KEYS = { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789', APP_ORIGIN: SITE,
  BREVO_API_KEY: 'xkeysib-test', BREVO_SENDER_EMAIL: 'news@example.test', BREVO_SENDER_NAME: 'Indie Film Collective' };
const calls = [];
let brevoReply = (_b, i) => [201, { messageId: `<msg-${i}@brevo>` }];
const outbound = async (req) => {
  const host = new URL(req.url).hostname;
  let body = null; try { body = JSON.parse(await req.text()); } catch { /* not json */ }
  calls.push({ host, body });
  if (host !== 'api.brevo.com') return new Response('no', { status: 404 });
  const [status, json] = brevoReply(body, calls.filter((c) => c.host === host).length);
  return new Response(JSON.stringify(json), { status, headers: { 'Content-Type': 'application/json' } });
};
const brevoCalls = () => calls.filter((c) => c.host === 'api.brevo.com');

let w; let n = 0;
let admin; let ana;
async function person({ name = 'Test Person', role = 'member', handle } = {}) {
  const id = crypto.randomUUID();
  const token = 'inv' + String(++n).padStart(4, '0') + 'q'.repeat(40);
  const h = handle ?? 'inv' + n;
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role) values (?1, ?2, ?3, ?4, ?5)').bind(id, `${h}@example.test`, name, h, role),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return { id, token, handle: h, name };
}
async function card({ email = `card${++n}@example.test`, status = 'new', code = null, city = 'Newark' } = {}) {
  const id = crypto.randomUUID();
  await w.db.prepare(`insert into onboarding_signups (id, email, first_name, last_name, role, country, city, why_joining, status, referral_code)
    values (?1, ?2, 'Alex', 'Rivera', 'Director', 'United States', ?3, '["cast_or_crew"]', ?4, ?5)`).bind(id, email, city, status, code).run();
  return id;
}
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const list = (who = admin) => w.call('/admin/onboarding', { token: who?.token });
const setSwitch = (on) => w.db.prepare("insert or replace into community_modules (id, enabled) values ('admin_card_v2', ?1)").bind(on ? 1 : 0).run();
// Ten minutes passing, for the per-card send slot (review M2).
const slotFree = (id) => w.db.prepare('update onboarding_signups set send_claimed_at = null where id = ?1').bind(id).run();
const auditOf = async (action) => (await w.db.prepare("select * from audit_log where action = ?1 order by rowid").bind(action).all()).results;
const noAddress = (rows) => { for (const r of rows) assert.doesNotMatch(JSON.stringify(r), /@example\.test/, 'no email address in the audit line'); };

before(async () => {
  w = await startWorker({ bindings: KEYS, outbound });
  admin = await person({ name: 'Sam Admin', role: 'super_admin' });
  ana = await person({ name: 'Ana Reyes', handle: 'anareyes' });
  // admin_card_v2 is a feature of Onboarding, which starts off: turn the parent on, as the owner would.
  await w.db.prepare("insert or replace into community_modules (id, enabled) values ('onboarding', 1)").run();
});
after(async () => { await w?.mf.dispose(); });
beforeEach(async () => { calls.length = 0; brevoReply = (_b, i) => [201, { messageId: `<msg-${i}@brevo>` }]; await w.db.prepare('delete from newsletter_daily').run(); });

test('migration 0064: the switch starts off and the card has archived_at', async () => {
  assert.equal((await w.db.prepare("select enabled from community_modules where id = 'admin_card_v2'").first()).enabled, 0);
  const cols = (await w.db.prepare('pragma table_info(onboarding_signups)').all()).results.map((c) => c.name);
  assert.ok(cols.includes('archived_at'));
});

test('B1: the list never carries the token, its expiry, the inviter, the raw code, the profile id or the update time', async () => {
  const id = await card({ code: 'anareyes' });
  await w.db.prepare("update onboarding_signups set invite_token = ?2, invite_expires_at = '2099-01-01', invited_by = ?3 where id = ?1").bind(id, 'f'.repeat(64), admin.id).run();
  const r = await list();
  assert.equal(r.status, 200);
  assert.ok(r.body.cards.length > 0);
  for (const c of r.body.cards) for (const k of ['invite_token', 'invite_expires_at', 'invited_by', 'referral_code', 'profile_id', 'updated_at']) assert.equal(k in c, false, k);
  assert.doesNotMatch(r.text, /anareyes/, 'the raw referral code never reaches the browser');
});

test('switch off (and a missing row): the new routes answer 404 module_off, and the list has no v2 fields', async () => {
  const id = await card();
  for (const off of [() => setSwitch(false), () => w.db.prepare("delete from community_modules where id = 'admin_card_v2'").run()]) {
    await off();
    for (const [path, body] of [['/admin/onboarding/archive', { signupId: id }], ['/admin/onboarding/resend', { signupId: id, email: '1' }], ['/admin/onboarding/bulk-invite', { signupIds: [id] }]]) {
      const r = await post(admin, path, body);
      assert.deepEqual([r.status, r.body?.error], [404, 'module_off'], path);
    }
    const l = await list();
    assert.equal(l.status, 200);
    for (const c of l.body.cards) for (const k of ['archived_at', 'referral', 'source']) assert.equal(k in c, false, k);
  }
  // On, but its parent Onboarding off: the same 404, and the list has no v2 fields.
  await setSwitch(true);
  await w.db.prepare("update community_modules set enabled = 0 where id = 'onboarding'").run();
  try {
    assert.equal((await post(admin, '/admin/onboarding/archive', { signupId: id })).status, 404, 'gate off');
    for (const c of (await list()).body.cards) assert.equal('referral' in c, false, 'gate off: no referral');
  } finally {
    await w.db.prepare("update community_modules set enabled = 1 where id = 'onboarding'").run();
  }
  assert.equal(brevoCalls().length, 0, 'nothing sent while off');
  await setSwitch(false);
});

test('B4: invite, invite again, copy link and remove each write one audit line with ids only', async () => {
  const id = await card({ email: 'lee@example.test' });
  assert.equal((await post(admin, '/admin/onboarding/invite', { signupId: id })).status, 200);
  await slotFree(id);
  assert.equal((await post(admin, '/admin/onboarding/invite', { signupId: id })).status, 200);
  assert.equal((await post(admin, '/admin/onboarding/link', { signup: id })).status, 200);
  assert.equal((await post(admin, '/admin/onboarding/remove', { signup: id })).body, true);
  for (const a of ['onboarding.invite', 'onboarding.invite_again', 'onboarding.copy_link', 'onboarding.remove']) {
    const rows = (await auditOf(a)).filter((r) => r.target_id === id);
    assert.equal(rows.length, 1, a);
    assert.equal(rows[0].actor_id, admin.id);
    assert.equal(rows[0].area, 'onboarding');
    assert.equal(rows[0].target_kind, 'onboarding_signup');
    noAddress(rows);
  }
  // A refused invite (Brevo said no) writes nothing.
  const other = await card();
  brevoReply = () => [400, { message: 'bad address' }];
  assert.equal((await post(admin, '/admin/onboarding/invite', { signupId: other })).status, 502);
  assert.equal((await auditOf('onboarding.invite')).filter((r) => r.target_id === other).length, 0);
  // Removing a card that isn't there writes nothing.
  await post(admin, '/admin/onboarding/remove', { signup: crypto.randomUUID() });
  assert.equal((await auditOf('onboarding.remove')).length, 1);
});

test('on: archive and unarchive, Super Admin only, audited, and the list shows archived_at', async () => {
  await setSwitch(true);
  const id = await card();
  assert.equal((await post(null, '/admin/onboarding/archive', { signupId: id })).status, 401);
  assert.equal((await post(ana, '/admin/onboarding/archive', { signupId: id })).status, 403);
  assert.equal((await post(admin, '/admin/onboarding/archive', { signupId: 'nope' })).status, 400);
  assert.equal((await post(admin, '/admin/onboarding/archive', { signupId: crypto.randomUUID() })).status, 404);
  const a = await post(admin, '/admin/onboarding/archive', { signupId: id, archived: true });
  assert.deepEqual([a.status, a.body], [200, { ok: true, archived: true }]);
  assert.ok((await list()).body.cards.find((c) => c.id === id).archived_at);
  const u = await post(admin, '/admin/onboarding/archive', { signupId: id, archived: false });
  assert.deepEqual(u.body, { ok: true, archived: false });
  assert.equal((await list()).body.cards.find((c) => c.id === id).archived_at, null);
  assert.equal((await auditOf('onboarding.archive')).filter((r) => r.target_id === id).length, 1);
  assert.equal((await auditOf('onboarding.unarchive')).filter((r) => r.target_id === id).length, 1);
  await setSwitch(false);
});

test('on: resend sends the invite (email 1) again through the same path, is rate-limited, and refuses emails with no sender', async () => {
  await setSwitch(true);
  const id = await card({ email: 'kai@example.test' });
  assert.equal((await post(ana, '/admin/onboarding/resend', { signupId: id, email: '1' })).status, 403);
  for (const email of ['0', '2', '7', 'A', 'C', 'x']) assert.equal((await post(admin, '/admin/onboarding/resend', { signupId: id, email })).status, 400, email);
  assert.equal(brevoCalls().length, 0);
  // Review M2: only an invited, unarchived card is resent, whatever the screen sends.
  assert.deepEqual(await post(admin, '/admin/onboarding/resend', { signupId: id, email: '1' }).then((x) => [x.status, x.body.code]), [409, 'not_invited']);
  await w.db.prepare("update onboarding_signups set status = 'invited', invite_count = 1 where id = ?1").bind(id).run();
  await w.db.prepare('update onboarding_signups set archived_at = ?2 where id = ?1').bind(id, new Date().toISOString()).run();
  assert.deepEqual(await post(admin, '/admin/onboarding/resend', { signupId: id, email: '1' }).then((x) => [x.status, x.body.code]), [409, 'archived']);
  await w.db.prepare('update onboarding_signups set archived_at = null where id = ?1').bind(id).run();
  assert.equal(brevoCalls().length, 0, 'refusals send nothing');
  const r = await post(admin, '/admin/onboarding/resend', { signupId: id, email: '1' });
  assert.equal(r.status, 200);
  assert.equal(r.body.signup.status, 'invited');
  assert.equal('invite_token' in r.body.signup, false);
  assert.equal(brevoCalls().length, 1);
  assert.deepEqual(brevoCalls()[0].body.to, [{ email: 'kai@example.test', name: 'Alex' }]);
  const again = await post(admin, '/admin/onboarding/resend', { signupId: id, email: '1' });
  assert.deepEqual([again.status, again.body.code], [429, 'rate_limited']);
  assert.equal(brevoCalls().length, 1, 'the rate limit sends nothing');
  // Invite again is under the same slot.
  assert.deepEqual(await post(admin, '/admin/onboarding/invite', { signupId: id, fresh: true }).then((x) => [x.status, x.body.code]), [429, 'rate_limited']);
  assert.equal(brevoCalls().length, 1);
  const rows = (await auditOf('onboarding.resend')).filter((x) => x.target_id === id);
  assert.equal(rows.length, 1);
  assert.equal(JSON.parse(rows[0].detail).series, '1');
  assert.equal((await auditOf('onboarding.invite')).filter((x) => x.target_id === id).length, 0, 'a resend is its own line');
  noAddress(rows);
  await setSwitch(false);
});

test('on: bulk invite is capped at 20, skips joined and archived cards, and writes one audit line with counts', async () => {
  await setSwitch(true);
  const tooMany = Array.from({ length: 21 }, () => crypto.randomUUID());
  const capped = await post(admin, '/admin/onboarding/bulk-invite', { signupIds: tooMany });
  assert.deepEqual([capped.status, capped.body.code], [400, 'too_many']);
  assert.equal((await post(admin, '/admin/onboarding/bulk-invite', { signupIds: [] })).status, 400);
  assert.equal((await post(ana, '/admin/onboarding/bulk-invite', { signupIds: [crypto.randomUUID()] })).status, 403);
  const a = await card(); const b = await card({ status: 'invited' }); const joined = await card({ status: 'joined' }); const arch = await card();
  await post(admin, '/admin/onboarding/archive', { signupId: arch });
  const r = await post(admin, '/admin/onboarding/bulk-invite', { signupIds: [a, b, joined, arch, a] });
  assert.equal(r.status, 200);
  assert.deepEqual({ asked: r.body.asked, sent: r.body.sent, skipped: r.body.skipped.sort() }, { asked: 4, sent: [a, b], skipped: [joined, arch].sort() });
  assert.equal(brevoCalls().length, 2, 'one email per invited card');
  const [line] = await auditOf('onboarding.bulk_invite');
  assert.deepEqual(JSON.parse(line.detail), { asked: 4, sent: 2, failed: 0, skipped: 2, ids: [a, b] });
  noAddress([line]);
  assert.equal((await auditOf('onboarding.invite')).filter((x) => [a, b].includes(x.target_id)).length, 0, 'one line for the whole run');
  await setSwitch(false);
});

test('on: the referral line: referred (short code or long token), not recognised (wrong or revoked), came directly; the source when its columns exist', async () => {
  await setSwitch(true);
  await w.db.prepare("insert into billing_settings (id, referral_links_for) values (1, 'everyone') on conflict (id) do update set referral_links_for = 'everyone'").run();
  const longToken = (await post(ana, '/billing/referral-link')).body.token;
  await w.db.prepare("update referral_links set short_code = 'anareyes' where owner_id = ?1 and revoked_at is null").bind(ana.id).run();
  const ben = await person({ name: 'Ben Ito', handle: 'benito' });
  await post(ben, '/billing/referral-link');
  await w.db.prepare("update referral_links set short_code = 'benito', revoked_at = '2026-12-01T00:00:00Z' where owner_id = ?1").bind(ben.id).run();
  const byShort = await card({ code: 'AnaReyes', city: 'Camden' });
  const byLong = await card({ code: longToken });
  const wrong = await card({ code: 'nobody-here' });
  const revoked = await card({ code: 'benito' });
  const direct = await card();
  const l = await list();
  assert.equal(l.status, 200);
  const of = (id) => l.body.cards.find((c) => c.id === id);
  assert.deepEqual(of(byShort).referral, { status: 'referred', profile: { id: ana.id, handle: 'anareyes', display_name: 'Ana Reyes', avatar: null } });
  assert.equal(of(byLong).referral.profile.id, ana.id);
  assert.deepEqual(of(wrong).referral, { status: 'unrecognised' });
  assert.deepEqual(of(revoked).referral, { status: 'unrecognised' });
  assert.equal(of(direct).referral, null);
  assert.equal(of(direct).source, null, 'no source columns yet: nothing extra, no error');
  assert.doesNotMatch(l.text, new RegExp(longToken), 'never the raw code');
  // The website's columns arrive: the source and campaign show, cleaned; a missing source shows nothing.
  await w.db.prepare('alter table onboarding_signups add column signup_source text').run();
  await w.db.prepare('alter table onboarding_signups add column signup_campaign text').run();
  await w.db.prepare("update onboarding_signups set signup_source = 'Instagram', signup_campaign = 'fall-festival' where id = ?1").bind(byShort).run();
  await w.db.prepare("update onboarding_signups set signup_source = 'festival-qr' where id = ?1").bind(wrong).run();
  await w.db.prepare("update onboarding_signups set signup_source = '<b>bad</b>' where id = ?1").bind(revoked).run();
  const l2 = await list();
  const of2 = (id) => l2.body.cards.find((c) => c.id === id);
  assert.deepEqual(of2(byShort).source, { source: 'instagram', campaign: 'fall-festival' });
  assert.deepEqual(of2(wrong).source, { source: 'festival-qr', campaign: null });
  assert.equal(of2(revoked).source, null);
  assert.equal(of2(direct).source, null);
  for (const c of l2.body.cards) { assert.equal('signup_source' in c, false); assert.equal('signup_campaign' in c, false); }
  await w.db.prepare('alter table onboarding_signups drop column signup_campaign').run();
  await w.db.prepare('alter table onboarding_signups drop column signup_source').run();
  await setSwitch(false);
});

test('the referral and source line costs one read per list load at most, whatever the number of cards and codes', async () => {
  await setSwitch(true);
  let reads = 0;
  const count = (db) => new Proxy(db, { get(t, k) {
    if (k !== 'prepare') return typeof t[k] === 'function' ? t[k].bind(t) : t[k];
    return (sql) => { const s = t.prepare(sql); const wrap = (st) => new Proxy(st, { get(x, m) {
      if (m === 'bind') return (...a) => wrap(x.bind(...a));
      if (['first', 'all', 'run', 'raw'].includes(m)) return (...a) => { reads++; return x[m](...a); };
      return typeof x[m] === 'function' ? x[m].bind(x) : x[m];
    } }); return wrap(s); };
  } });
  const rows = Array.from({ length: 120 }, (_, i) => ({ referral_code: i % 3 ? `code${i}` : null }));
  assert.ok(await cardExtrasV2({ DB: count(w.db) }, rows));
  assert.equal(reads, 1, 'one read for 80 codes');
  reads = 0;
  assert.ok(await cardExtrasV2({ DB: count(w.db) }, rows.map(() => ({ referral_code: null }))));
  assert.equal(reads, 0, 'no codes, no read');
  await setSwitch(false);
});

test('a database without migration 0064: the list answers 200 and nothing answers 500', async () => {
  const id = await card();
  await w.db.prepare("delete from community_modules where id = 'admin_card_v2'").run();
  await w.db.prepare('alter table onboarding_signups drop column archived_at').run();
  await w.db.prepare('alter table onboarding_signups drop column send_claimed_at').run();
  try {
    const l = await list();
    assert.equal(l.status, 200);
    assert.ok(l.body.cards.length > 0);
    for (const [path, body] of [['/admin/onboarding/archive', { signupId: id }], ['/admin/onboarding/resend', { signupId: id, email: '1' }], ['/admin/onboarding/bulk-invite', { signupIds: [id] }]]) {
      assert.equal((await post(admin, path, body)).status, 404, path);
    }
    assert.equal((await post(admin, '/admin/onboarding/invite', { signupId: id })).status, 200, 'the invite still works');
    assert.equal((await post(admin, '/admin/onboarding/link', { signup: id })).status, 200);
    // Switched on by hand before the column exists: refused plainly, never a 500.
    await setSwitch(true);
    assert.equal((await list()).status, 200);
    assert.equal((await post(admin, '/admin/onboarding/archive', { signupId: id })).status, 409);
    assert.equal((await post(admin, '/admin/onboarding/bulk-invite', { signupIds: [id] })).status, 409);
    assert.equal((await post(admin, '/admin/onboarding/resend', { signupId: id, email: '1' })).status, 409);
  } finally {
    await w.db.prepare('alter table onboarding_signups add column archived_at text').run();
    await w.db.prepare('alter table onboarding_signups add column send_claimed_at text').run();
    await setSwitch(false);
  }
});

test('review M2: a double click (or two Super Admins at once) sends one email; a failed send gives the slot back', async () => {
  await setSwitch(true);
  const id = await card({ email: 'twice@example.test' });
  const [a, b] = await Promise.all([post(admin, '/admin/onboarding/invite', { signupId: id }), post(admin, '/admin/onboarding/invite', { signupId: id })]);
  assert.deepEqual([a.status, b.status].sort(), [200, 429]);
  assert.equal(brevoCalls().length, 1, 'one email');
  await slotFree(id);
  const [c, d] = await Promise.all([post(admin, '/admin/onboarding/resend', { signupId: id, email: '1' }), post(admin, '/admin/onboarding/resend', { signupId: id, email: '1' })]);
  assert.deepEqual([c.status, d.status].sort(), [200, 429]);
  assert.equal(brevoCalls().length, 2, 'one more email');
  // Brevo refuses: nothing is marked and the slot is free again.
  const other = await card();
  brevoReply = () => [400, { message: 'bad address' }];
  assert.equal((await post(admin, '/admin/onboarding/invite', { signupId: other })).status, 502);
  brevoReply = (_b, i) => [201, { messageId: `<msg-${i}@brevo>` }];
  assert.equal((await post(admin, '/admin/onboarding/invite', { signupId: other })).status, 200, 'retry right away works');
  // Archived: refused on the server, whatever the screen sends.
  const arch = await card();
  await w.db.prepare('update onboarding_signups set archived_at = ?2 where id = ?1').bind(arch, new Date().toISOString()).run();
  assert.deepEqual(await post(admin, '/admin/onboarding/invite', { signupId: arch }).then((x) => [x.status, x.body.code]), [409, 'archived']);
  await setSwitch(false);
});

test('L1: the invite answer has no admin_card_v2 columns while it is off, and archived_at while it is on', async () => {
  const id = await card();
  const off = await post(admin, '/admin/onboarding/invite', { signupId: id });
  assert.equal(off.status, 200);
  for (const k of ['archived_at', 'signup_source', 'signup_campaign', 'send_claimed_at', 'admin_card_v2_']) assert.equal(k in off.body.signup, false, k);
  await setSwitch(true);
  await slotFree(id);
  const on = await post(admin, '/admin/onboarding/invite', { signupId: id, fresh: true });
  assert.equal(on.body.signup.archived_at, null);
  for (const k of ['signup_source', 'signup_campaign', 'send_claimed_at', 'admin_card_v2_', 'invite_token']) assert.equal(k in on.body.signup, false, k);
  await setSwitch(false);
});

test('review M1: bulk invite of 20 cards reads the shared settings once (statement count)', async () => {
  const { invitationCardRoutes } = await import('../src/modules/invitationCard.js');
  await setSwitch(true);
  const ids = [];
  for (let i = 0; i < 20; i++) ids.push(await card({ email: `bulk20-${i}@example.test` }));
  const sqls = [];
  const count = (db) => new Proxy(db, { get(t, k) {
    if (k === 'batch') return (stmts) => { sqls.push(`batch(${stmts.length})`); return t.batch(stmts.map((x) => x.__raw ?? x)); };
    if (k !== 'prepare') return typeof t[k] === 'function' ? t[k].bind(t) : t[k];
    return (sql) => { const wrap = (st) => new Proxy(st, { get(x, m) {
      if (m === '__raw') return x;
      if (m === 'bind') return (...a) => wrap(x.bind(...a));
      if (['first', 'all', 'run', 'raw'].includes(m)) return (...a) => { sqls.push(sql.replace(/\s+/g, ' ').slice(0, 60)); return x[m](...a); };
      return typeof x[m] === 'function' ? x[m].bind(x) : x[m];
    } }); return wrap(t.prepare(sql)); };
  } });
  const realFetch = globalThis.fetch;
  let mails = 0;
  globalThis.fetch = async (req, init) => { const u = new URL(typeof req === 'string' ? req : req.url); if (u.hostname === 'api.brevo.com') { mails++; return new Response(JSON.stringify({ messageId: `<b-${mails}@brevo>` }), { status: 201, headers: { 'Content-Type': 'application/json' } }); } return new Response('no', { status: 404 }); };
  try {
    const route = invitationCardRoutes.find((r) => r.path === '/admin/onboarding/bulk-invite');
    const env = { ...KEYS, DB: count(w.db) };
    const res = await route.handler({ env, actor: { signedIn: true, id: admin.id, role: 'super_admin' },
      request: new Request('https://x.test/admin/onboarding/bulk-invite', { method: 'POST', body: JSON.stringify({ signupIds: ids }), headers: { 'Content-Type': 'application/json' } }) });
    const body = await res.json();
    assert.equal(body.sent.length, 20, JSON.stringify(body));
    assert.equal(mails, 20);
    // Everything before the first card's slot claim is read once for the whole run (switch, card rows, shared settings).
    const first = sqls.findIndex((q) => q.startsWith('update onboarding_signups set send_claimed_at'));
    const before = sqls.slice(0, first);
    // 9: email_insights (EMAILSEND-003) adds one read of its switch, once per run (never per card).
    // 10: regional_email_tracking (PRIV-001) adds one read of its switch, once per run (never per card while it is off).
    assert.ok(before.length <= 10, `the run's one-off reads: ${before.length}`);
    const later = sqls.slice(first);
    assert.equal(later.filter((q) => /newsletter_daily where day|email_outbox where status|email_template_v2|email_settings|id = 'email_tracking'/.test(q)).length, 0, 'no shared setting read per card');
    const perCard = (later.length - 1) / 20; // the run's one audit line comes last
    assert.ok(perCard <= 5, `at most 5 statements per card (${perCard.toFixed(1)}), ${sqls.length} in all`);
    const shared = before.length;
    console.log(`# bulk 20: ${sqls.length} statements, ${shared} shared, ${perCard.toFixed(1)} per card`);
  } finally { globalThis.fetch = realFetch; await setSwitch(false); }
});
