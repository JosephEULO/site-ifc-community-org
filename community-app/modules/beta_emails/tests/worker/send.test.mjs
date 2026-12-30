// Sending Founding email 7 (switch beta_email_send) in the real Worker (Miniflare), every migration applied: off until it,
// Pilot emails and Onboarding are on; only the Super Admin, not in View as; only email 7; only its approved words; only
// Founding Members (not Pilot Members, not revoked, not deleted, AI, demo, trashed, suspended or hibernated accounts, not
// without an address, not anyone who unsubscribed or marked an email as spam), checked again when each email's turn
// comes; once each, also when Send is pressed again; an unsubscribe link and header on each; the outbox sends them through
// Brevo (a fake here), keeps 100 of the day's Brevo emails for sign-in codes, and switching beta_email_send off before
// their turn cancels them. Made-up people only.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';
import { routes } from '../../worker/routes.js';
import { foundingAudience, firstNameOf, unsubscribeToken, unsubscribeReady } from '../../worker/send.js';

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
const KEYS = { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789', APP_ORIGIN: 'https://ifc-staging.pages.dev', PUBLIC_URL: 'https://api-staging.example.test',
  BREVO_API_KEY: 'xkeysib-test', BREVO_SENDER_EMAIL: 'support@example.test', UPDATES_SENDER_EMAIL: 'hello@example.test' };
