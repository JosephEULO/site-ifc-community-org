// Sending Founding email 7 (switch beta_email_send) in the real Worker (Miniflare), every migration applied: off until it,
// Pilot emails and Onboarding are on; only the Super Admin, not in View as; only email 7; only its approved words; only
// Founding Members (not Pilot Members, not revoked, not deleted, AI or suspended accounts, not without an address);
// once each, also when Send is pressed again; the outbox sends them through Brevo (a fake here), and switching
// beta_email_send off before their turn cancels them. Made-up people only.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';
import { routes } from '../../worker/routes.js';
import { foundingAudience, firstNameOf } from '../../worker/send.js';

const sent = [];
const outbound = async (req) => {
  if (new URL(req.url).hostname === 'api.brevo.com') {
    const mail = await req.json();
    sent.push(mail);
    return Response.json({ messageId: `<m-${sent.length}@brevo>` }, { status: 201 });
  }
  return new Response('{}', { status: 404 });
};
let w; let admin; let member;
const BEFORE = '2026-12-01T12:00:00.000Z';
const AFTER = '2027-01-02T12:00:00.000Z';
const person = async ({ role = 'member', name, createdAt = BEFORE, email, isAi = 0, deleted = false } = {}) => {
  const id = crypto.randomUUID();
  await w.db.prepare(`insert into profiles (id, email, display_name, handle, platform_role, created_at, is_ai, deleted_at) values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`)
    .bind(id, email === undefined ? `s.${id.slice(0, 8)}@example.test` : email, name ?? `Pat ${id.slice(0, 4)}`, 'ps' + id.slice(0, 8), role, createdAt, isAi, deleted ? AFTER : null).run();
  return id;
};
const session = async (id) => {
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();
  return { id, token };
};
const switchTo = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?2, ?1)').bind(on ? 1 : 0, id).run();
const get = (who, path, headers) => w.call(path, { token: who?.token, headers });
const post = (who, path, body, headers) => w.call(path, { method: 'POST', token: who?.token, body, headers });
const outbox = () => w.db.prepare("select profile_id, status, data, last_error from email_outbox where template = 'module_email' order by id").all().then((r) => r.results);
const status = () => get(admin, '/m/beta-emails/send?id=7');
const runOutbox = () => post(admin, '/senders/emails/run', {});
const ids = {};

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789', APP_ORIGIN: 'https://ifc-staging.pages.dev',
    BREVO_API_KEY: 'xkeysib-test', BREVO_SENDER_EMAIL: 'support@example.test', UPDATES_SENDER_EMAIL: 'hello@example.test' }, outbound });
  admin = await session(await person({ role: 'super_admin', name: 'Sam Admin' }));
  member = await session(await person({ name: 'Mo Member' }));
  ids.rosa = await person({ name: 'Rosa Diaz' });
  ids.pilot = await person({ name: 'Pia Pilot', createdAt: AFTER });
  ids.granted = await person({ name: 'Gil Granted', createdAt: AFTER });
  ids.revoked = await person({ name: 'Rev Oked' });
  ids.ai = await person({ name: 'Ada Bot', isAi: 1 });
  ids.deleted = await person({ name: 'Del Eted', deleted: true });
  ids.noEmail = await person({ name: 'No Address', email: '' });
  ids.suspended = await person({ name: 'Sus Pended' });
  await w.db.batch([
    w.db.prepare("insert into founding_member_overrides (profile_id, status) values (?1, 'granted')").bind(ids.granted),
    w.db.prepare("insert into founding_member_overrides (profile_id, status) values (?1, 'revoked')").bind(ids.revoked),
    w.db.prepare("insert into member_status (profile_id, state, acted_at) values (?1, 'suspended', ?2)").bind(ids.suspended, BEFORE),
  ]);
  for (const m of ['onboarding', 'beta_emails', 'senders']) await switchTo(m, true);
});
after(() => w?.mf.dispose());

