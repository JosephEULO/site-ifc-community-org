// email_send_controls (EMAILSEND-001, migration 0072, off to start): send, resend and batch-send onboarding emails from the
// Admin sign-up card, and the preview. Super Admin only; switch off or a missing row is 404 module_off; emails that aren't
// set up are refused; unsubscribed addresses are skipped; a batch never sends twice to one person; every send and batch is
// audited with ids and counts only. Brevo is a fake answered here; nothing leaves the machine. Made-up example.test people.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { inertLinks, notSendable, BATCH_CHUNK } from '../src/modules/emailSendControls.js';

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
let admin; let mod; let ana;
async function person({ name = 'Test Person', role = 'member' } = {}) {
  const id = crypto.randomUUID();
  const token = 'esc' + String(++n).padStart(4, '0') + 'q'.repeat(40);
  const h = 'esc' + n;
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role) values (?1, ?2, ?3, ?4, ?5)').bind(id, `${h}@example.test`, name, h, role),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return { id, token };
}
async function card({ email = `send${++n}@example.test`, status = 'new', first = 'Alex', archived = false } = {}) {
  const id = crypto.randomUUID();
  await w.db.prepare(`insert into onboarding_signups (id, email, first_name, last_name, role, country, city, why_joining, status, invited_at, archived_at)
    values (?1, ?2, ?3, 'Rivera', 'Director', 'United States', 'Newark', '["cast_or_crew"]', ?4, ?5, ?6)`)
    .bind(id, email, first, status, status === 'invited' ? new Date(Date.now() - 86400e3).toISOString() : null, archived ? new Date().toISOString() : null).run();
  return id;
}
const unsubscribe = (email, event = 'unsubscribed') => w.db.prepare(`insert into email_events (id, email, series, event, kind, link, message_id, happened_at, created_at)
  values (?1, ?2, '1', ?3, ?3, null, null, ?4, ?4)`).bind(crypto.randomUUID(), email, event, new Date().toISOString()).run();
// An invite send as the data service records it (onboardingShared.js inviteSendsFor): an audit line targeting the card.
const recordInvite = (id, action = 'onboarding.invite') => w.db.prepare(`insert into audit_log (actor_id, area, action, summary, target_kind, target_id, detail, at)
  values (null, 'onboarding', ?1, 'Invited a request card', 'onboarding_signup', ?2, '{}', ?3)`).bind(action, id, new Date(Date.now() - 3600e3).toISOString()).run();
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const setSwitch = (on) => w.db.prepare("insert or replace into community_modules (id, enabled) values ('email_send_controls', ?1)").bind(on ? 1 : 0).run();
const slotFree = () => w.db.prepare('update onboarding_signups set send_claimed_at = null').run();
const auditOf = async (action) => (await w.db.prepare('select * from audit_log where action = ?1 order by rowid').bind(action).all()).results;
const noAddress = (rows) => { for (const r of rows) assert.doesNotMatch(JSON.stringify(r), /@example\.test/, 'no email address in the audit line'); };

before(async () => {
  w = await startWorker({ bindings: KEYS, outbound });
  admin = await person({ name: 'Sam Admin', role: 'super_admin' });
  mod = await person({ name: 'Mo Moderator', role: 'moderator' });
  ana = await person({ name: 'Ana Reyes' });
  // A feature of admin_card_v2, itself a feature of Onboarding (both start off): turn the parents on, as the owner would.
  await w.db.batch([
    w.db.prepare("insert or replace into community_modules (id, enabled) values ('onboarding', 1)"),
    w.db.prepare("insert or replace into community_modules (id, enabled) values ('admin_card_v2', 1)"),
  ]);
});
after(async () => { await w?.mf.dispose(); });
beforeEach(async () => {
  calls.length = 0; brevoReply = (_b, i) => [201, { messageId: `<msg-${i}@brevo>` }];
  await w.db.prepare('delete from newsletter_daily').run();
  await slotFree();
  await setSwitch(true);
});

