// email_insights (EMAILSEND-003, migration 0074, off to start): sent copies (kept without tokens, drawn with every link
// inert, gone with the card, the account and after 12 months), Brevo's webhook (repeats dropped; the website's
// confirmation matched by tag and recipient) and the Super Admins' daily digest (counts only, one email each, never BCC,
// skipped when nothing was sent, once a day, off with the switch). Brevo is a fake answered here; made-up example.test people.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { emailSeriesFor } from '../src/modules/emailTracking.js';
import { digestCounts, renderDigest } from '../src/modules/emailDigest.js';

const SITE = 'https://ifc-staging.pages.dev';
const SECRET = 'hook-secret-for-tests-0123456789';
const KEYS = { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789', APP_ORIGIN: SITE, BREVO_WEBHOOK_TOKEN: SECRET,
  BREVO_API_KEY: 'xkeysib-test', BREVO_SENDER_EMAIL: 'news@example.test', BREVO_SENDER_NAME: 'Indie Film Collective' };
const calls = [];
const outbound = async (req) => {
  const host = new URL(req.url).hostname;
  let body = null; try { body = JSON.parse(await req.text()); } catch { /* not json */ }
  calls.push({ host, body });
  if (host !== 'api.brevo.com') return new Response('no', { status: 404 });
  return new Response(JSON.stringify({ messageId: `<msg-${calls.length}@brevo>` }), { status: 201, headers: { 'Content-Type': 'application/json' } });
};
const brevoCalls = () => calls.filter((c) => c.host === 'api.brevo.com');

let w; let n = 0;
let boss; let boss2; let mod; let ana;
async function person({ name = 'Test Person', role = 'member', deleted = false } = {}) {
  const id = crypto.randomUUID();
  const token = 'ins' + String(++n).padStart(4, '0') + 'q'.repeat(40);
  const h = 'ins' + n;
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, deleted_at) values (?1, ?2, ?3, ?4, ?5, ?6)')
      .bind(id, `${h}@example.test`, name, h, role, deleted ? new Date().toISOString() : null),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return { id, token, email: `${h}@example.test` };
}
async function card({ email = `copy${++n}@example.test`, first = 'Alex', profileId = null } = {}) {
  const id = crypto.randomUUID();
  await w.db.prepare(`insert into onboarding_signups (id, email, first_name, last_name, role, country, city, why_joining, status, profile_id)
    values (?1, ?2, ?3, 'Rivera', 'Director', 'United States', 'Newark', '["cast_or_crew"]', 'new', ?4)`).bind(id, email, first, profileId).run();
  return id;
}
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const setModule = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?1, ?2)').bind(id, on ? 1 : 0).run();
const invite = async (id) => {
  await w.db.prepare('update onboarding_signups set send_claimed_at = null').run();
  const r = await post(boss, '/admin/onboarding/invite', { signupId: id });
  assert.equal(r.status, 200, JSON.stringify(r.body));
};
const copiesOf = async (id) => (await w.db.prepare('select * from email_sent_copies where signup_id = ?1 order by sent_at').bind(id).all()).results;
const view = (who, id, email = '1', extra = '') => w.call(`/admin/onboarding/email/sent-copy?signupId=${id}&email=${email}${extra}`, { token: who?.token });
const hook = (body) => w.call('/hooks/brevo', { method: 'POST', body, token: SECRET });
const ago = (h) => new Date(Date.now() - h * 3600e3).toISOString();
const event = (email, series, ev, at, extra = {}) => w.db.prepare(`insert into email_events (id, email, series, event, kind, link, message_id, happened_at, created_at)
  values (?1, ?2, ?3, ?4, ?4, ?5, ?6, ?7, ?7)`).bind(crypto.randomUUID(), email, series, ev, extra.link ?? null, extra.msg ?? null, at).run();
const runDaily = () => post(boss, '/senders/run', { cron: '0 9 * * *' });
const digestCalls = () => brevoCalls().filter((c) => (c.body?.tags ?? []).includes('email-digest'));

