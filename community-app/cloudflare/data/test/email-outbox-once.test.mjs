// send-emails sends each waiting email once, also when two runs overlap (NOTICE-002): a run takes an email before it makes
// anything for it, and lets it go when it has to wait. Made-up people only, and Brevo is a fake answered inside the test.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { newAccountStatements } from '../src/auth/accounts.js';
import { OUTBOX_HELD_MS, runEmailOutbox } from '../src/modules/senders.js';

const KEYS = { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789', APP_ORIGIN: 'https://ifc-staging.pages.dev', PUBLIC_URL: 'https://api-staging.example.test',
  BREVO_API_KEY: 'xkeysib-test', BREVO_SENDER_EMAIL: 'support@example.test' };

let w; let realFetch; let mails = []; let status = 201; let onSend = null;
const env = () => ({ DB: w.db, ...KEYS });
before(async () => {
  w = await startWorker({ bindings: KEYS, outbound: async () => new Response('{}', { status: 404 }) });
  realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (!String(url?.url ?? url).startsWith('https://api.brevo.com/')) return realFetch(url, init);
    const mail = JSON.parse(init.body);
    if (onSend) { const f = onSend; onSend = null; await f(); }
    if (status !== 201) return Response.json({ message: 'no' }, { status });
    mails.push(mail.to[0].email);
    return Response.json({ messageId: `<m-${mails.length}@brevo>` }, { status: 201 });
  };
});
after(async () => { globalThis.fetch = realFetch; await w?.mf.dispose(); });

let n = 0; let people = [];
const queue = async (id, template = 'lab_received') => (await w.db.prepare("insert into email_outbox (template, profile_id, data) values (?1, ?2, '{\"firstName\":\"Test\"}') returning id").bind(template, id).first()).id;
const row = (id) => w.db.prepare('select status, sent_at, attempts, provider_message_id from email_outbox where id = ?1').bind(id).first();
beforeEach(async () => {
  mails = []; status = 201; onSend = null; people = [];
  await w.db.prepare('delete from email_outbox').run();
  for (let i = 0; i < 3; i += 1) {
    n += 1;
    const p = { id: crypto.randomUUID(), email: `once${n}@example.test` };
    await w.db.batch(await newAccountStatements({ DB: w.db }, p.id, p.email, `Once ${n}`));
    people.push(p);
  }
});
const emails = () => people.map((p) => p.email);

test('a run that starts while another is sending sends only what the first has not taken', async () => {
  const ids = []; for (const p of people) ids.push(await queue(p.id));
  let second = null;
  onSend = async () => { second = (await runEmailOutbox(env())).body; }; // the first email is on its way to Brevo
  const first = (await runEmailOutbox(env())).body;
  assert.deepEqual([...mails].sort(), emails().sort(), 'three emails, each once');
  assert.equal(first.sent + second.sent, 3);
  for (const id of ids) { const r = await row(id); assert.equal(r.status, 'sent'); assert.equal(r.attempts, 1); assert.ok(r.provider_message_id); }
});

test('two runs at the same moment: each email once', async () => {
  for (const p of people) await queue(p.id);
  await Promise.all([runEmailOutbox(env()), runEmailOutbox(env())]);
  assert.deepEqual([...mails].sort(), emails().sort());
});

test('an email another run holds is passed by, and is free again when that run never finished', async () => {
  const [held, free] = [await queue(people[0].id), await queue(people[1].id)];
  const hold = (ms) => w.db.prepare('update email_outbox set sent_at = ?2 where id = ?1').bind(held, new Date(Date.now() - ms).toISOString()).run();
  await hold(OUTBOX_HELD_MS - 60e3);
  assert.equal((await runEmailOutbox(env())).body.sent, 1);
  assert.deepEqual(mails, [people[1].email]);
  assert.equal((await row(held)).status, 'queued'); assert.equal((await row(free)).status, 'sent');
  await hold(OUTBOX_HELD_MS + 1e3);
  assert.equal((await runEmailOutbox(env())).body.sent, 1);
  assert.deepEqual(mails, [people[1].email, people[0].email]);
});

test('an email that has to wait is let go at once, and one that failed or was cancelled shows no time sent', async () => {
  const id = await queue(people[0].id);
  status = 503;
  await runEmailOutbox(env());
  assert.deepEqual({ ...(await row(id)) }, { status: 'queued', sent_at: null, attempts: 1, provider_message_id: null });
  status = 201;
  assert.equal((await runEmailOutbox(env())).body.sent, 1, 'the next run sends it');
  status = 400;
  const [refused, unknown, gone] = [await queue(people[1].id), await queue(people[1].id, 'no_such_email'), await queue(people[2].id)];
  await w.db.prepare("update profiles set deleted_at = '2026-01-01T00:00:00.000Z' where id = ?1").bind(people[2].id).run();
  await runEmailOutbox(env());
  for (const [x, s] of [[refused, 'failed'], [unknown, 'failed'], [gone, 'cancelled']]) { const r = await row(x); assert.equal(r.status, s); assert.equal(r.sent_at, null); }
});

test('an email cancelled while it was on its way stays cancelled, and is not sent again', async () => {
  const id = await queue(people[0].id);
  onSend = async () => { await w.db.prepare("update email_outbox set status = 'cancelled' where id = ?1 and status = 'queued'").bind(id).run(); };
  await runEmailOutbox(env()); await runEmailOutbox(env());
  assert.equal(mails.length, 1);
  assert.equal((await row(id)).status, 'cancelled');
});
