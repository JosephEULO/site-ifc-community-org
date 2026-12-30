// send-emails sends each waiting email once, also when two runs overlap (NOTICE-002): a run takes an email before it makes
// anything for it, and lets it go when it has to wait. And one email that can't be made never stops the ones behind it
// (NOTICE-003). Made-up people only, and Brevo is a fake answered inside the test.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { newAccountStatements } from '../src/auth/accounts.js';
import { OUTBOX_HELD_MS, OUTBOX_NOT_MADE_MS, runEmailOutbox } from '../src/modules/senders.js';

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

/** A weekly summary whose posts are not a list: it can't be made, however often it is tried. */
const queueBroken = async (id, createdAt = new Date().toISOString()) => (await w.db.prepare("insert into email_outbox (template, profile_id, data, created_at) values ('weekly_digest', ?1, '{\"posts\":\"broken\"}', ?2) returning id").bind(id, createdAt).first()).id;
const hours = (h) => new Date(Date.now() - h * 3600e3).toISOString();
/** The time a run holds an email passes. */
const holdPasses = () => w.db.prepare("update email_outbox set sent_at = ?1 where status = 'queued' and sent_at is not null").bind(new Date(Date.now() - OUTBOX_HELD_MS - 1e3).toISOString()).run();
const full = (id) => w.db.prepare('select status, sent_at, attempts, last_error, data from email_outbox where id = ?1').bind(id).first();

test('an email that cannot be made does not stop the ones behind it, and waits out of their way', async () => {
  const bad = await queueBroken(people[0].id);
  const good = [await queue(people[1].id), await queue(people[2].id)];
  const r = await runEmailOutbox(env());
  assert.equal(r.status, 200);
  assert.equal(r.body.sent, 2);
  assert.equal(r.body.stopped, null);
  assert.deepEqual(r.body.results.find((x) => x.id === bad), { id: bad, outcome: 'waiting', error: 'This email could not be made.' });
  assert.deepEqual([...mails].sort(), [people[1].email, people[2].email].sort());
  for (const id of good) assert.equal((await row(id)).status, 'sent');
  const b = await full(bad);
  assert.equal(b.status, 'queued'); assert.equal(b.attempts, 1); assert.equal(b.last_error, 'This email could not be made.');
  assert.ok(b.sent_at, 'still held');
  assert.deepEqual((await runEmailOutbox(env())).body.results, [], 'the next run leaves it alone');
  await holdPasses();
  assert.equal((await runEmailOutbox(env())).body.results.length, 1, 'and it is tried again later');
  assert.equal((await full(bad)).attempts, 2);
});

test('more broken emails than one run takes: the next run gets to the good one', async () => {
  for (let i = 0; i < 50; i += 1) await queueBroken(people[0].id);
  await queue(people[1].id);
  assert.equal((await runEmailOutbox(env())).body.sent, 0);
  assert.equal((await runEmailOutbox(env())).body.sent, 1);
  assert.deepEqual(mails, [people[1].email]);
});

test('an email that could not be made goes out once it can be', async () => {
  const id = await queueBroken(people[0].id);
  await runEmailOutbox(env());
  await w.db.prepare("update email_outbox set data = '{\"firstName\":\"Test\",\"posts\":[],\"events\":[]}' where id = ?1").bind(id).run();
  await holdPasses();
  assert.equal((await runEmailOutbox(env())).body.sent, 1);
  const r = await full(id);
  assert.equal(r.status, 'sent'); assert.equal(r.last_error, null);
});

test('it is given up as failed only when it is old and could not be made twice', async () => {
  const old = OUTBOX_NOT_MADE_MS / 3600e3 + 1;
  const [stale, fresh] = [await queueBroken(people[0].id, hours(old)), await queueBroken(people[1].id, hours(1))];
  await runEmailOutbox(env());
  assert.equal((await full(stale)).status, 'queued', 'an old email (Brevo was full for a day) is not lost on its first try');
  await holdPasses();
  await runEmailOutbox(env());
  const s = await full(stale);
  assert.equal(s.status, 'failed'); assert.equal(s.sent_at, null); assert.equal(s.attempts, 2); assert.equal(s.last_error, 'This email could not be made.');
  assert.equal((await full(fresh)).status, 'queued');
  assert.equal(mails.length, 0);
});

test('the database not answering while one email is prepared: that one waits, the rest go', async () => {
  const [first, second] = [await queue(people[0].id), await queue(people[1].id)];
  let once = true;
  const DB = new Proxy(w.db, { get: (t, k) => (k === 'prepare' ? (sql) => {
    if (once && /select language from account_settings/.test(sql)) { once = false; throw new Error('D1_ERROR: network connection lost'); }
    return t.prepare(sql);
  } : typeof t[k] === 'function' ? t[k].bind(t) : t[k]) });
  assert.equal((await runEmailOutbox({ ...env(), DB })).body.sent, 1);
  assert.equal((await full(first)).status, 'queued'); assert.equal((await full(second)).status, 'sent');
  await holdPasses();
  assert.equal((await runEmailOutbox(env())).body.sent, 1);
  assert.deepEqual(mails, [people[1].email, people[0].email]);
});

test('the database not answering while one address is looked up: that one waits, the rest go', async () => {
  const [first, second] = [await queue(people[0].id), await queue(people[1].id)];
  let once = true;
  const DB = new Proxy(w.db, { get: (t, k) => (k === 'prepare' ? (sql) => {
    if (once && /select email, deleted_at, is_ai from profiles/.test(sql)) { once = false; throw new Error('D1_ERROR: network connection lost'); }
    return t.prepare(sql);
  } : typeof t[k] === 'function' ? t[k].bind(t) : t[k]) });
  const r = await runEmailOutbox({ ...env(), DB });
  assert.equal(r.status, 200);
  assert.equal(r.body.sent, 1);
  assert.deepEqual(r.body.results.find((x) => x.id === first), { id: first, outcome: 'waiting', error: 'This email could not be made.' });
  assert.equal((await full(first)).status, 'queued'); assert.equal((await full(second)).status, 'sent');
  await holdPasses();
  assert.equal((await runEmailOutbox(env())).body.sent, 1);
  assert.deepEqual(mails, [people[1].email, people[0].email]);
});