const env = () => ({ DB: w.db, ...KEYS });
const BEFORE = '2026-12-01T12:00:00.000Z';
const AFTER = '2027-01-02T12:00:00.000Z';
const person = async ({ role = 'member', name, createdAt = BEFORE, email, isAi = 0, deleted = false, demo = 0, trashed = false } = {}) => {
  const id = crypto.randomUUID();
  await w.db.prepare(`insert into profiles (id, email, display_name, handle, platform_role, created_at, is_ai, deleted_at, is_demo, trashed_at) values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`)
    .bind(id, email === undefined ? `s.${id.slice(0, 8)}@example.test` : email, name ?? `Pat ${id.slice(0, 4)}`, 'ps' + id.slice(0, 8), role, createdAt, isAi, deleted ? AFTER : null, demo, trashed ? BEFORE : null).run();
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
  w = await startWorker({ bindings: KEYS, outbound });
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
  ids.hibernated = await person({ name: 'Hib Ernated' });
  ids.asleep = await person({ name: 'Sleepy Inactive' });
  ids.demo = await person({ name: 'Dee Mo', demo: 1 });
  ids.trashed = await person({ name: 'Tra Shed', trashed: true });
  ids.spam = await person({ name: 'Spam Reporter', email: 'spam.reporter@example.test' });
  ids.later = await person({ name: 'Lee Later' });
  await w.db.batch([
    w.db.prepare("insert into founding_member_overrides (profile_id, status) values (?1, 'granted')").bind(ids.granted),
    w.db.prepare("insert into founding_member_overrides (profile_id, status) values (?1, 'revoked')").bind(ids.revoked),
    w.db.prepare("insert into member_status (profile_id, state, acted_at) values (?1, 'suspended', ?2)").bind(ids.suspended, BEFORE),
    w.db.prepare("insert into member_status (profile_id, state, acted_at) values (?1, 'hibernated', ?2)").bind(ids.hibernated, BEFORE),
    // Hibernated for inactivity (account_hibernation), the record the rest of the site reads.
    w.db.prepare('insert into member_activity (profile_id, last_active_at, hibernated_at, updated_at) values (?1, ?2, ?2, ?2)').bind(ids.asleep, BEFORE),
    w.db.prepare(`insert into email_events (id, email, series, event, kind, happened_at, created_at) values (?1, 'spam.reporter@example.test', '1', 'complained', 'brevo', ?2, ?2)`)
      .bind(crypto.randomUUID(), BEFORE),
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

const NOT = ['pilot', 'revoked', 'ai', 'deleted', 'noEmail', 'suspended', 'hibernated', 'asleep', 'demo', 'trashed', 'spam'];
test('who it goes to: Founding Members who still want our emails, and nobody else; the panel counts who is left out', async () => {
  const { audience, optedOut, leftOut } = await foundingAudience(env());
  const got = new Set(audience.map((p) => p.id));
  for (const k of ['rosa', 'granted', 'later']) assert.ok(got.has(ids[k]), `${k} gets it`);
  for (const k of NOT) assert.ok(!got.has(ids[k]), `${k} doesn't`);
  assert.equal(optedOut, 1, 'the spam report');
  assert.equal(leftOut, 6, 'spam, suspended, hibernated twice over, demo, trashed (Pilot Members, revoked, deleted, AI and no address are not Founding Members here)');
  assert.equal(audience.find((p) => p.id === ids.rosa).firstName, 'Rosa');
  assert.equal(firstNameOf(''), 'there');
  const s = (await status()).body;
  assert.equal(s.optedOut, 1);
  assert.equal(s.otherLeftOut, 5);
  assert.equal(s.unsubscribeReady, true);
  // No unsubscribe link without the service's address and a signing secret, so Send stays off.
  assert.equal(unsubscribeReady({ ...KEYS, AUTH_SECRET: 'short' }), false);
  assert.equal(unsubscribeReady({ ...KEYS, PUBLIC_URL: '', AUTH_CALLBACK_URL: '' }), false);
  assert.equal(await unsubscribeToken({ AUTH_SECRET: 'short' }, ids.rosa), null);
});

test('nothing goes without approved words; a press must name the approved version and the number of people shown', async () => {
  const s = (await status()).body;
  assert.equal(s.approved, null);
  assert.equal(s.ready, false);
  assert.equal(s.waitingFor, undefined, 'the people are never listed');
  const people = (await foundingAudience(env())).audience.length;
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
  assert.equal(rosa.tag, 'series-7', 'Brevo reports spam and unsubscribes for it to email tracking');
  const link = `https://api-staging.example.test/m/beta-emails/unsubscribe?t=${encodeURIComponent(await unsubscribeToken(env(), ids.rosa))}`;
  assert.equal(rosa.headers['List-Unsubscribe'], `<${link}>`);
  assert.equal(rosa.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
  assert.ok(rosa.html.includes(link.replace(/&/g, '&amp;')) && rosa.text.includes(link), 'an unsubscribe line in the footer');
  assert.ok(!rows.some((x) => NOT.map((k) => ids[k]).includes(x.profile_id)));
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
  // Lee is suspended after the press: checked again at their turn, so it doesn't go to them.
  await w.db.prepare("insert into member_status (profile_id, state, acted_at) values (?1, 'suspended', ?2)").bind(ids.later, BEFORE).run();
  assert.equal((await runOutbox()).status, 200);
  assert.equal(sent.length, people - 1);
  assert.equal((await outbox()).find((x) => x.profile_id === ids.later && x.status !== 'cancelled'), undefined, 'Lee’s was stopped at its turn');
  assert.ok(sent.every((m) => m.headers?.['List-Unsubscribe-Post'] === 'List-Unsubscribe=One-Click'), 'the one-click header goes with each');
  const toRosa = sent.find((m) => m.htmlContent.includes('Hi Rosa,'));
  assert.equal(toRosa.subject, 'Happy new year. The pilot starts today.');
  assert.equal(toRosa.sender.email, 'hello@example.test', 'from the community address');
  assert.equal(new Set(sent.map((m) => m.to[0].email)).size, people - 1, 'one each');
  assert.equal((await status()).body.counts.sent, people - 1);
  await runOutbox();
  assert.equal(sent.length, people - 1, 'a second run sends nothing more');
  assert.equal((await status()).body.people, 0);
  await w.db.prepare('delete from member_status where profile_id = ?1').bind(ids.later).run();
});

test('the unsubscribe link: opening it asks first; the button or a mail app’s one-click records it, and later sends skip them', async () => {
  const t = await unsubscribeToken(env(), ids.rosa);
  const path = `/m/beta-emails/unsubscribe?t=${encodeURIComponent(t)}`;
  const page = await w.mf.dispatchFetch(`https://data.local${path}`);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Stop pilot emails/);
  const events = () => w.db.prepare("select count(*) as n from email_events where event = 'unsubscribed' and email = lower(?1)").bind(`s.${ids.rosa.slice(0, 8)}@example.test`).first();
  assert.equal((await events()).n, 0, 'opening the page changes nothing');
  const forged = await w.mf.dispatchFetch(`https://data.local/m/beta-emails/unsubscribe?t=${ids.rosa}.${'A'.repeat(43)}`, { method: 'POST' });
  assert.equal(forged.status, 200, 'the same page whatever the token');
  assert.equal((await events()).n, 0, 'a forged token records nothing');
  const oneClick = await w.mf.dispatchFetch(`https://data.local${path}`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'List-Unsubscribe=One-Click' });
  assert.equal(oneClick.status, 200);
  assert.match(await oneClick.text(), /won’t get pilot emails/);
  assert.equal((await events()).n, 1);
  const { audience, optedOut } = await foundingAudience(env());
  assert.ok(!audience.some((p) => p.id === ids.rosa), 'skipped from now on');
  assert.equal(optedOut, 2);
});

test('it keeps 100 of the day’s Brevo emails for sign-in codes: below that, module emails wait and the others still go', async () => {
  await w.db.prepare("delete from email_outbox").run();
  sent.length = 0;
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  await w.db.prepare("insert or replace into email_send_counts (day, provider, outcome, n) values (?1, 'brevo', 'sent', 210)").bind(day).run();
  const s = (await status()).body;
  assert.equal((await post(admin, '/m/beta-emails/send', { id: '7', versionId: s.approved.id, people: s.people })).body.queued, s.people);
  await w.db.prepare("insert into email_outbox (template, profile_id, data) values ('lab_received', ?1, '{\"firstName\":\"Mo\"}')").bind(member.id).run();
  const run = (await runOutbox()).body;
  assert.equal(sent.length, 1, 'only the other email went');
  assert.ok(!sent[0].htmlContent.includes('The pilot'), 'and it was not the pilot email');
  assert.ok((await outbox()).every((x) => x.status === 'queued'), 'the pilot emails are still waiting, for tomorrow');
  assert.ok(run.results.every((r) => r.outcome === 'sent'), 'they were not taken in this run, so nothing is held');
  await w.db.prepare("delete from email_send_counts where day = ?1").bind(day).run();
  assert.equal((await runOutbox()).body.sent, s.people, 'with room again they go');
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