test('migration 0072: the switch starts off and the batch table exists', async () => {
  const fresh = await startWorker({ bindings: KEYS, outbound });
  try {
    assert.equal((await fresh.db.prepare("select enabled from community_modules where id = 'email_send_controls'").first()).enabled, 0);
    const cols = (await fresh.db.prepare('pragma table_info(email_send_batch_items)').all()).results.map((c) => c.name);
    for (const c of ['batch_id', 'signup_id', 'series', 'outcome', 'created_by', 'created_at', 'finished_at']) assert.ok(cols.includes(c), c);
  } finally { await fresh.mf.dispose(); }
});

test('switch off, a missing row, or admin_card_v2 off: every route is 404 module_off and nothing is sent', async () => {
  const id = await card();
  const tries = [
    () => post(admin, '/admin/onboarding/email/send', { signupId: id, email: '1' }),
    () => post(admin, '/admin/onboarding/email/batch', { batchId: crypto.randomUUID(), email: '1', signupIds: [id] }),
    () => w.call(`/admin/onboarding/email/preview?signupId=${id}&email=1`, { token: admin.token }),
  ];
  for (const off of [() => setSwitch(false), () => w.db.prepare("delete from community_modules where id = 'email_send_controls'").run()]) {
    await off();
    for (const t of tries) { const r = await t(); assert.deepEqual([r.status, r.body?.error], [404, 'module_off']); }
  }
  await setSwitch(true);
  await w.db.prepare("update community_modules set enabled = 0 where id = 'admin_card_v2'").run();
  try {
    for (const t of tries) assert.equal((await t()).status, 404, 'parent off');
  } finally { await w.db.prepare("update community_modules set enabled = 1 where id = 'admin_card_v2'").run(); }
  assert.equal(brevoCalls().length, 0);
});

test('permission: only the Super Admin; a moderator, a member and a visitor are refused and nothing is sent', async () => {
  const id = await card();
  for (const [who, status] of [[mod, 403], [ana, 403], [null, 401]]) {
    assert.equal((await post(who, '/admin/onboarding/email/send', { signupId: id, email: '1' })).status, status);
    assert.equal((await post(who, '/admin/onboarding/email/batch', { batchId: crypto.randomUUID(), email: '1', signupIds: [id] })).status, status);
    assert.equal((await w.call(`/admin/onboarding/email/preview?signupId=${id}&email=1`, { token: who?.token })).status, status);
  }
  assert.equal(brevoCalls().length, 0);
});

test('not set up: email 0 (the website’s), 2 to 7 and A to C are refused by every route', async () => {
  const id = await card();
  assert.equal(notSendable('1'), null);
  for (const e of ['0', '2', '3', '7', 'A', 'C']) {
    const r = await post(admin, '/admin/onboarding/email/send', { signupId: id, email: e });
    assert.equal(r.status, 400, e);
    assert.equal(r.body.code, e === '0' ? 'website' : 'not_set_up', e);
    assert.equal((await post(admin, '/admin/onboarding/email/batch', { batchId: crypto.randomUUID(), email: e, signupIds: [id], dryRun: true })).status, 400);
    assert.equal((await w.call(`/admin/onboarding/email/preview?signupId=${id}&email=${e}`, { token: admin.token })).status, 400);
  }
  assert.equal((await post(admin, '/admin/onboarding/email/send', { signupId: id, email: '9' })).status, 400, 'no such email');
  assert.equal(brevoCalls().length, 0);
});