before(async () => {
  w = await startWorker({ bindings: KEYS, outbound });
  boss = await person({ name: 'Sam Admin', role: 'super_admin' });
  boss2 = await person({ name: 'Riley Owner', role: 'super_admin' });
  await person({ name: 'Gone Admin', role: 'super_admin', deleted: true });
  mod = await person({ name: 'Mo Moderator', role: 'moderator' });
  ana = await person({ name: 'Ana Reyes' });
  await w.db.batch(['onboarding', 'admin_card_v2', 'email_tracking'].map((m) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?1, 1)').bind(m)));
});
after(async () => { await w?.mf.dispose(); });
beforeEach(async () => {
  calls.length = 0;
  await w.db.batch([
    w.db.prepare('delete from newsletter_daily'), w.db.prepare('delete from email_events'), w.db.prepare('delete from email_sent_copies'),
    w.db.prepare('delete from email_digest_runs'), w.db.prepare('delete from email_wording_versions'),
  ]);
  await setModule('email_insights', true);
  await setModule('email_tracking', true);
  await setModule('email_send_controls', false);
});

test('migration 0074: the switch starts off; the copies table keeps no token or link column', async () => {
  const fresh = await startWorker({ bindings: KEYS, outbound });
  try {
    assert.equal((await fresh.db.prepare("select enabled from community_modules where id = 'email_insights'").first()).enabled, 0);
    const cols = (await fresh.db.prepare('pragma table_info(email_sent_copies)').all()).results.map((c) => c.name);
    assert.deepEqual(cols, ['id', 'signup_id', 'series', 'email', 'wording_id', 'wording_version', 'first_name', 'layout', 'message_id', 'sent_at']);
    assert.ok((await fresh.db.prepare('pragma table_info(email_digest_runs)').all()).results.length);
  } finally { await fresh.mf.dispose(); }
});

test('off, a missing row, or email_tracking off: the route is 404, no copy is kept and no digest goes', async () => {
  const id = await card();
  for (const state of ['off', 'missing', 'tracking']) {
    if (state === 'off') await setModule('email_insights', false);
    if (state === 'missing') await w.db.prepare("delete from community_modules where id = 'email_insights'").run();
    if (state === 'tracking') { await setModule('email_insights', true); await setModule('email_tracking', false); }
    assert.equal((await view(boss, id)).status, 404, state);
    await invite(id);
    assert.equal((await copiesOf(id)).length, 0, state);
    await event('someone@example.test', '1', 'sent', ago(1));
    await runDaily();
    assert.equal(digestCalls().length, 0, state);
  }
});

test('permission: only the Super Admin sees a sent copy', async () => {
  const id = await card();
  for (const [who, status] of [[mod, 403], [ana, 403], [null, 401]]) assert.equal((await view(who, id)).status, status);
  assert.equal((await view(boss, 'nope')).status, 400);
  assert.equal((await view(boss, id, 'Z')).status, 400);
});

test('sent copy: kept from the version and the first name, never a token; drawn with every link inert', async () => {
  await setModule('email_send_controls', true);
  const v1 = (await post(boss, '/admin/onboarding/email/wording', { email: '1', subject: 'First words, {{first_name}}',
    blocks: { heading: 'Your spot is *ready*', greeting: 'Hi {{first_name}},', body: 'Version one body.', button: 'Come join us', small: 'For {{link_days}} days.' } })).body.version;
  await post(boss, '/admin/onboarding/email/wording/approve', { email: '1', versionId: v1.id });
  const id = await card({ email: 'nia.copy@example.test', first: 'Nia' });
  await invite(id);
  const [row] = await copiesOf(id);
  assert.deepEqual([row.series, row.email, row.wording_id, row.wording_version, row.first_name, row.layout], ['1', 'nia.copy@example.test', v1.id, 1, 'Nia', 'legacy']);
  assert.match(row.message_id, /^<msg-\d+@brevo>$/);
  const token = (await w.db.prepare('select invite_token from onboarding_signups where id = ?1').bind(id).first()).invite_token;
  assert.ok(token);
  assert.doesNotMatch(JSON.stringify(row), new RegExp(token), 'no join token kept');
  assert.doesNotMatch(JSON.stringify(row), /https?:/, 'no link kept');

  // A newer version is approved later: the copy still shows what was sent.
  const v2 = (await post(boss, '/admin/onboarding/email/wording', { email: '1', subject: 'Second words', blocks: { heading: 'H', greeting: 'Hi {{first_name}},', body: 'Version two body.', button: 'Go', small: 'For {{link_days}} days.' } })).body.version;
  await post(boss, '/admin/onboarding/email/wording/approve', { email: '1', versionId: v2.id });
  const r = await view(boss, id);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.copy.subject, 'First words, Nia');
  assert.match(r.body.copy.html, /Version one body\./);
  assert.doesNotMatch(r.body.copy.html, /href="(?!#")/, 'every link is inert, the unsubscribe link too');
  assert.doesNotMatch(r.body.copy.html, new RegExp(token));
  assert.doesNotMatch(r.body.copy.text, /https?:\/\//);
  assert.equal(r.body.copies.length, 1);
  // Branded layout: drawn the same way, still inert.
  await setModule('email_template_v2', true);
  await invite(id);
  const both = await view(boss, id);
  assert.equal(both.body.copies.length, 2);
  assert.match(both.body.copy.subject, /^Second words$/);
  assert.doesNotMatch(both.body.copy.html, /<a\b[^>]*href="(?!#")/, "every link inert (the font stylesheet is not a link)");
  const older = await view(boss, id, '1', `&copyId=${both.body.copies[1].id}`);
  assert.equal(older.body.copy.subject, 'First words, Nia');
  assert.equal((await view(boss, id, '1', `&copyId=${crypto.randomUUID()}`)).status, 404);
  await setModule('email_template_v2', false);
  assert.equal(brevoCalls().length, 2, 'looking at copies sends nothing');
});

