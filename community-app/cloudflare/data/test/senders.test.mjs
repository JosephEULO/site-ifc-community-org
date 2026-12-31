// Piece 11 on the data service: the senders and the scheduled jobs (send-emails, send-newsletter, send-push,
// daily-upkeep, community-guide on a cron), onboarding-invite and onboarding-signup, and the newsletter's one-click
// unsubscribe. Each test names the Edge Function or Supabase function it checks against. Brevo, OneSignal and Turnstile
// are fakes answered inside the test (Miniflare's outboundService); nothing reaches the internet.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { refreshTiers, queueWeeklyDigest, queueHealthAlert, JOBS } from '../src/modules/senders.js';

const SITE = 'https://ifc-staging.pages.dev';
const KEYS = {
  AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789',
  APP_ORIGIN: `${SITE},http://localhost:5173`, FRONT_SITE_ORIGIN: 'https://theindiefilmcollective.org', PUBLIC_URL: 'https://api-staging.example.test',
  BREVO_API_KEY: 'xkeysib-test', BREVO_SENDER_EMAIL: 'news@example.test', BREVO_SENDER_NAME: 'Indie Film Collective',
  ONESIGNAL_APP_ID: 'app-1', ONESIGNAL_API_KEY: 'os_v2_app_key',
  TURNSTILE_SITE_KEY: '0x4AAAAAAAsite', TURNSTILE_SECRET_KEY: '0x4AAAAAAAAAAAAAAAAAAAAAAsecret',
};

// The fakes: every outside call is recorded, and answered by the reply set for its host.
const calls = [];
const replies = {};
const outbound = async (req) => {
  const host = new URL(req.url).hostname;
  const text = await req.text();
  let body = null;
  try { body = JSON.parse(text); } catch { body = text; }
  calls.push({ host, url: req.url, headers: Object.fromEntries(req.headers), body });
  const r = replies[host];
  if (!r) return new Response('no', { status: 404 });
  const [status, json] = typeof r === 'function' ? r(body, calls.filter((c) => c.host === host).length) : r;
  return new Response(JSON.stringify(json), { status, headers: { 'Content-Type': 'application/json' } });
};
const brevoCalls = () => calls.filter((c) => c.host === 'api.brevo.com');
const pushCalls = () => calls.filter((c) => c.host === 'api.onesignal.com');
const BREVO_OK = (_b, i) => [201, { messageId: `<msg-${i}@brevo>` }];