test('Send now (not invited) and Resend (invited): one email through Brevo, tagged, and one audit line each with ids only', async () => {
  await w.db.prepare("insert or replace into community_modules (id, enabled) values ('email_tracking', 1)").run();
  try {
    const fresh = await card({ email: 'nia.send@example.test', first: 'Nia' });
    const r1 = await post(admin, '/admin/onboarding/email/send', { signupId: fresh, email: '1' });
    assert.equal(r1.status, 200, JSON.stringify(r1.body));
    assert.equal(r1.body.resent, false);
    assert.equal(r1.body.signup.status, 'invited');
    assert.equal(brevoCalls().length, 1);
    assert.equal(brevoCalls()[0].body.to[0].email, 'nia.send@example.test');
    assert.ok(brevoCalls()[0].body.tags.includes('series-1'));
    const sent = (await auditOf('onboarding.email_send')).filter((a) => a.target_id === fresh);
    assert.equal(sent.length, 1);
    assert.deepEqual([sent[0].area, sent[0].actor_id, sent[0].target_kind], ['onboarding', admin.id, 'onboarding_signup']);
    assert.deepEqual(JSON.parse(sent[0].detail), { series: '1', resend: false });
    noAddress(sent);
    // The same card again within 10 minutes: the per-card slot refuses it.
    assert.equal((await post(admin, '/admin/onboarding/email/send', { signupId: fresh, email: '1' })).status, 429);
    await slotFree();
    const r2 = await post(admin, '/admin/onboarding/email/send', { signupId: fresh, email: '1' });
    assert.equal(r2.status, 200);
    assert.equal(r2.body.resent, true);
    const re = (await auditOf('onboarding.email_resend')).filter((a) => a.target_id === fresh);
    assert.equal(re.length, 1);
    noAddress(re);
    assert.equal(brevoCalls().length, 2);
  } finally { await w.db.prepare("update community_modules set enabled = 0 where id = 'email_tracking'").run(); }
});

test('unsubscribed (or marked as spam): never sent, alone or in a batch', async () => {
  const a = await card({ email: 'gone@example.test' });
  const b = await card({ email: 'spam@example.test' });
  await unsubscribe('gone@example.test');
  await unsubscribe('spam@example.test', 'complained');
  for (const id of [a, b]) {
    const r = await post(admin, '/admin/onboarding/email/send', { signupId: id, email: '1' });
    assert.deepEqual([r.status, r.body.code], [409, 'unsubscribed']);
  }
  const batchId = crypto.randomUUID();
  const dry = await post(admin, '/admin/onboarding/email/batch', { batchId, email: '1', signupIds: [a, b], includeSent: true, dryRun: true });
  assert.deepEqual([dry.body.toSend, dry.body.skipped.unsubscribed], [0, 2]);
  const run = await post(admin, '/admin/onboarding/email/batch', { batchId, email: '1', signupIds: [a, b], includeSent: true });
  assert.deepEqual([run.body.done, run.body.sent], [true, 0]);
  assert.equal(brevoCalls().length, 0);
});

test('joined, archived and cards without an address are refused or skipped with their reason', async () => {
  const joined = await card({ status: 'joined' });
  const archived = await card({ archived: true });
  assert.deepEqual([(await post(admin, '/admin/onboarding/email/send', { signupId: joined, email: '1' })).body.code], ['joined']);
  assert.deepEqual([(await post(admin, '/admin/onboarding/email/send', { signupId: archived, email: '1' })).body.code], ['archived']);
  const nobody = await card({ email: '' });
  assert.deepEqual([(await post(admin, '/admin/onboarding/email/send', { signupId: nobody, email: '1' })).body.code], ['no_email']);
  const dry = await post(admin, '/admin/onboarding/email/batch', { batchId: crypto.randomUUID(), email: '1', signupIds: [joined, archived, nobody, crypto.randomUUID()], dryRun: true });
  assert.deepEqual(dry.body.skipped, { unsubscribed: 0, alreadySent: 0, noEmail: 1, notEligible: 3 });
  assert.equal(brevoCalls().length, 0);
});

test('batch: an invited card whose address already has an account is skipped (INVITE-010)', async () => {
  const h = await person({ name: 'Already In' });
  const email = (await w.db.prepare('select email from profiles where id = ?1').bind(h.id).first()).email;
  const inside = await card({ email, status: 'invited' });
  const waiting = await card({ status: 'invited' });
  const body = { batchId: crypto.randomUUID(), email: '1', signupIds: [inside, waiting], includeSent: true };
  const dry = await post(admin, '/admin/onboarding/email/batch', { ...body, dryRun: true });
  assert.deepEqual([dry.body.toSend, dry.body.skipped.notEligible], [1, 1]);
  const sent = await post(admin, '/admin/onboarding/email/batch', body);
  assert.deepEqual([sent.body.sentNow, sent.body.done, brevoCalls().length], [1, true, 1]);
  assert.notEqual(brevoCalls()[0].body.to[0].email, email);
});