test('copies go with the card, with the account, and after 12 months', async () => {
  const a = await card();
  await invite(a);
  assert.equal((await copiesOf(a)).length, 1);
  assert.equal((await post(boss, '/admin/onboarding/remove', { signup: a })).status, 200);
  assert.equal((await copiesOf(a)).length, 0, 'gone with the card');

  const who = await person({ name: 'Leaving Member' });
  const b = await card({ email: who.email, profileId: who.id });
  await invite(b);
  assert.equal((await copiesOf(b)).length, 1);
  const { eraseStatements } = await import('../src/modules/operations.js');
  await w.db.batch(await eraseStatements({ DB: w.db }, who.id));
  assert.equal((await w.db.prepare('select count(*) as n from email_sent_copies where email = ?1').bind(who.email).first()).n, 0, 'gone with the account');

  await w.db.prepare(`insert into email_sent_copies (id, signup_id, series, email, sent_at) values (?1, null, '1', 'old@example.test', ?2)`)
    .bind(crypto.randomUUID(), new Date(Date.now() - 400 * 86400e3).toISOString()).run();
  await w.db.prepare(`insert into email_sent_copies (id, signup_id, series, email, sent_at) values (?1, null, '1', 'new@example.test', ?2)`).bind(crypto.randomUUID(), ago(1)).run();
  await runDaily();
  assert.deepEqual((await w.db.prepare('select email from email_sent_copies').all()).results.map((r) => r.email), ['new@example.test']);
});

test('account erase: copies kept for its cards go by card id too, whatever address they were sent to', async () => {
  const who = await person({ name: 'Moved Member' });
  const c = await card({ email: who.email, profileId: who.id });
  await invite(c);
  // The card's address was corrected after the email went out, so the copy's address is neither the card's nor the account's.
  await w.db.prepare('update email_sent_copies set email = ?1 where signup_id = ?2').bind('earlier-address@example.test', c).run();
  await w.db.prepare('update onboarding_signups set email = ?1 where id = ?2').bind('corrected-address@example.test', c).run();
  const other = await card({ email: 'earlier-neighbour@example.test' });
  await invite(other);
  assert.equal((await copiesOf(c)).length, 1);
  assert.equal((await copiesOf(c))[0].email, 'earlier-address@example.test');
  const { eraseStatements } = await import('../src/modules/operations.js');
  await w.db.batch(await eraseStatements({ DB: w.db }, who.id));
  assert.equal((await copiesOf(c)).length, 0, 'the copy linked by signup_id is gone');
  assert.equal((await w.db.prepare('select count(*) as n from email_sent_copies where email = ?1').bind('earlier-address@example.test').first()).n, 0);
  assert.equal((await copiesOf(other)).length, 1, 'another card’s copy stays');
});