test('off: with beta_email_send off (or missing), or Pilot emails off, sending answers 404, the Super Admin too', async () => {
  assert.equal((await status()).status, 404, 'a missing row reads off');
  await switchTo('beta_email_send', false);
  assert.equal((await status()).status, 404);
  assert.equal((await post(admin, '/m/beta-emails/send', { id: '7' })).status, 404);
  await switchTo('beta_email_send', true);
  await switchTo('beta_emails', false);
  assert.equal((await status()).status, 404, 'Pilot emails off');
  await switchTo('beta_emails', true);
  assert.equal((await status()).status, 200);
});

test('only the Super Admin, never in View as, and only email 7', async () => {
  assert.equal((await get(null, '/m/beta-emails/send?id=7')).status, 401);
  assert.equal((await get(member, '/m/beta-emails/send?id=7')).status, 403);
  await switchTo('view_as', true);
  assert.equal((await post(admin, '/m/beta-emails/send', { id: '7' }, { 'X-View-As': 'community' })).status, 403);
  await switchTo('view_as', false);
  assert.equal((await get(admin, '/m/beta-emails/send?id=3')).body.code, 'not_sendable');
  assert.equal((await post(admin, '/m/beta-emails/send', { id: 'B3' })).body.code, 'not_sendable');
  assert.deepEqual(routes.filter((r) => /send/.test(r.path)).map((r) => `${r.method} ${r.path}`), ['GET /m/beta-emails/send', 'POST /m/beta-emails/send'], 'the only send routes');
});

test('who it goes to: Founding Members with an address, and nobody else', async () => {
  const people = await foundingAudience({ DB: w.db });
  const got = new Set(people.map((p) => p.id));
  for (const k of ['rosa', 'granted']) assert.ok(got.has(ids[k]), `${k} gets it`);
  for (const k of ['pilot', 'revoked', 'ai', 'deleted', 'noEmail', 'suspended']) assert.ok(!got.has(ids[k]), `${k} doesn't`);
  assert.equal(people.find((p) => p.id === ids.rosa).firstName, 'Rosa');
  assert.equal(firstNameOf(''), 'there');
});

test('nothing goes without approved words; a press must name the approved version and the number of people shown', async () => {
  const s = (await status()).body;
  assert.equal(s.approved, null);
  assert.equal(s.ready, false);
  assert.equal(s.waitingFor, undefined, 'the people are never listed');
  const people = (await foundingAudience({ DB: w.db })).length;
  assert.equal(s.people, people);
  assert.equal((await post(admin, '/m/beta-emails/send', { id: '7', versionId: crypto.randomUUID(), people })).body.code, 'not_approved');
  // A draft is not approved words.
  const seven = (await get(admin, '/m/beta-emails/email?id=7')).body.email;
  const draft = await post(admin, '/m/beta-emails/save', { id: '7', subject: 'Happy new year. The pilot starts today.', blocks: seven.proposed.blocks });
  assert.equal(draft.status, 200);
  assert.equal((await post(admin, '/m/beta-emails/send', { id: '7', versionId: draft.body.version.id, people })).body.code, 'not_approved');
  assert.equal((await post(admin, '/m/beta-emails/approve', { id: '7', versionId: draft.body.version.id })).status, 200);
  const ready = (await status()).body;
  assert.equal(ready.ready, true);
  assert.equal(ready.approved.version, draft.body.version.version);
  assert.equal((await post(admin, '/m/beta-emails/send', { id: '7', versionId: crypto.randomUUID(), people })).body.code, 'version_changed');
  assert.equal((await post(admin, '/m/beta-emails/send', { id: '7', versionId: ready.approved.id, people: people + 1 })).body.code, 'people_changed');
  assert.equal((await outbox()).length, 0, 'nothing queued by a refused press');
});