test('batch: the dry run counts exactly, already-sent people are skipped unless resends are asked for', async () => {
  const fresh = [await card(), await card(), await card()];
  const invited = [await card({ status: 'invited' }), await card({ status: 'invited' })];
  for (const id of invited) await recordInvite(id);
  // invited_at alone (a card brought over with no email behind it) is not "already sent" (Dec 20, 2026).
  const unrecorded = await card({ status: 'invited' });
  const ids = [...fresh, ...invited, unrecorded];
  const dry = await post(admin, '/admin/onboarding/email/batch', { batchId: crypto.randomUUID(), email: '1', signupIds: ids, dryRun: true });
  assert.equal(dry.status, 200);
  assert.deepEqual([dry.body.toSend, dry.body.skipped.alreadySent], [4, 2]);
  const withResend = await post(admin, '/admin/onboarding/email/batch', { batchId: crypto.randomUUID(), email: '1', signupIds: ids, includeSent: true, dryRun: true });
  assert.deepEqual([withResend.body.toSend, withResend.body.skipped.alreadySent], [6, 0]);
  assert.equal(brevoCalls().length, 0, 'a dry run sends nothing');
});

test('batch: runs in chunks with progress, is idempotent per batch id (double-click, retry), and is audited per run', async () => {
  const ids = [];
  for (let i = 0; i < BATCH_CHUNK + 2; i++) ids.push(await card());
  const batchId = crypto.randomUUID();
  // A double-click: two runs of the same batch at once.
  const [r1, r2] = await Promise.all([
    post(admin, '/admin/onboarding/email/batch', { batchId, email: '1', signupIds: ids }),
    post(admin, '/admin/onboarding/email/batch', { batchId, email: '1', signupIds: ids }),
  ]);
  assert.equal(r1.status, 200); assert.equal(r2.status, 200);
  let last = r2;
  for (let i = 0; i < 5 && !last.body.done; i++) last = await post(admin, '/admin/onboarding/email/batch', { batchId, email: '1', signupIds: ids });
  assert.equal(last.body.done, true);
  assert.equal(last.body.sent, ids.length);
  assert.equal(last.body.remaining, 0);
  const to = brevoCalls().map((c) => c.body.to[0].email);
  assert.equal(to.length, ids.length, 'one email per person');
  assert.equal(new Set(to).size, ids.length, 'nobody twice');
  // A retry of the finished batch, even asking for resends: nothing more goes out.
  await slotFree();
  const again = await post(admin, '/admin/onboarding/email/batch', { batchId, email: '1', signupIds: ids, includeSent: true });
  assert.deepEqual([again.body.done, again.body.sentNow, again.body.sent], [true, 0, ids.length]);
  assert.equal(brevoCalls().length, ids.length);
  const lines = (await auditOf('onboarding.email_batch')).filter((a) => a.target_id === batchId);
  assert.ok(lines.length >= 2);
  assert.deepEqual([lines[0].area, lines[0].target_kind, lines[0].actor_id], ['onboarding', 'email_batch', admin.id]);
  const d = JSON.parse(lines.at(-1).detail);
  assert.equal(d.series, '1'); assert.equal(d.sent, ids.length); assert.equal(d.asked, ids.length);
  noAddress(lines);
});

test('batch: Brevo’s day used up stops the run without losing anyone; the same batch picks up later', async () => {
  const ids = [await card(), await card()];
  const batchId = crypto.randomUUID();
  // The day's room used up, whichever calendar day the service counts in (yesterday, today and tomorrow in UTC).
  for (const d of [-1, 0, 1]) await w.db.prepare('insert into newsletter_daily (day, sent) values (?1, 300)').bind(new Date(Date.now() + d * 86400e3).toISOString().slice(0, 10)).run();
  const stopped = await post(admin, '/admin/onboarding/email/batch', { batchId, email: '1', signupIds: ids });
  assert.deepEqual([stopped.body.done, stopped.body.stopped, stopped.body.sent], [true, 'daily_limit', 0]);
  assert.equal(brevoCalls().length, 0);
  await w.db.prepare('delete from newsletter_daily').run();
  const resumed = await post(admin, '/admin/onboarding/email/batch', { batchId, email: '1', signupIds: ids });
  assert.deepEqual([resumed.body.done, resumed.body.sent], [true, 2]);
});

