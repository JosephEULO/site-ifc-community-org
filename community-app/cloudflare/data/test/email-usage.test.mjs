// The Email senders gauge: GET /admin/email-usage (Super Admin, read-only) and the daily tally src/email.js keeps in
// email_send_counts (migration 0034). Brevo and Resend are fakes answered inside the test; nothing leaves the machine.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { nyDay } from '../src/email.js';

const KEYS = {
  AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789',
  APP_ORIGIN: 'https://ifc-staging.pages.dev',
  BREVO_API_KEY: 'xkeysib-test', BREVO_SENDER_EMAIL: 'news@example.test', BREVO_SENDER_NAME: 'Indie Film Collective',
  RESEND_API_KEY: 're_test_key_123456', EMAIL_FALLBACK: 'resend,cloudflare',
};
const replies = {};
const outbound = async (req) => {
  const r = replies[new URL(req.url).hostname];
  return r ? new Response(JSON.stringify(r[1]), { status: r[0] }) : new Response('no', { status: 404 });
};

let n = 0;
async function person(on, role = 'member') {
  const id = crypto.randomUUID();
  const token = 'use' + String(++n).padStart(4, '0') + 'q'.repeat(40);
  await on.db.batch([
    on.db.prepare('insert into profiles (id, email, display_name, handle, platform_role) values (?1, ?2, ?3, ?4, ?5)').bind(id, `use${n}@example.test`, 'Usage Person', `use${n}`, role),
    on.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return { id, token };
}
const queue = async (on, profileId) => (await on.db.prepare("insert into email_outbox (template, profile_id, data) values ('lab_received', ?1, '{\"firstName\":\"Ana\"}') returning id")
  .bind(profileId).first()).id;
const usage = (on, who) => on.call('/admin/email-usage', { token: who?.token });

let w; let admin; let member;
before(async () => {
  w = await startWorker({ bindings: KEYS, outbound });
  admin = await person(w, 'super_admin');
  member = await person(w);
});
after(async () => { await w?.mf.dispose(); });
beforeEach(async () => { await w.db.prepare('delete from email_send_counts').run(); });

test('Only the Super Admin can read the gauge', async () => {
  assert.equal((await usage(w, null)).status, 401);
  assert.equal((await usage(w, member)).status, 403);
  const r = await usage(w, admin);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.providers.map((p) => p.id), ['brevo', 'resend', 'cloudflare']);
});

test('Read-only: a POST to the gauge is refused and nothing is written by reading it', async () => {
  const r = await w.call('/admin/email-usage', { method: 'POST', token: admin.token, body: {} });
  assert.equal(r.status, 405);
  await usage(w, admin);
  assert.equal((await w.db.prepare('select count(*) as c from email_send_counts').first()).c, 0);
});

test('Counting: Brevo sends, a fallback send, a refusal; limits and connection state', async () => {
  // Outbox: one through Brevo, one through Resend after Brevo is down.
  replies['api.brevo.com'] = [201, { messageId: '<b@brevo>' }];
  await queue(w, member.id);
  let r = await w.call('/senders/emails/run', { method: 'POST', token: admin.token, body: {} });
  assert.equal(r.body.sent, 1);
  replies['api.brevo.com'] = [503, { message: 'down' }];
  replies['api.resend.com'] = [200, { id: 'rs-1' }];
  const viaResend = await queue(w, member.id);
  r = await w.call('/senders/emails/run', { method: 'POST', token: admin.token, body: {} });
  assert.equal(r.body.results[0].provider, 'resend');
  assert.equal((await w.db.prepare('select provider_message_id as p from email_outbox where id = ?1').bind(viaResend).first()).p, 'resend:rs-1');
  // A refused address everywhere: failed, counted once under "none".
  replies['api.brevo.com'] = [400, { code: 'invalid_parameter', message: 'email is not valid' }];
  await queue(w, member.id);
  await w.call('/senders/emails/run', { method: 'POST', token: admin.token, body: {} });
  // The newsletter's own tally counts toward Brevo's day.
  await w.db.prepare('insert into newsletter_daily (day, sent, confirms) values (?1, 5, 2) on conflict (day) do update set sent = 5, confirms = 2').bind(nyDay()).run();

  const u = (await usage(w, admin)).body;
  assert.equal(u.day, nyDay());
  assert.equal(u.countingSince, nyDay());
  const [brevo, resend, cloudflare] = u.providers;
  assert.deepEqual(brevo.day, { sent: 1 + 7, limit: 300 });
  assert.equal(brevo.connected, true);
  assert.deepEqual(resend.day, { sent: 1, limit: 100 });
  assert.deepEqual(resend.month, { sent: 1, limit: 3000 });
  assert.equal(resend.connected, true);
  assert.equal(resend.inChain, true);
  assert.equal(cloudflare.connected, false, 'no EMAIL binding: off / not connected');
  assert.deepEqual(cloudflare.day, { sent: 0, limit: null });
  assert.deepEqual(u.fallbackSends, { day: 1, month: 1 });
  assert.equal(u.notSent.failed, 1);
  // No address or content anywhere in the tally.
  const rows = (await w.db.prepare('select * from email_send_counts').all()).results;
  assert.deepEqual(Object.keys(rows[0]).sort(), ['day', 'n', 'outcome', 'provider']);
  assert.ok(!JSON.stringify(u).includes('@example.test'));
});

test('Month sums earlier days; today only today; limits come from settings', async () => {
  const today = nyDay();
  const month = today.slice(0, 7);
  const other = today.endsWith('-01') ? null : `${month}-01`;
  await w.db.prepare("insert into email_send_counts (day, provider, outcome, n) values (?1, 'resend', 'sent', 4)").bind(today).run();
  if (other) await w.db.prepare("insert into email_send_counts (day, provider, outcome, n) values (?1, 'resend', 'sent', 10)").bind(other).run();
  await w.db.prepare("insert into email_send_counts (day, provider, outcome, n) values ('1999-01-01', 'resend', 'sent', 99)").run();
  await w.db.prepare("insert into email_send_counts (day, provider, outcome, n) values (?1, 'none', 'retry', 3)").bind(today).run();
  const u = (await usage(w, admin)).body;
  const resend = u.providers.find((p) => p.id === 'resend');
  assert.equal(resend.day.sent, 4);
  assert.equal(resend.month.sent, other ? 14 : 4);
  assert.equal(u.notSent.waiting, 3);

  const custom = await startWorker({ bindings: { ...KEYS, EMAIL_LIMIT_BREVO_DAY: '500', EMAIL_LIMIT_RESEND_DAY: '50', EMAIL_LIMIT_RESEND_MONTH: 'lots' }, outbound });
  const boss = await person(custom, 'super_admin');
  const c = (await usage(custom, boss)).body;
  assert.equal(c.providers[0].day.limit, 500);
  assert.equal(c.providers[1].day.limit, 50);
  assert.equal(c.providers[1].month.limit, 3000, 'a setting that isn’t a whole number keeps the default');
  await custom.mf.dispose();
});