test('Send queues one email per Founding Member with the approved words; pressing again sends nothing new', async () => {
  const s = (await status()).body;
  const r = await post(admin, '/m/beta-emails/send', { id: '7', versionId: s.approved.id, people: s.people });
  assert.equal(r.status, 200);
  assert.equal(r.body.queued, s.people);
  const rows = await outbox();
  assert.equal(rows.length, s.people);
  assert.ok(rows.every((x) => x.status === 'queued'));
  const rosa = JSON.parse(rows.find((x) => x.profile_id === ids.rosa).data);
  assert.equal(rosa.subject, 'Happy new year. The pilot starts today.', 'the approved words, not the proposed ones');
  assert.ok(rosa.html.includes('Hi Rosa,') && rosa.text.includes('Hi Rosa,'));
  assert.deepEqual(rosa.modules, ['beta_email_send', 'beta_emails']);
  assert.equal(rosa.once, 'beta:7');
  assert.ok(!rows.some((x) => [ids.pilot, ids.revoked, ids.ai, ids.deleted, ids.noEmail, ids.suspended].includes(x.profile_id)));
  assert.equal(sent.length, 0, 'queued, not sent: the outbox sends');
  const again = (await status()).body;
  assert.equal(again.people, 0);
  assert.equal(again.counts.queued, s.people);
  assert.equal((await post(admin, '/m/beta-emails/send', { id: '7', versionId: s.approved.id, people: 0 })).body.code, 'nobody_left');
  assert.equal((await post(admin, '/m/beta-emails/send', { id: '7', versionId: s.approved.id, people: s.people })).body.code, 'nobody_left');
  assert.equal((await outbox()).length, s.people, 'still one each');
  const audit = await w.db.prepare("select detail from audit_log where action = 'onboarding.beta_email_send'").all();
  assert.equal(audit.results.length, 1);
  assert.ok(!audit.results[0].detail.includes('Rosa') && !audit.results[0].detail.includes('@'), 'counts only');
});

test('switching beta_email_send off cancels the ones still waiting; on again, a press queues them again and the outbox sends each once', async () => {
  const people = (await outbox()).length;
  await switchTo('beta_email_send', false);
  assert.equal((await runOutbox()).status, 200);
  const off = await outbox();
  assert.ok(off.every((x) => x.status === 'cancelled' && /switch was turned off/.test(x.last_error)));
  assert.equal(sent.length, 0, 'nothing went while it was off');
  await switchTo('beta_email_send', true);
  const s = (await status()).body;
  assert.equal(s.people, people, 'stopped ones can be sent again');
  assert.equal((await post(admin, '/m/beta-emails/send', { id: '7', versionId: s.approved.id, people })).body.queued, people);
  assert.equal((await runOutbox()).status, 200);
  assert.equal(sent.length, people);
  const toRosa = sent.find((m) => m.htmlContent.includes('Hi Rosa,'));
  assert.equal(toRosa.subject, 'Happy new year. The pilot starts today.');
  assert.equal(toRosa.sender.email, 'hello@example.test', 'from the community address');
  assert.equal(new Set(sent.map((m) => m.to[0].email)).size, people, 'one each');
  assert.equal((await status()).body.counts.sent, people);
  await runOutbox();
  assert.equal(sent.length, people, 'a second run sends nothing more');
  assert.equal((await status()).body.people, 0);
});

test('two presses at the same moment still queue one email each', async () => {
  await w.db.prepare("delete from email_outbox where template = 'module_email'").run();
  const s = (await status()).body;
  const press = () => post(admin, '/m/beta-emails/send', { id: '7', versionId: s.approved.id, people: s.people });
  const [a, b] = await Promise.all([press(), press()]);
  const queued = [a, b].reduce((n, r) => n + (r.body.queued ?? 0), 0);
  assert.equal(queued, s.people);
  const rows = await outbox();
  assert.equal(rows.length, s.people);
  assert.equal(new Set(rows.map((x) => x.profile_id)).size, s.people);
});