test('batch: bad input is refused', async () => {
  const id = await card();
  assert.equal((await post(admin, '/admin/onboarding/email/batch', { batchId: 'nope', email: '1', signupIds: [id] })).status, 400);
  assert.equal((await post(admin, '/admin/onboarding/email/batch', { batchId: crypto.randomUUID(), email: '1', signupIds: [] })).status, 400);
  assert.equal((await post(admin, '/admin/onboarding/email/batch', { batchId: crypto.randomUUID(), email: '1', signupIds: ['x'] })).status, 400);
  const many = Array.from({ length: 501 }, () => crypto.randomUUID());
  assert.equal((await post(admin, '/admin/onboarding/email/batch', { batchId: crypto.randomUUID(), email: '1', signupIds: many })).body.code, 'too_many');
});

test('preview: the exact invite with the first name, every link inert, no join token made, nothing sent', async () => {
  const id = await card({ first: 'Amélie' });
  const r = await w.call(`/admin/onboarding/email/preview?signupId=${id}&email=1`, { token: admin.token });
  assert.equal(r.status, 200);
  assert.match(r.body.subject, /invited/i);
  assert.match(r.body.html, /Hi Amélie,/);
  assert.doesNotMatch(r.body.html, /href="(?!#")/, 'every href is #');
  assert.doesNotMatch(r.body.text, /https?:\/\//);
  assert.equal((await w.db.prepare('select invite_token from onboarding_signups where id = ?1').bind(id).first()).invite_token, null, 'no join link made');
  assert.equal(brevoCalls().length, 0);
  assert.equal(inertLinks('<a class="b" href="https://x.test/unsubscribe?t=1">u</a>'), '<a class="b" href="#" aria-disabled="true" data-preview-inert="true">u</a>');
});

test('recorded sends: invited_at alone is not a sent invite; every recorded way of sending is (list and Send/Resend agree)', async () => {
  const bare = await card({ status: 'invited', email: 'bare.invited@example.test' });
  const one = await card({ status: 'invited' });
  const again = await card({ status: 'invited' });
  const resent = await card({ status: 'invited' });
  const bulk = await card({ status: 'invited' });
  await recordInvite(one);
  await recordInvite(again, 'onboarding.invite_again');
  await recordInvite(resent, 'onboarding.resend');
  await w.db.prepare(`insert into audit_log (actor_id, area, action, summary, detail, at) values (null, 'onboarding', 'onboarding.bulk_invite', 'Bulk invited request cards', ?1, ?2)`)
    .bind(JSON.stringify({ asked: 1, sent: 1, ids: [bulk] }), new Date().toISOString()).run();
  // A copied link is not an email.
  await recordInvite(bare, 'onboarding.copy_link');
  const list = await w.call('/admin/onboarding', { token: admin.token });
  assert.equal(list.status, 200);
  const at = (id) => list.body.cards.find((c) => c.id === id)?.invite_sent_at;
  assert.equal(at(bare), null, 'invited_at alone');
  for (const id of [one, again, resent, bulk]) assert.match(String(at(id)), /^\d{4}-/, id);
  // Send from the card: the bare card is a first send, not a resend, and afterwards it reads as sent.
  const r = await post(admin, '/admin/onboarding/email/send', { signupId: bare, email: '1' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.resent, false);
  assert.match(String(r.body.signup.invite_sent_at), /^\d{4}-/);
  const after = await w.call('/admin/onboarding', { token: admin.token });
  assert.match(String(after.body.cards.find((c) => c.id === bare).invite_sent_at), /^\d{4}-/);
});

test('recorded sends: with the Send switch off the list still carries invite_sent_at (a correctness fix of admin_card_v2)', async () => {
  await setSwitch(false);
  const id = await card({ status: 'invited' });
  const list = await w.call('/admin/onboarding', { token: admin.token });
  const c = list.body.cards.find((x) => x.id === id);
  assert.ok('invite_sent_at' in c);
  assert.equal(c.invite_sent_at, null);
});