let w; // every key set
let bare; // no keys at all
let n = 0;
async function person(on, { name = 'Test Person', role = 'member', language = null, extra = {}, settings = {} } = {}) {
  const id = crypto.randomUUID();
  const token = 'snd' + String(++n).padStart(4, '0') + 'z'.repeat(40);
  const handle = 'snd' + n;
  await on.db.batch([
    on.db.prepare('insert into profiles (id, email, display_name, handle, platform_role) values (?1, ?2, ?3, ?4, ?5)').bind(id, `${handle}@example.test`, name, handle, role),
    on.db.prepare('insert into account_settings (profile_id, language) values (?1, ?2)').bind(id, language),
    on.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  for (const [k, v] of Object.entries(extra)) await on.db.prepare(`update profiles set ${k} = ?2 where id = ?1`).bind(id, v).run();
  for (const [k, v] of Object.entries(settings)) await on.db.prepare(`update account_settings set ${k} = ?2 where profile_id = ?1`).bind(id, v).run();
  return { id, token, handle, email: `${handle}@example.test` };
}
const post = (on, who, path, body = {}) => on.call(path, { method: 'POST', token: who?.token, body });
const setModule = (on, id, enabled) => on.db.prepare('insert or replace into community_modules (id, enabled) values (?1, ?2)').bind(id, enabled ? 1 : 0).run();
const queue = async (on, template, profileId, data = {}) => (await on.db.prepare('insert into email_outbox (template, profile_id, data) values (?1, ?2, ?3) returning id')
  .bind(template, profileId, JSON.stringify(data)).first()).id;
const outboxRow = (on, id) => on.db.prepare('select * from email_outbox where id = ?1').bind(id).first();
const directEnv = () => ({ DB: w.db, ...KEYS });

let admin; let ana; let bo;

before(async () => {
  w = await startWorker({ bindings: KEYS, outbound });
  bare = await startWorker({ bindings: { AUTH_SECRET: KEYS.AUTH_SECRET } , outbound });
  admin = await person(w, { name: 'Joseph Admin', role: 'super_admin' });
  ana = await person(w, { name: 'Ana Reyes' });
  bo = await person(w, { name: 'Bo Diaz' });
});
after(async () => { await w.mf.dispose(); await bare.mf.dispose(); });
beforeEach(async () => {
  calls.length = 0;
  for (const k of Object.keys(replies)) delete replies[k];
  // Each test starts with an empty outbox and a fresh day.
  await w.db.batch([w.db.prepare('delete from email_outbox'), w.db.prepare('delete from newsletter_daily'), w.db.prepare('delete from push_outbox')]);
});

// send-emails -----------------------------------------------------------------------------------------------------------

test('send-emails: only the Super Admin runs it by hand; without the Brevo keys it touches nothing and says so', async () => {
  assert.equal((await post(w, ana, '/senders/emails/run')).status, 403);
  assert.equal((await post(w, null, '/senders/emails/run')).status, 401);
  const boss = await person(bare, { role: 'super_admin' });
  const someone = await person(bare);
  const id = await queue(bare, 'lab_received', someone.id, { firstName: 'Some' });
  const r = await post(bare, boss, '/senders/emails/run');
  assert.equal(r.status, 503);
  assert.deepEqual(r.body, { error: 'Not connected yet: Brevo. Its keys are set in the data service’s settings in the Cloudflare dashboard.', connected: false, waiting: 1 });
  assert.equal((await outboxRow(bare, id)).status, 'queued');
  assert.equal(brevoCalls().length, 0);
});

test('send-emails: each waiting email is rendered with the copied templates in the member’s language and sent through Brevo (send-emails, email_in_member_language)', async () => {
  replies['api.brevo.com'] = BREVO_OK;
  const es = await person(w, { name: 'Eva Soto', language: 'es' });
  const a = await queue(w, 'lab_received', ana.id, { firstName: 'Ana' });
  const b = await queue(w, 'lab_approved', es.id, { firstName: 'Eva', message: 'Bienvenida' });
  const r = await post(w, admin, '/senders/emails/run');
  assert.equal(r.status, 200);
  assert.equal(r.body.sent, 2);
  assert.deepEqual(r.body.results.map((x) => [x.id, x.outcome]), [[a, 'sent'], [b, 'sent']]);
  const [first, second] = brevoCalls();
  assert.equal(first.headers['api-key'], 'xkeysib-test');
  assert.deepEqual(first.body.sender, { email: 'news@example.test', name: 'Indie Film Collective' });
  assert.deepEqual(first.body.to, [{ email: ana.email }]);
  assert.equal(first.body.subject, 'We got your Indie Film Lab application');
  assert.match(first.body.textContent, /^Hi Ana,/);
  assert.match(first.body.textContent, new RegExp(`${SITE}/lab/apply`), 'links use APP_ORIGIN’s first address');
  assert.match(first.body.htmlContent, /<p style="margin:0 0 16px">Hi Ana,<\/p>/);
  assert.deepEqual(first.body.tags, ['lab_received']);
  assert.equal(second.body.subject, 'Ya estás dentro: te damos la bienvenida a Indie Film Lab', 'the member’s language while Languages is on');
  const row = await outboxRow(w, a);
  assert.equal(row.status, 'sent');
  assert.equal(row.provider_message_id, '<msg-1@brevo>');
  assert.equal(row.attempts, 1);
  assert.ok(row.sent_at);
  // Languages off: English.
  await setModule(w, 'languages', false);
  await queue(w, 'lab_approved', es.id, { firstName: 'Eva' });
  await post(w, admin, '/senders/emails/run');
  assert.equal(brevoCalls()[2].body.subject, 'You’re in: welcome to Indie Film Lab');
  await w.db.prepare("delete from community_modules where id = 'languages'").run();
});

test('send-emails: a member invite added on Cloudflare links to the sign-in page; one sent again gets a one-time link that works (send-emails prepare, issue_member_invite_token)', async () => {
  replies['api.brevo.com'] = BREVO_OK;
  const cy = await person(w, { name: 'Cy Ward' });
  const dee = await person(w, { name: 'Dee Lane' });
  const gone = await person(w, { name: 'Ed Gone' });
  await w.db.batch([
    w.db.prepare('insert into member_invites (profile_id, invited_by, expires_at) values (?1, ?2, ?3)').bind(cy.id, admin.id, new Date(Date.now() + 86400e3).toISOString()),
    w.db.prepare('insert into member_invites (profile_id, invited_by, expires_at) values (?1, ?2, ?3)').bind(dee.id, admin.id, new Date(Date.now() + 86400e3).toISOString()),
    w.db.prepare('insert into member_invites (profile_id, invited_by, expires_at, accepted_at) values (?1, ?2, ?3, ?3)').bind(gone.id, admin.id, new Date().toISOString()),
  ]);
  const code = await queue(w, 'member_invite', cy.id, { firstName: 'Cy', inviterName: 'Joseph Admin', signInWith: 'email_code' });
  const link = await queue(w, 'member_invite', dee.id, { firstName: 'Dee', inviterName: 'Joseph Admin', again: true });
  const used = await queue(w, 'member_invite', gone.id, { firstName: 'Ed' });
  const r = await post(w, admin, '/senders/emails/run');
  assert.deepEqual(r.body.results.map((x) => x.outcome), ['sent', 'sent', 'cancelled']);
  const [mailCy, mailDee] = brevoCalls();
  assert.equal(mailCy.body.subject, 'You’re invited to the Indie Film Collective');
  assert.match(mailCy.body.textContent, /Joseph Admin has added you to the Indie Film Collective/);
  assert.match(mailCy.body.textContent, new RegExp(`Sign in with this email address here: ${SITE}/sign-in\n`));
  assert.doesNotMatch(mailCy.body.textContent, /password here|choose your password/i);
  assert.equal((await w.db.prepare('select token_hash, send_count from member_invites where profile_id = ?1').bind(cy.id).first()).token_hash, null, 'no link is made for a code sign-in');
  assert.equal(mailDee.body.subject, 'Your invite to the Indie Film Collective (sent again)');
  const m = /Open your invite here: (\S+)/.exec(mailDee.body.textContent);
  assert.ok(m, mailDee.body.textContent);
  const url = new URL(m[1]);
  assert.equal(url.origin + url.pathname, `${SITE}/accept-invite`);
  const inv = await w.db.prepare('select token_hash, send_count, expires_at from member_invites where profile_id = ?1').bind(dee.id).first();
  assert.equal(inv.token_hash, await sha256Hex(url.searchParams.get('code')), 'only the code’s hash is kept');
  assert.equal(inv.send_count, 1);
  const accepted = await w.call('/member-invites/accept', { method: 'POST', body: { code: url.searchParams.get('code') } });
  assert.equal(accepted.body.result, 'ok', 'the emailed link signs them in');
  assert.equal((await outboxRow(w, used)).last_error, 'Nothing to send any more (the invite was used or cancelled).');
  assert.equal((await outboxRow(w, code)).status, 'sent');
  assert.equal((await outboxRow(w, link)).status, 'sent');
});

test('send-emails: a guide email carries a one-click unsubscribe link made now; deleted and AI accounts are cancelled; an unknown template fails', async () => {
  replies['api.brevo.com'] = BREVO_OK;
  const deleted = await person(w, { extra: { deleted_at: '2026-01-01T00:00:00Z' } });
  const ai = await person(w, { extra: { is_ai: 1 } });
  const g = await queue(w, 'guide_note', ana.id, { firstName: 'Ana', message: 'A note from the guide.', guideName: 'Maya' });
  const d = await queue(w, 'lab_received', deleted.id);
  const a = await queue(w, 'lab_received', ai.id);
  const u = await queue(w, 'nope_template', ana.id);
  await post(w, admin, '/senders/emails/run');
  const [mail] = brevoCalls();
  assert.equal(brevoCalls().length, 1);
  const m = /Unsubscribe in one click: (\S+)/.exec(mail.body.textContent);
  assert.ok(m);
  const token = new URL(m[1]).searchParams.get('token');
  assert.equal(new URL(m[1]).pathname, '/unsubscribe');
  assert.equal(mail.body.headers['List-Unsubscribe'], `<${m[1]}>`);
  assert.ok(await w.db.prepare('select 1 from guide_unsubscribes where token_hash = ?1 and profile_id = ?2').bind(await sha256Hex(token), ana.id).first());
  assert.match(mail.body.textContent, /Maya \(AI\)\nThe Indie Film Collective’s community guide/);
  assert.deepEqual([(await outboxRow(w, d)).status, (await outboxRow(w, d)).last_error], ['cancelled', 'No address for this member.']);
  assert.equal((await outboxRow(w, a)).status, 'cancelled');
  assert.deepEqual([(await outboxRow(w, u)).status, (await outboxRow(w, u)).last_error], ['failed', 'Unknown email template.']);
  assert.equal((await outboxRow(w, g)).status, 'sent');
});

test('send-emails: a refused address fails just that email; five in a row stop the run; a wrong key or a full day keeps the rest waiting (sendBrevoEmail rules)', async () => {
  replies['api.brevo.com'] = [400, { code: 'invalid_parameter', message: 'email is not valid' }];
  const ids = [];
  for (let i = 0; i < 7; i++) ids.push(await queue(w, 'lab_received', ana.id));
  const r = await post(w, admin, '/senders/emails/run');
  assert.equal(brevoCalls().length, 5);
  assert.match(r.body.stopped, /^5 emails in a row were refused, so the rest wait\. Last answer: Brevo answered 400: email is not valid/);
  const rows = await Promise.all(ids.map((id) => outboxRow(w, id)));
  assert.deepEqual(rows.map((x) => x.status), ['failed', 'failed', 'failed', 'failed', 'failed', 'queued', 'queued']);
  assert.equal(rows[0].last_error, 'Brevo answered 400: email is not valid');
  calls.length = 0;
  replies['api.brevo.com'] = [401, { message: 'Key not found' }];
  const r2 = await post(w, admin, '/senders/emails/run');
  assert.equal(brevoCalls().length, 1);
  assert.deepEqual(r2.body.results, [{ id: ids[5], outcome: 'waiting', error: 'Brevo answered 401: Key not found. Check the Brevo key in the data service’s settings.' }]);
  const stillWaiting = await outboxRow(w, ids[5]);
  assert.deepEqual([stillWaiting.status, stillWaiting.attempts], ['queued', 1]);
  assert.equal((await outboxRow(w, ids[6])).attempts, 0, 'the rest weren’t tried');
  // Brevo's 300 a day are shared with the newsletter, confirm emails and onboarding invites.
  calls.length = 0;
  replies['api.brevo.com'] = BREVO_OK;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  await w.db.prepare('insert into newsletter_daily (day, sent, confirms, invites) values (?1, 280, 10, 9)').bind(today).run();
  const r3 = await post(w, admin, '/senders/emails/run');
  assert.equal(r3.body.sent, 1);
  assert.equal(r3.body.stopped, 'Today’s 300 emails through Brevo are used up, so the rest wait for tomorrow.');
  assert.equal((await outboxRow(w, ids[6])).status, 'queued');
});

// send-newsletter -------------------------------------------------------------------------------------------------------

async function newsletterIssue(on, { subject = 'November news', body = 'Hello there.\n\nSee https://example.test/a.', cards = [] } = {}) {
  const id = crypto.randomUUID();
  await on.db.prepare("insert into newsletter_issues (id, subject, body, status, cards, created_by) values (?1, ?2, ?3, 'sending', ?4, ?5)")
    .bind(id, subject, body, JSON.stringify(cards), admin.id).run();
  return id;
}
const deliver = async (on, issue, { profile = null, subscriber = null, test: isTest = false } = {}) => (await on.db.prepare(
  'insert into newsletter_deliveries (issue_id, profile_id, subscriber_id, is_test) values (?1, ?2, ?3, ?4) returning id').bind(issue, profile, subscriber, isTest ? 1 : 0).first()).id;
const delivery = (on, id) => on.db.prepare('select * from newsletter_deliveries where id = ?1').bind(id).first();

test('send-newsletter: off without the module or the keys (newsletter_claim_batch: off)', async () => {
  const boss = await person(bare, { role: 'super_admin' });
  assert.deepEqual((await post(bare, boss, '/senders/newsletter/run')).body, { error: 'Not connected yet: Brevo. Its keys are set in the data service’s settings in the Cloudflare dashboard.', connected: false });
  await setModule(w, 'newsletter', false);
  const r = await post(w, admin, '/senders/newsletter/run');
  assert.deepEqual(r.body, { claimed: 0, sent: 0, failed: 0, stopped: null, reason: 'off' });
});

test('send-newsletter: tests first, then members and confirmed visitors, each in their language with the issue’s cards, the one-click unsubscribe and the counts (send-newsletter, newsletter_claim_batch, newsletter_mark, newsletter_issue_cards)', async () => {
  await setModule(w, 'newsletter', true);
  replies['api.brevo.com'] = BREVO_OK;
  const fr = await person(w, { name: 'Fleur Martin', language: 'fr' });
  const no = await person(w, { name: 'No Thanks', settings: { newsletter_opt_in: 0 } });
  const postId = crypto.randomUUID();
  await w.db.prepare("insert into posts (id, author_id, visibility, body) values (?1, ?2, 'public', 'Shot on a phone\nA whole short film, start to finish.')").bind(postId, ana.id).run();
  const hidden = crypto.randomUUID();
  await w.db.prepare("insert into posts (id, author_id, visibility, body) values (?1, ?2, 'members', 'Members only')").bind(hidden, ana.id).run();
  const issue = await newsletterIssue(w, { cards: [
    { kind: 'post', id: postId, title: 'Shot on a phone', summary: 'A whole short film, start to finish.', by: 'Ana Reyes', date: '2026-11-01T00:00:00Z', link: `/posts/${postId}` },
    { kind: 'post', id: hidden, title: 'Members only', date: '2026-11-01T00:00:00Z', link: `/posts/${hidden}` },
  ] });
  const visitorId = crypto.randomUUID();
  await w.db.prepare("insert into newsletter_subscribers (id, email, confirmed_at, lang) values (?1, 'visitor@example.test', ?2, 'es')").bind(visitorId, new Date().toISOString()).run();
  const dFr = await deliver(w, issue, { profile: fr.id });
  const dNo = await deliver(w, issue, { profile: no.id });
  const dVisitor = await deliver(w, issue, { subscriber: visitorId });
  const dTest = await deliver(w, issue, { profile: admin.id, test: true });
  const r = await post(w, admin, '/senders/newsletter/run');
  assert.deepEqual(r.body, { claimed: 3, sent: 3, failed: 0, stopped: null, reason: null });
  const mails = brevoCalls();
  assert.deepEqual(mails.map((m) => m.body.to[0].email), [admin.email, fr.email, 'visitor@example.test'], 'the test copy goes first');
  assert.equal(mails[0].body.subject, '[Test] November news');
  assert.deepEqual(mails[0].body.to[0].name, 'Joseph Admin');
  assert.equal(mails[2].body.to[0].name, undefined, 'a visitor has no name');
  assert.deepEqual(mails[1].body.tags, ['newsletter']);
  assert.match(mails[1].body.htmlContent, /<html lang="fr">/);
  assert.match(mails[1].body.htmlContent, /Vous recevez ceci parce que vous êtes membre/, 'a member’s first newsletter opens with why they get it, in French');
  assert.match(mails[1].body.htmlContent, /Shot on a phone/);
  assert.doesNotMatch(mails[1].body.htmlContent, /Members only/, 'a card that is no longer public is left out');
  assert.match(mails[2].body.textContent, /Recibes esto porque te suscribiste al boletín/);
  const unsub = mails[1].body.headers['List-Unsubscribe'];
  const m = /^<(https:\/\/api-staging\.example\.test\/newsletter\/one-click\?token=([0-9a-f]{64}))>, <(https:\/\/ifc-staging\.pages\.dev\/newsletter\/unsubscribe\?token=\2)>$/.exec(unsub);
  assert.ok(m, unsub);
  assert.equal(mails[1].body.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
  assert.deepEqual((await delivery(w, dNo)).status, 'skipped', 'someone who said no since is skipped');
  for (const id of [dFr, dVisitor, dTest]) assert.equal((await delivery(w, id)).status, 'sent');
  assert.equal((await delivery(w, dFr)).provider_message_id, '<msg-2@brevo>');
  const iss = await w.db.prepare('select status, sent, failed, finished_at from newsletter_issues where id = ?1').bind(issue).first();
  assert.deepEqual([iss.status, iss.sent, iss.failed], ['sent', 2, 0], 'the test copy doesn’t count; the issue is finished');
  assert.ok(iss.finished_at);
  assert.equal((await w.db.prepare('select sent from newsletter_daily').first()).sent, 3);

  // The one-click unsubscribe: a plain visit is sent to the site's page; only a POST acts.
  const visit = await w.call(`/newsletter/one-click?token=${m[2]}`);
  assert.equal(visit.status, 303);
  assert.equal(visit.headers.get('Location'), `${SITE}/newsletter/unsubscribe?token=${m[2]}`);
  assert.equal((await w.db.prepare('select newsletter_opt_in from account_settings where profile_id = ?1').bind(fr.id).first()).newsletter_opt_in, 1);
  const bad = await w.call('/newsletter/one-click?token=abc', { method: 'POST' });
  assert.deepEqual([bad.status, bad.text], [400, 'That link isn’t complete.']);
  const click = await w.mf.dispatchFetch(`https://data.local/newsletter/one-click?token=${m[2]}`, { method: 'POST', body: 'List-Unsubscribe=One-Click', headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
  assert.deepEqual([click.status, await click.text()], [200, 'You’re unsubscribed from the Indie Film Collective newsletter.']);
  assert.equal((await w.db.prepare('select newsletter_opt_in from account_settings where profile_id = ?1').bind(fr.id).first()).newsletter_opt_in, 0);
  const again = await w.call(`/newsletter/one-click?token=${'f'.repeat(64)}`, { method: 'POST' });
  assert.deepEqual([again.status, again.text], [400, 'That link didn’t work.']);
});

test('send-newsletter: never more than the daily cap; Brevo turning the run away keeps the emails waiting (newsletter_claim_batch room, newsletter_mark retry)', async () => {
  await setModule(w, 'newsletter', true);
  replies['api.brevo.com'] = BREVO_OK;
  await w.db.prepare('insert or replace into service_settings (id, newsletter_daily_cap) values (1, 2)').run();
  const issue = await newsletterIssue(w, { subject: 'Capped' });
  const people = [await person(w), await person(w), await person(w)];
  const ids = [];
  for (const p of people) ids.push(await deliver(w, issue, { profile: p.id }));
  const r = await post(w, admin, '/senders/newsletter/run');
  assert.equal(r.body.claimed, 2);
  assert.equal((await delivery(w, ids[2])).status, 'queued');
  const r2 = await post(w, admin, '/senders/newsletter/run');
  assert.deepEqual([r2.body.claimed, r2.body.reason], [0, 'daily_cap']);
  await w.db.prepare('delete from newsletter_daily').run();
  await w.db.prepare('update service_settings set newsletter_daily_cap = 280').run();
  calls.length = 0;
  replies['api.brevo.com'] = [429, { message: 'Too many requests' }];
  const r3 = await post(w, admin, '/senders/newsletter/run');
  assert.deepEqual([r3.body.claimed, r3.body.sent, r3.body.stopped], [1, 0, 'Brevo answered 429: Too many requests']);
  const d = await delivery(w, ids[2]);
  assert.deepEqual([d.status, d.last_error, d.claimed_at], ['queued', 'Brevo answered 429: Too many requests', null]);
  assert.equal((await w.db.prepare('select status from newsletter_issues where id = ?1').bind(issue).first()).status, 'sending');
});

// send-push -------------------------------------------------------------------------------------------------------------

const queuePush = async (on, profileId, { link = '/notifications', body = 'Ana mentioned you', createdAt = new Date().toISOString(), status = 'queued', attempts = 0 } = {}) =>
  (await on.db.prepare("insert into push_outbox (profile_id, heading, body, link, created_at, status, attempts) values (?1, 'Indie Film Collective', ?2, ?3, ?4, ?5, ?6) returning id")
    .bind(profileId, body, link, createdAt, status, attempts).first()).id;
const pushRow = (id) => w.db.prepare('select * from push_outbox where id = ?1').bind(id).first();

test('send-push: off without the module or the keys; each push goes to the member’s devices through OneSignal (send-push, push_claim_batch, push_mark)', async () => {
  const boss = await person(bare, { role: 'super_admin' });
  assert.deepEqual((await post(bare, boss, '/senders/push/run')).body, { error: 'Not connected yet: OneSignal. Its keys are set in the data service’s settings in the Cloudflare dashboard.', connected: false });
  await setModule(w, 'push_notifications', false);
  assert.equal((await post(w, admin, '/senders/push/run')).body.reason, 'off');
  await setModule(w, 'push_notifications', true);
  replies['api.onesignal.com'] = [200, { id: 'notif-1' }];
  const on = await person(w, { settings: { push_opt_in: 1 } });
  const off = await person(w);
  const trashed = await person(w, { settings: { push_opt_in: 1 }, extra: { trashed_at: '2026-01-01T00:00:00Z' } });
  const a = await queuePush(w, on.id, { link: '/posts/abc?x=1' });
  const b = await queuePush(w, on.id, { link: '//evil' });
  const c = await queuePush(w, off.id);
  const d = await queuePush(w, trashed.id);
  const old = await queuePush(w, on.id, { createdAt: new Date(Date.now() - 2 * 86400e3).toISOString() });
  const r = await post(w, admin, '/senders/push/run');
  assert.deepEqual([r.body.claimed, r.body.sent, r.body.failed, r.body.stopped], [2, 2, 0, null]);
  const [first, second] = pushCalls();
  assert.equal(first.headers.authorization, 'Key os_v2_app_key');
  assert.deepEqual(first.body, { app_id: 'app-1', target_channel: 'push', include_aliases: { external_id: [on.id] }, headings: { en: 'Indie Film Collective' },
    contents: { en: 'Ana mentioned you' }, url: `${SITE}/posts/abc?x=1`, web_push_topic: '/posts/abc?x=1' });
  assert.equal(second.body.url, `${SITE}/notifications`, 'only addresses inside the site');
  for (const id of [a, b]) assert.equal((await pushRow(id)).status, 'sent');
  assert.equal((await pushRow(a)).attempts, 1);
  assert.equal((await pushRow(c)).status, 'skipped', 'they turned push off since');
  assert.equal((await pushRow(d)).status, 'skipped', 'they went to the trash since');
  assert.deepEqual([(await pushRow(old)).status, (await pushRow(old)).last_error], ['skipped', 'Too old to send']);
});

test('send-push: no device fails that push; OneSignal down sends it back to the queue, and the third try fails it; old pushes are pruned (push_mark, prune_push_outbox)', async () => {
  await setModule(w, 'push_notifications', true);
  const on = await person(w, { settings: { push_opt_in: 1 } });
  replies['api.onesignal.com'] = [200, {}];
  const a = await queuePush(w, on.id);
  await post(w, admin, '/senders/push/run');
  assert.deepEqual([(await pushRow(a)).status, (await pushRow(a)).last_error], ['failed', 'The member has no device signed up for notifications any more.']);
  replies['api.onesignal.com'] = [503, { errors: ['down'] }];
  const b = await queuePush(w, on.id);
  const c = await queuePush(w, on.id);
  const r = await post(w, admin, '/senders/push/run');
  assert.equal(pushCalls().length, 2, 'the run stops at the first 503');
  assert.equal(r.body.stopped, 'OneSignal answered 503: ["down"]');
  for (const id of [b, c]) assert.deepEqual([(await pushRow(id)).status, (await pushRow(id)).last_error], ['queued', 'OneSignal answered 503: ["down"]']);
  await post(w, admin, '/senders/push/run');
  await post(w, admin, '/senders/push/run');
  assert.deepEqual([(await pushRow(b)).status, (await pushRow(b)).attempts], ['failed', 3]);
  const ancient = await queuePush(w, on.id, { createdAt: new Date(Date.now() - 31 * 86400e3).toISOString(), status: 'sent' });
  const { prunePushOutbox } = await import('../src/modules/senders.js');
  assert.equal(await prunePushOutbox(directEnv()), 1);
  assert.equal(await pushRow(ancient), null);
});

// daily-upkeep ----------------------------------------------------------------------------------------------------------

test('daily-upkeep: the retention run, tiers whose grant or subscription ended, the health alert at most once in 20 hours (run_retention, refresh_tiers, queue_health_alert)', async () => {
  const later = new Date(Date.now() + 86400e3).toISOString();
  const earlier = new Date(Date.now() - 86400e3).toISOString();
  const ended = await person(w, { name: 'Grant Ended', extra: { tier: 'filmmaker' } });
  const granted = await person(w, { name: 'Grant Active' });
  const paying = await person(w, { name: 'Pays Monthly' });
  const lapsed = await person(w, { name: 'Grace Over', extra: { tier: 'talent' } });
  await w.db.batch([
    w.db.prepare("insert into tier_grants (profile_id, tier, ends_at) values (?1, 'filmmaker', ?2)").bind(ended.id, earlier),
    w.db.prepare("insert into tier_grants (profile_id, tier, ends_at) values (?1, 'studio', ?2)").bind(granted.id, later),
    w.db.prepare("insert into subscriptions (profile_id, stripe_subscription_id, tier, status) values (?1, 'sub_1', 'storyteller', 'active')").bind(paying.id),
    w.db.prepare("insert into subscriptions (profile_id, stripe_subscription_id, tier, status, grace_until) values (?1, 'sub_2', 'talent', 'past_due', ?2)").bind(lapsed.id, earlier),
  ]);
  // A failed email this week means site health needs a look. (Backups are no longer in this email: backup-check
  // sends its own alert, once per stale spell; see backup-watch.test.mjs.)
  await w.db.prepare("insert into email_outbox (template, profile_id, data, status, created_at) values ('lab_received', ?1, '{}', 'failed', ?2)")
    .bind(ana.id, new Date().toISOString()).run();
  const r = await post(w, admin, '/senders/daily/run');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.errors, []);
  assert.equal(typeof r.body.removed.trash, 'number', 'operations.js runUpkeep ran');
  assert.ok(await w.db.prepare('select 1 from retention_runs where by_hand = 0').first());
  assert.equal(r.body.tiersRefreshed, 4);
  const tier = async (p) => (await w.db.prepare('select tier from profiles where id = ?1').bind(p.id).first()).tier;
  assert.deepEqual([await tier(ended), await tier(granted), await tier(paying), await tier(lapsed)], ['community', 'studio', 'storyteller', 'community']);
  const line = await w.db.prepare("select actor_id, summary, detail from audit_log where area = 'billing' and summary like 'Tier for Grant Ended%'").first();
  assert.deepEqual([line.actor_id, line.summary, JSON.parse(line.detail)], [null, 'Tier for Grant Ended is now community', 'Was filmmaker.']);
  // One email to the Super Admin; no backup line in it.
  assert.equal(r.body.health.queued, true);
  assert.ok(r.body.health.alerts.includes('1 emails failed to send this week.'));
  assert.ok(!r.body.health.alerts.some((a) => /backup/i.test(a)), 'backups are left to backup-check');
  const alert = await w.db.prepare("select profile_id, data from email_outbox where template = 'health_alert'").all();
  assert.deepEqual(alert.results.map((x) => x.profile_id), [admin.id]);
  assert.deepEqual(JSON.parse(alert.results[0].data), { firstName: 'Joseph', alerts: r.body.health.alerts });
  assert.equal((await refreshTiers(directEnv())), 0, 'nothing left to change');
  assert.equal((await queueHealthAlert(directEnv())).queued, false, 'at most once in 20 hours');
});

test('weekly digest: each Weekly member gets the posts and events they can see; nobody gets an empty one; once a week (queue_weekly_digest)', async () => {
  const author = await person(w, { name: 'Author Person' });
  const reader = await person(w, { name: 'Rae Reader' });
  const crew = await person(w, { name: 'Crew Member' });
  const quiet = await person(w, { name: 'Quiet', settings: { email_digest: 'never' } });
  const space = crypto.randomUUID();
  await w.db.prepare("insert into spaces (id, slug, name, visibility, kind) values (?1, 'crewroom', 'Crew Room', 'private', 'group')").bind(space).run();
  await w.db.prepare('insert into space_members (space_id, profile_id) values (?1, ?2)').bind(space, crew.id).run();
  const popular = crypto.randomUUID(); const plain = crypto.randomUUID(); const inSpace = crypto.randomUUID(); const old = crypto.randomUUID();
  await w.db.batch([
    w.db.prepare("insert into posts (id, author_id, visibility, body, created_at) values (?1, ?2, 'public', 'Big   news\nabout films', ?3)").bind(popular, author.id, new Date(Date.now() - 3600e3).toISOString()),
    w.db.prepare("insert into posts (id, author_id, visibility, body) values (?1, ?2, 'members', 'A quieter post')").bind(plain, author.id),
    w.db.prepare("insert into posts (id, author_id, space_id, visibility, body) values (?1, ?2, ?3, 'space', 'Crew only')").bind(inSpace, author.id, space),
    w.db.prepare("insert into posts (id, author_id, visibility, body, created_at) values (?1, ?2, 'public', 'Old', ?3)").bind(old, author.id, new Date(Date.now() - 9 * 86400e3).toISOString()),
    w.db.prepare("insert into reactions (post_id, profile_id, kind) values (?1, ?2, 'applause')").bind(popular, reader.id),
    w.db.prepare("insert into events (id, title, kind, starts_at, location, summary) values ('ev1', 'Screening night', 'screening', ?1, 'Brooklyn', 'Films')").bind(new Date(Date.now() + 3 * 86400e3).toISOString()),
  ]);
  await w.db.prepare("delete from email_outbox where template = 'weekly_digest'").run();
  await w.db.prepare('delete from digest_runs').run();
  const queued = await queueWeeklyDigest(directEnv());
  const rows = (await w.db.prepare("select profile_id, data from email_outbox where template = 'weekly_digest'").all()).results;
  const dataOf = (p) => JSON.parse(rows.find((r) => r.profile_id === p.id)?.data ?? 'null');
  assert.equal(dataOf(quiet), null);
  const r = dataOf(reader);
  assert.equal(r.firstName, 'Rae');
  const mine = (list) => list.map((p) => p.id).filter((x) => [popular, plain, inSpace, old].includes(x));
  assert.deepEqual(mine(r.posts), [popular, plain], 'most reactions and comments first; nothing older than a week; not a Space they aren’t in');
  assert.equal(r.posts[0].id, popular, 'the post with a reaction leads');
  assert.equal(r.posts[0].excerpt, 'Big news about films');
  assert.deepEqual(r.events, [{ id: 'ev1', title: 'Screening night', startsAt: r.events[0].startsAt, location: 'Brooklyn' }]);
  assert.match(r.weekOf, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(dataOf(crew).posts.some((p) => p.id === inSpace), 'a Space member sees its posts');
  assert.deepEqual(mine(dataOf(author)?.posts ?? []), [], 'not their own posts');
  assert.equal(queued, rows.length);
  assert.equal(await queueWeeklyDigest(directEnv()), 0, 'once a week');
  // The digest email renders with the copied template.
  replies['api.brevo.com'] = BREVO_OK;
  await w.db.prepare("update email_outbox set status = 'cancelled' where template <> 'weekly_digest'").run();
  await post(w, admin, '/senders/emails/run');
  const mail = brevoCalls().find((c) => c.body.to[0].email === reader.email);
  assert.equal(mail.body.subject, 'This week in the Indie Film Collective');
  assert.match(mail.body.textContent, new RegExp(`- Big news about films ${SITE}/posts/${popular}`));
});

test('weekly digest: demo items follow the Demo Content switch; hidden, trashed and switched-off events never appear', async () => {
  const setModule = (id, on) => w.db.prepare('insert into community_modules (id, enabled) values (?1, ?2) on conflict (id) do update set enabled = excluded.enabled').bind(id, on ? 1 : 0).run();
  await setModule('demo_content', true);
  await setModule('challenges', false);
  const reader = await person(w, { name: 'Dana Digest' });
  const realAuthor = await person(w, { name: 'Real Author' });
  const demoAuthor = await person(w, { name: 'Demo Author' });
  await w.db.prepare('update profiles set is_demo = 1 where id = ?1').bind(demoAuthor.id).run();
  const [demoSpace, goneSpace, quietSpace] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
  const soon = (d) => new Date(Date.now() + d * 86400e3).toISOString();
  await w.db.batch([
    w.db.prepare("insert into spaces (id, slug, name, visibility, kind, is_demo) values (?1, 'dg-demo', 'Demo Room', 'public', 'group', 1)").bind(demoSpace),
    w.db.prepare("insert into spaces (id, slug, name, visibility, kind, trashed_at) values (?1, 'dg-gone', 'Gone Room', 'public', 'group', ?2)").bind(goneSpace, new Date().toISOString()),
    w.db.prepare("insert into spaces (id, slug, name, visibility, kind) values (?1, 'dg-quiet', 'Quiet Room', 'public', 'group')").bind(quietSpace),
    w.db.prepare("insert into space_modules (space_id, module_id, enabled) values (?1, 'events', 0)").bind(quietSpace),
    w.db.prepare("insert into events (id, title, kind, starts_at, location, summary) values ('dg-real', 'Testville Table Read', 'screening', ?1, 'Testville', 'Real')").bind(soon(2)),
    w.db.prepare("insert into events (id, title, kind, starts_at, location, summary, is_demo) values ('dg-demo', 'Indie Shorts Screening', 'screening', ?1, 'Brooklyn', 'Demo', 1)").bind(soon(3)),
    w.db.prepare("insert into events (id, title, kind, starts_at, location, summary, space_id) values ('dg-in-demo-space', 'Demo Room Night', 'screening', ?1, 'Testville', 'x', ?2)").bind(soon(3), demoSpace),
    w.db.prepare("insert into events (id, title, kind, starts_at, location, summary, space_id) values ('dg-in-gone-space', 'Gone Room Night', 'screening', ?1, 'Testville', 'x', ?2)").bind(soon(3), goneSpace),
    w.db.prepare("insert into events (id, title, kind, starts_at, location, summary, space_id) values ('dg-events-off', 'Quiet Room Night', 'screening', ?1, 'Testville', 'x', ?2)").bind(soon(3), quietSpace),
    w.db.prepare("insert into events (id, title, kind, starts_at, location, summary, status) values ('dg-cancelled', 'Called Off', 'screening', ?1, 'Testville', 'x', 'cancelled')").bind(soon(3)),
    w.db.prepare("insert into events (id, title, kind, starts_at, location, summary, trashed_at) values ('dg-trashed', 'Trashed Night', 'screening', ?1, 'Testville', 'x', ?2)").bind(soon(3), new Date().toISOString()),
    w.db.prepare("insert into events (id, title, kind, starts_at, location, summary) values ('dg-challenge', 'Test Shorts: Screening', 'challenge', ?1, 'Online', 'x')").bind(soon(4)),
    w.db.prepare(`insert into challenges (id, slug, title, kind, summary, kickoff_at, production_starts_at, production_ends_at, deadline_at, screening_event_id)
      values (?1, 'dg-test-shorts', 'Test Shorts', 'film', 'x', ?2, ?2, ?2, ?2, 'dg-challenge')`).bind(crypto.randomUUID(), soon(1)),
    w.db.prepare("insert into posts (id, author_id, visibility, body) values ('dg-post-real', ?1, 'public', 'A real post')").bind(realAuthor.id),
    w.db.prepare("insert into posts (id, author_id, visibility, body) values ('dg-post-demo-author', ?1, 'public', 'A demo person’s post')").bind(demoAuthor.id),
    w.db.prepare("insert into posts (id, author_id, space_id, visibility, body) values ('dg-post-demo-space', ?1, ?2, 'public', 'In the demo room')").bind(realAuthor.id, demoSpace),
  ]);
  const digestFor = async () => {
    await w.db.prepare("delete from email_outbox where template = 'weekly_digest'").run();
    await w.db.prepare('delete from digest_runs').run();
    await queueWeeklyDigest(directEnv());
    const d = JSON.parse((await w.db.prepare("select data from email_outbox where template = 'weekly_digest' and profile_id = ?1").bind(reader.id).first()).data);
    const ours = (xs) => xs.map((x) => x.id).filter((id) => id.startsWith('dg-')).sort();
    return { d, events: ours(d.events), posts: ours(d.posts) };
  };
  // Demo Content on (as in prod while founding members test the site): demo items show, as they do on the site.
  let got = await digestFor();
  assert.deepEqual(got.events, ['dg-demo', 'dg-in-demo-space', 'dg-real'], 'trashed-Space, Events-off Space, cancelled, trashed and (Challenges off) challenge events are left out');
  assert.deepEqual(got.posts, ['dg-post-demo-author', 'dg-post-demo-space', 'dg-post-real']);
  // Demo Content off: every demo item drops out.
  await setModule('demo_content', false);
  got = await digestFor();
  assert.deepEqual(got.events, ['dg-real'], 'no demo events or events in demo Spaces');
  assert.deepEqual(got.posts, ['dg-post-real'], 'no posts by demo people or in demo Spaces');
  // Challenges on: its screening comes back, titled properly.
  await setModule('challenges', true);
  got = await digestFor();
  assert.deepEqual(got.events, ['dg-challenge', 'dg-real']);
  assert.equal(got.d.events.find((e) => e.id === 'dg-challenge').title, 'Test Shorts: Screening');
  await setModule('demo_content', false);
  await setModule('challenges', false);
});

test('two senders: member updates (weekly summary, newsletter) from UPDATES_SENDER_EMAIL with Reply-To; account email from BREVO_SENDER_EMAIL; a refused updates sender falls back, the email isn’t dropped', async () => {
  const u = await startWorker({ bindings: { ...KEYS, UPDATES_SENDER_EMAIL: 'hello@example.test', UPDATES_SENDER_NAME: 'Indie Film Collective' }, outbound });
  try {
    const boss = await person(u, { name: 'Two Senders Admin', role: 'super_admin' });
    const reader = await person(u, { name: 'Rae Reader' });
    await setModule(u, 'newsletter', true);
    const digest = { firstName: 'Rae', posts: [], events: [{ id: 'e1', title: 'Test Shorts: Screening', startsAt: new Date(Date.now() + 86400e3).toISOString(), location: 'Online' }], weekOf: '2026-12-14' };
    const issue = async () => {
      const id = crypto.randomUUID();
      await u.db.prepare("insert into newsletter_issues (id, subject, body, status, cards, created_by) values (?1, 'December news', 'Hello.', 'sending', '[]', ?2)").bind(id, boss.id).run();
      return (await u.db.prepare('insert into newsletter_deliveries (issue_id, profile_id, is_test) values (?1, ?2, 0) returning id').bind(id, reader.id).first()).id;
    };
    const mailTo = (template) => brevoCalls().filter((c) => c.body.tags?.[0] === template);

    // hello@ is a verified sender: updates come from it, account email from support.
    replies['api.brevo.com'] = BREVO_OK;
    const d1 = await queue(u, 'weekly_digest', reader.id, digest);
    const l1 = await queue(u, 'lab_received', reader.id, { firstName: 'Rae' });
    await post(u, boss, '/senders/emails/run');
    const [dig] = mailTo('weekly_digest');
    assert.deepEqual(dig.body.sender, { email: 'hello@example.test', name: 'Indie Film Collective' });
    assert.deepEqual(dig.body.replyTo, { email: 'hello@example.test' });
    const [lab] = mailTo('lab_received');
    assert.equal(lab.body.sender.email, 'news@example.test', 'account email stays on BREVO_SENDER_EMAIL');
    assert.equal(lab.body.replyTo, undefined);
    assert.equal((await outboxRow(u, d1)).status, 'sent');
    assert.equal((await outboxRow(u, l1)).status, 'sent');
    await issue();
    await post(u, boss, '/senders/newsletter/run');
    const [news] = mailTo('newsletter');
    assert.equal(news.body.sender.email, 'hello@example.test');
    assert.deepEqual(news.body.replyTo, { email: 'hello@example.test' });

    // Brevo refuses hello@ (not a verified sender yet): sent again from support, Reply-To kept; nothing dropped.
    calls.length = 0;
    replies['api.brevo.com'] = (b, i) => (b.sender.email === 'hello@example.test'
      ? [400, { code: 'invalid_parameter', message: 'Sender hello@example.test is not valid. Validate your sender.' }] : BREVO_OK(b, i));
    const d2 = await queue(u, 'weekly_digest', reader.id, digest);
    await post(u, boss, '/senders/emails/run');
    assert.deepEqual(mailTo('weekly_digest').map((c) => c.body.sender.email), ['hello@example.test', 'news@example.test']);
    assert.deepEqual(mailTo('weekly_digest')[1].body.replyTo, { email: 'hello@example.test' });
    assert.equal((await outboxRow(u, d2)).status, 'sent', 'the summary still went out');
    const nl = await issue();
    const run = await post(u, boss, '/senders/newsletter/run');
    assert.equal(run.body.sent, 1);
    assert.deepEqual(mailTo('newsletter').map((c) => c.body.sender.email), ['hello@example.test', 'news@example.test']);
    assert.equal((await u.db.prepare('select status from newsletter_deliveries where id = ?1').bind(nl).first()).status, 'sent');
  } finally { await u.mf.dispose(); }
});

// The scheduled entry point ---------------------------------------------------------------------------------------------

test('the Cron Triggers: every minute sends emails and pushes; the daily job runs only while DAILY_UPKEEP is on (scheduler JOBS, DAILY_UPKEEP)', async () => {
  assert.deepEqual(Object.keys(JOBS), ['* * * * *', '*/10 * * * *', '0 9 * * *', '37 7 * * *']);
  replies['api.brevo.com'] = BREVO_OK;
  const id = await queue(w, 'lab_received', ana.id, { firstName: 'Ana' });
  const worker = await w.mf.getWorker();
  await worker.scheduled({ cron: '* * * * *' });
  assert.equal((await outboxRow(w, id)).status, 'sent', 'the cron sent it');
  await w.db.prepare('delete from retention_runs').run();
  await worker.scheduled({ cron: '0 9 * * *' });
  assert.equal(await w.db.prepare('select 1 from retention_runs').first(), null, 'DAILY_UPKEEP is off: nothing removed');
  const r = await post(w, admin, '/senders/run', { cron: '0 9 * * *' });
  assert.deepEqual(r.body, { cron: '0 9 * * *', jobs: [{ job: 'listing-archive', status: 200 }, { job: 'chapter-roles', status: 200 }, { job: 'chapter-meetups', status: 200 }, { job: 'builder-participation', status: 200 }, { job: 'account-hibernation', status: 200 }, { job: 'email-retention', status: 200 }, { job: 'signup-photos', status: 200 }, { job: 'email-digest', status: 200 }, { job: 'privacy-daily', status: 200 }] },
    'the listing archive, the chapter leadership job, the chapter meetups, Pilot Builder participation, email retention and the sign-up photo clean-up run daily on their own switches (off here)');
  assert.deepEqual((await post(w, admin, '/senders/run', { cron: 'nope' })).body.errors, ['Pick one of: * * * * *, */10 * * * *, 0 9 * * *, 37 7 * * *.']);
  const r2 = await post(w, admin, '/senders/run', { cron: '*/10 * * * *' });
  assert.deepEqual(r2.body.jobs.map((j) => j.job), ['notice-emails', 'send-newsletter', 'community-guide', 'front-site-signups', 'backup-check', 'media-backup', 'media-backup-check', 'green-rooms', 'member-actions', 'privacy-erasures', 'ai-moderator']);
  assert.equal(r2.body.jobs[0].status, 200, 'the emails about who reached out do nothing while their switch is off');
  assert.equal(r2.body.jobs[8].status, 200, 'the member actions job answers (and does nothing while its switch is off)');
  assert.equal(r2.body.jobs[9].status, 200, 'nothing is queued to clear elsewhere');
  assert.equal(r2.body.jobs[10].status, 200, 'the AI Moderator does nothing while its switch is off');
  assert.equal(r2.body.jobs[7].status, 200, 'the Green Rooms job answers (and does nothing while its switch is off)');
  assert.equal(r2.body.jobs[4].status, 503, 'no GitHub token here: the backup check does nothing');
  assert.equal(r2.body.jobs[5].status, 503, 'no backup bucket here: the media backup does nothing');
  assert.equal(r2.body.jobs[6].status, 503, 'no backup bucket here: the media backup check does nothing');
  assert.equal(r2.body.jobs[2].status, 503, 'no AI key here: the guide does nothing');
  assert.equal(r2.body.jobs[3].status, 503, 'no front-site database bound here: nothing copied');
  const on = await startWorker({ bindings: { ...KEYS, DAILY_UPKEEP: 'on' }, outbound });
  try {
    const onWorker = await on.mf.getWorker();
    await onWorker.scheduled({ cron: '0 9 * * *' });
    assert.ok(await on.db.prepare('select 1 from retention_runs where by_hand = 0').first(), 'DAILY_UPKEEP on: the daily job ran');
  } finally { await on.mf.dispose(); }
});

// onboarding-invite -----------------------------------------------------------------------------------------------------

async function card(on, email = `card${++n}@example.test`) {
  const id = crypto.randomUUID();
  await on.db.prepare(`insert into onboarding_signups (id, email, first_name, last_name, role, country, city, why_joining)
    values (?1, ?2, 'Gia', 'Lopez', 'Actor', 'United States', 'Newark', '["cast_or_crew"]')`).bind(id, email).run();
  return id;
}

test('onboarding-invite: the function’s refusals, in its order and words', async () => {
  const id = await card(w);
  const invite = (who, body) => post(w, who, '/admin/onboarding/invite', body);
  assert.deepEqual([(await invite(null, { signupId: id })).status, (await invite(null, { signupId: id })).body], [401, { error: 'Sign in first.' }]);
  assert.deepEqual((await invite(ana, { signupId: 'nope' })).body, { error: 'That sign-up can’t be found.' });
  const notAdmin = await invite(ana, { signupId: id });
  assert.deepEqual([notAdmin.status, notAdmin.body], [403, { error: 'Only the Super Admin can send invites.' }]);
  const missing = await invite(admin, { signupId: crypto.randomUUID() });
  assert.deepEqual([missing.status, missing.body], [400, { error: 'That sign-up isn\'t there any more.' }]);
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  await w.db.prepare('insert into newsletter_daily (day, sent) values (?1, 300)').bind(today).run();
  const full = await invite(admin, { signupId: id });
  assert.deepEqual([full.status, full.body], [429, { error: 'Today’s 300 emails through Brevo are used up. Try again tomorrow.' }]);
  await w.db.prepare('delete from newsletter_daily').run();
  replies['api.brevo.com'] = [400, { message: 'bad address' }];
  const refused = await invite(admin, { signupId: id });
  assert.deepEqual([refused.status, refused.body], [502, { error: 'Brevo didn’t take the email. Try again in a moment, or copy the invite link.' }]);
  assert.equal((await w.db.prepare('select status, invite_count from onboarding_signups where id = ?1').bind(id).first()).status, 'new', 'not marked when Brevo didn’t take it');
  const boss = await person(bare, { role: 'super_admin' });
  const bareCard = await card(bare);
  const noSite = await post(bare, boss, '/admin/onboarding/invite', { signupId: bareCard });
  assert.deepEqual([noSite.status, noSite.body], [500, { error: 'The site’s address isn’t set, so the link can’t be made.' }]);
});

test('onboarding-invite: the join link goes out through Brevo, then the card is marked invited and the email counted (onboarding-invite, onboarding_invite_link, mark_onboarding_invited)', async () => {
  replies['api.brevo.com'] = BREVO_OK;
  const id = await card(w, 'gia@example.test');
  const r = await post(w, admin, '/admin/onboarding/invite', { signupId: id });
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  assert.equal(r.body.signup.status, 'invited');
  assert.equal(r.body.signup.invite_count, 1);
  // B1 (FRONT-DOOR-003): the card the screens get carries no token, expiry, inviter, referral code or profile id.
  for (const k of ['invite_token', 'invite_expires_at', 'invited_by', 'referral_code', 'profile_id', 'updated_at']) assert.equal(k in r.body.signup, false, k);
  const tokenOf = async () => (await w.db.prepare('select invite_token from onboarding_signups where id = ?1').bind(id).first()).invite_token;
  assert.equal((await w.db.prepare('select invited_by from onboarding_signups where id = ?1').bind(id).first()).invited_by, admin.id);
  assert.deepEqual(r.body.signup.why_joining, ['cast_or_crew']);
  const [mail] = brevoCalls();
  assert.deepEqual(mail.body.to, [{ email: 'gia@example.test', name: 'Gia' }]);
  assert.equal(mail.body.subject, 'You’re invited to the Indie Film Collective');
  assert.equal(mail.body.headers, undefined, 'no unsubscribe headers on an invite');
  const token = await tokenOf();
  assert.match(token, /^[0-9a-f]{64}$/);
  assert.match(mail.body.textContent, new RegExp(`^Hi Gia,\n\n[\\s\\S]*Join here: ${SITE}/join\\?invite=${token}\n`));
  assert.match(mail.body.textContent, /you sign in with a code we email you, or with Google/);
  assert.doesNotMatch(mail.body.textContent, /password/);
  assert.equal((await w.db.prepare('select invites from newsletter_daily').first()).invites, 1);
  // Again: the same link while it's good, a new one when asked.
  // Ten minutes later (the card's send slot, review M2).
  await w.db.prepare('update onboarding_signups set send_claimed_at = null where id = ?1').bind(id).run();
  const same = await post(w, admin, '/admin/onboarding/invite', { signupId: id });
  assert.equal(await tokenOf(), token);
  assert.equal(same.body.signup.invite_count, 2);
  await w.db.prepare('update onboarding_signups set send_claimed_at = null where id = ?1').bind(id).run();
  const fresh = await post(w, admin, '/admin/onboarding/invite', { signupId: id, fresh: true });
  const freshToken = await tokenOf();
  assert.notEqual(freshToken, token);
  // The copy-link read (onboarding_invite_link) for the Super Admin only.
  assert.deepEqual((await post(w, ana, '/admin/onboarding/link', { signup: id })).body.errors, ['permission denied for function onboarding_invite_link']);
  const link = await post(w, admin, '/admin/onboarding/link', { signup: id });
  assert.deepEqual(Object.keys(link.body).sort(), ['email', 'expiresAt', 'firstName', 'lastName', 'token']);
  assert.equal(link.body.token, freshToken);
  await w.db.prepare("update onboarding_signups set status = 'joined' where id = ?1").bind(id).run();
  assert.deepEqual((await post(w, admin, '/admin/onboarding/link', { signup: id })).body.errors, ['They have already joined.']);
  const boss = await person(bare, { role: 'super_admin' });
  const bareCard = await card(bare);
  const noBrevo = await bare.call('/admin/onboarding/invite', { method: 'POST', token: boss.token, body: { signupId: bareCard } });
  assert.equal(noBrevo.status, 500, 'without APP_ORIGIN the link can’t be made first');
});

// onboarding-signup -----------------------------------------------------------------------------------------------------

const CARD = { email: 'Hal@Example.test', first_name: 'Hal', last_name: 'Kim', role: 'Director', country: 'United States', city: 'Trenton', why_joining: ['find_collaborators'] };

test('onboarding-signup: off while Onboarding is off; with Turnstile on, the check must pass for the "onboarding" action on the site’s own host (onboarding-signup, onboarding_signup_checked)', async () => {
  const send = (body, ip = '203.0.113.9') => w.call('/onboarding-signup/checked', { method: 'POST', body, headers: { 'CF-Connecting-IP': ip } });
  await setModule(w, 'onboarding', false);
  assert.deepEqual((await send(CARD)).body, { result: 'off' });
  await setModule(w, 'onboarding', true);
  await setModule(w, 'turnstile', true);
  const noToken = await send(CARD);
  assert.deepEqual([noToken.status, noToken.body], [400, { error: 'Finish the quick “I’m human” check first.' }]);
  replies['challenges.cloudflare.com'] = [200, { success: false, 'error-codes': ['timeout-or-duplicate'] }];
  const expired = await send({ ...CARD, token: 'tok_' + 'x'.repeat(20) });
  assert.deepEqual([expired.status, expired.body], [403, { error: 'That check has expired. Let it run again, then try again.' }]);
  const check = calls.find((c) => c.host === 'challenges.cloudflare.com');
  const form = new URLSearchParams(check.body);
  assert.equal(form.get('secret'), KEYS.TURNSTILE_SECRET_KEY);
  assert.equal(form.get('remoteip'), '203.0.113.9');
  replies['challenges.cloudflare.com'] = [200, { success: true, action: 'newsletter', hostname: 'theindiefilmcollective.org' }];
  assert.equal((await send({ ...CARD, token: 'tok_' + 'x'.repeat(20) })).status, 403, 'a token made for another action');
  replies['challenges.cloudflare.com'] = [200, { success: true, action: 'onboarding', hostname: 'evil.example' }];
  assert.equal((await send({ ...CARD, token: 'tok_' + 'x'.repeat(20) })).status, 403, 'a token made on another site');
  replies['challenges.cloudflare.com'] = [200, { success: true, action: 'onboarding', hostname: 'theindiefilmcollective.org' }];
  const ok = await send({ ...CARD, token: 'tok_' + 'x'.repeat(20) });
  assert.deepEqual([ok.status, ok.body], [200, { result: 'ok' }]);
  const saved = await w.db.prepare("select first_name, role, why_joining from onboarding_signups where email = 'hal@example.test'").first();
  assert.deepEqual([saved.first_name, saved.role, JSON.parse(saved.why_joining)], ['Hal', 'Director', ['find_collaborators']]);
  assert.deepEqual((await send({ ...CARD, email: 'nope', token: 'tok_' + 'x'.repeat(20) })).body, { result: 'invalid', field: 'email' }, 'the same checks as the card without Turnstile');
  // Turnstile off: no token needed.
  await setModule(w, 'turnstile', false);
  calls.length = 0;
  assert.deepEqual((await send({ ...CARD, email: 'ivy@example.test' })).body, { result: 'ok' });
  assert.equal(calls.length, 0);
  // Turnstile on but its secret not set: the module isn't ready, so it is off for this card (service_module_on).
  await setModule(bare, 'turnstile', true);
  await setModule(bare, 'onboarding', true);
  assert.deepEqual((await bare.call('/onboarding-signup/checked', { method: 'POST', body: CARD })).body, { result: 'ok' });
});