test('webhook: Brevo sending the same event again keeps one row; the website’s confirmation lands on email 1 by tag and recipient', async () => {
  const one = { event: 'delivered', email: 'Pat.Site@example.test', 'message-id': '<abc@brevo>', date: '2026-12-19 10:00:00', tags: ['front-site-confirmation'] };
  assert.equal((await hook(one)).body.kept, 1);
  assert.equal((await hook(one)).body.kept, 0, 'a repeat is dropped');
  assert.equal((await hook([one, one])).body.kept, 0);
  assert.equal((await hook({ ...one, event: 'opened', tags: ['some-other-tag'] })).body.kept, 0, 'emails outside the series are not kept');
  await hook({ ...one, event: 'click', link: 'https://example.test/join?t=secret#x' });
  const rows = (await w.db.prepare('select * from email_events').all()).results;
  assert.deepEqual(rows.map((r) => [r.email, r.series, r.event]).sort(), [['pat.site@example.test', '0', 'clicked'], ['pat.site@example.test', '0', 'delivered']]);
  assert.equal(rows.find((r) => r.event === 'clicked').link, 'https://example.test/join', 'no query or fragment kept');
  const per = (await emailSeriesFor({ DB: w.db }, ['pat.site@example.test'])).get('pat.site@example.test');
  assert.deepEqual(Object.keys(per), ['0']);
  assert.equal(per['0'].delivered.length, 1);
});

test('digest: counts per email for the last 24 hours, to each Super Admin alone (never BCC), once a day; nothing on an empty day', async () => {
  // Email 2 (id 1) to three people, one twice; email 1 (id 0, the website's) to one; an older send outside the window.
  for (const p of ['a', 'b', 'c']) await event(`${p}@example.test`, '1', 'sent', ago(3));
  await event('a@example.test', '1', 'sent', ago(2));
  await event('a@example.test', '1', 'delivered', ago(2));
  await event('b@example.test', '1', 'delivered', ago(2));
  await event('a@example.test', '1', 'opened', ago(1));
  await event('a@example.test', '1', 'clicked', ago(1), { link: 'https://example.test/join' });
  await event('c@example.test', '1', 'bounced', ago(2));
  await event('d@example.test', '0', 'sent', ago(5));
  await event('d@example.test', '0', 'complained', ago(4));
  await event('old@example.test', '1', 'sent', ago(30));
  const rows = await digestCounts({ DB: w.db });
  assert.deepEqual(rows.map((r) => [r.number, r.name, r.sent, r.delivered, r.opened, r.clicked, r.bounced, r.complained]),
    [['1', 'Sign-up confirmation', 1, 0, 0, 0, 0, 1], ['2', 'Welcome home', 3, 2, 1, 1, 1, 0]]);

  await runDaily();
  const sent = digestCalls();
  assert.deepEqual(sent.map((c) => c.body.to.map((t) => t.email)).sort(), [[boss.email], [boss2.email]].sort(), 'one email each, to the live Super Admins only');
  for (const c of sent) {
    assert.equal(c.body.bcc, undefined, 'never BCC');
    assert.equal(c.body.cc, undefined);
    assert.equal(c.body.subject, `Email digest for ${new Date().toISOString().slice(0, 10)}: 4 sent`);
    assert.match(c.body.textContent, /2 · Welcome home: sent 3, delivered 2, opened 1, clicked 1, bounced 1, spam 0/);
    assert.match(c.body.textContent, /1 · Sign-up confirmation: sent 1, delivered 0, opened 0, clicked 0, bounced 0, spam 1/);
    assert.match(c.body.textContent, /Apple Mail/);
    assert.doesNotMatch(c.body.htmlContent + c.body.textContent, /[abcd]@example\.test/, 'counts only, no addresses');
  }
  const run = await w.db.prepare('select * from email_digest_runs').first();
  assert.deepEqual([run.recipients, run.sends], [2, 4]);
  await runDaily();
  assert.equal(digestCalls().length, 2, 'once a day');

  // An empty day: nothing goes and no run is recorded.
  await w.db.batch([w.db.prepare('delete from email_digest_runs'), w.db.prepare('delete from email_events')]);
  calls.length = 0;
  await runDaily();
  assert.equal(digestCalls().length, 0);
  assert.equal(await w.db.prepare('select 1 from email_digest_runs').first(), null);
});

test('digest words: escaped in the plain layout, branded when the layout is on', () => {
  const rows = [{ series: '1', number: '2', name: 'Welcome <home>', sent: 1, delivered: 1, opened: 0, clicked: 0, bounced: 0, complained: 0 }];
  const plain = renderDigest(rows, { day: '2026-12-19', siteUrl: SITE, v2: false });
  assert.match(plain.html, /Welcome &lt;home&gt;/);
  assert.match(plain.html, /href="https:\/\/ifc-staging\.pages\.dev\/admin\?tab=members"/);
  const branded = renderDigest(rows, { day: '2026-12-19', siteUrl: SITE, v2: true });
  assert.match(branded.html, /Welcome &lt;home&gt;/);
  assert.equal(branded.subject, 'Email digest for 2026-12-19: 1 sent');
});
