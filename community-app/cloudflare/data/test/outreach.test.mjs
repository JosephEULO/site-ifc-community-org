// Pieces 9 and 10 on the data service: the newsletter, visitors' sign-up, post and event cards, the outside services'
// settings and push notifications (data-worker/src/modules/outreach.js). Keys come from startWorker's bindings; Brevo and
// Turnstile are answered by a fake, so nothing leaves the machine.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';

const KEYS = {
  AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789',
  BREVO_API_KEY: 'xkeysib-test', BREVO_SENDER_EMAIL: 'news@example.test', BREVO_SENDER_NAME: 'IFC News',
  TURNSTILE_SITE_KEY: '0x4AAAAAAAAAAAAAAAAAAAAA', TURNSTILE_SECRET_KEY: '0x4BBBBBBBBBBBBBBBBBBBBB9q7z',
  ONESIGNAL_APP_ID: 'os-app-123', ONESIGNAL_API_KEY: 'os-key-secret',
  APP_ORIGIN: 'https://community.example.test',
};

let w;
let bare;
let n = 0;
const outside = [];
let siteverify = { success: true, action: 'newsletter', hostname: 'community.example.test' };
let brevoStatus = 201;
const outbound = async (req) => {
  const url = new URL(req.url);
  const body = await req.text();
  outside.push({ host: url.hostname, path: url.pathname, body, headers: Object.fromEntries(req.headers) });
  if (url.hostname === 'challenges.cloudflare.com') return new Response(JSON.stringify(siteverify), { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (url.hostname === 'api.brevo.com') return new Response(JSON.stringify(brevoStatus === 201 ? { messageId: 'm1' } : { message: 'nope' }), { status: brevoStatus });
  return new Response('no', { status: 404 });
};

async function person(worker, { name = 'Test Person', role = 'member', email, extra = {} } = {}) {
  const id = crypto.randomUUID();
  const token = 'out' + String(++n).padStart(4, '0') + 'k'.repeat(40);
  await worker.db.batch([
    worker.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, location, created_at) values (?1, ?2, ?3, ?4, ?5, ?6, ?7)')
      .bind(id, email ?? `ou${n}@example.test`, name, 'ou' + n, role, '', new Date(Date.now() - 1000 + n).toISOString()),
    worker.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  for (const [k, v] of Object.entries(extra)) await worker.db.prepare(`update profiles set ${k} = ?2 where id = ?1`).bind(id, v).run();
  return { id, token };
}
const post = (who, path, body = {}, worker = w, headers = {}) => worker.call(path, { method: 'POST', token: who?.token, body, headers });
const get = (who, path, worker = w) => worker.call(path, { token: who?.token });
const errors = (r) => r.body?.errors;
const setModule = (worker, id, on) => worker.db.prepare('insert or replace into community_modules (id, enabled) values (?1, ?2)').bind(id, on ? 1 : 0).run();
const first = (sql, ...b) => w.db.prepare(sql).bind(...b).first();

let admin; let aiAdmin; let mod; let ana; let ben; let bot; let demo;

before(async () => {
  w = await startWorker({ bindings: KEYS, outbound });
  bare = await startWorker({ bindings: { AUTH_SECRET: KEYS.AUTH_SECRET, TURNSTILE_SITE_KEY: KEYS.TURNSTILE_SITE_KEY, TURNSTILE_SECRET_KEY: 'not-a-real-secret',
    BREVO_API_KEY: 'k', BREVO_SENDER_EMAIL: 'a@example.test' }, outbound });
  admin = await person(w, { name: 'Joey Admin', role: 'super_admin' });
  aiAdmin = await person(w, { name: 'Bot Admin', role: 'super_admin', extra: { is_ai: 1 } });
  mod = await person(w, { name: 'Mo Moderator', role: 'moderator' });
  ana = await person(w, { name: 'Ana Reyes', email: 'ana@example.test' });
  ben = await person(w, { name: 'Ben Ito' });
  bot = await person(w, { name: 'Guide Bot', extra: { is_ai: 1 } });
  demo = await person(w, { name: 'Demo Dee', extra: { is_demo: 1 } });
  await w.db.prepare('insert into service_settings (id) values (1)').run();
});
after(async () => { await w?.mf.dispose(); await bare?.mf.dispose(); });

test('the newsletter is the Super Admin’s alone (require_newsletter_admin); the status counts who gets it', async () => {
  for (const who of [null, ana, mod, aiAdmin]) {
    const r = await post(who, '/newsletter/drafts', { issue: null, subject: 'Hi', body: 'Hello' });
    assert.deepEqual(errors(r), ['Only the Super Admin writes and sends the newsletter.']);
  }
  assert.equal((await get(null, '/newsletter/admin')).status, 401);
  assert.deepEqual(errors(await get(ana, '/newsletter/admin')), ['Only the Super Admin writes and sends the newsletter.']);
  const s = (await get(admin, '/newsletter/admin')).body;
  assert.equal(s.moduleOn, false, 'a missing switch is off');
  assert.equal(s.keysSaved, true);
  assert.equal(s.signupOn, false);
  assert.equal(s.memberSubscribers, 4, 'people, not AI or demo accounts (on by default)');
  assert.deepEqual([s.visitorSubscribers, s.subscribers, s.dailyCap, s.confirmCap, s.sentToday, s.waiting], [0, 4, 280, 50, 0, 0]);
  assert.deepEqual(s.issues, []);
  const b = (await get(admin, '/newsletter/admin', bare));
  assert.equal(b.status, 401, 'the other worker has no such session');
});

test('drafts: the same refusal words, a changed draft drops its test copy, only drafts are deleted', async () => {
  const save = (body) => post(admin, '/newsletter/drafts', body);
  assert.deepEqual(errors(await save({ issue: null, subject: '  ', body: 'x' })), ['Give the newsletter a subject.']);
  assert.deepEqual(errors(await save({ issue: null, subject: 'a\nb', body: 'x' })), ['Keep the subject to one line of up to 150 characters.']);
  assert.deepEqual(errors(await save({ issue: null, subject: 'x'.repeat(151), body: 'x' })), ['Keep the subject to one line of up to 150 characters.']);
  assert.deepEqual(errors(await save({ issue: null, subject: 'November', body: '   ' })), ['Write the newsletter before saving it.']);
  assert.deepEqual(errors(await save({ issue: null, subject: 'November', body: 'x'.repeat(20001) })), ['Keep the newsletter under 20,000 characters.']);
  assert.deepEqual(errors(await save({ issue: crypto.randomUUID(), subject: 'November', body: 'Hi' })), ["That newsletter isn't there any more."]);
  const r = await save({ issue: null, subject: ' November news ', body: ' Hello everyone. ' });
  assert.equal(r.status, 200);
  const issue = r.body.issues[0];
  assert.deepEqual([issue.subject, issue.body, issue.status, issue.testSent, issue.testWaiting, issue.recipients], ['November news', 'Hello everyone.', 'draft', false, false, 0]);
  // A test copy that arrived is dropped when the text changes, kept when it doesn't.
  await w.db.prepare("insert into newsletter_deliveries (issue_id, profile_id, is_test, status) values (?1, ?2, 1, 'sent')").bind(issue.id, admin.id).run();
  assert.equal((await save({ issue: issue.id, subject: 'November news', body: 'Hello everyone.' })).body.issues[0].testSent, true);
  assert.equal((await save({ issue: issue.id, subject: 'November news', body: 'Hello, everyone.' })).body.issues[0].testSent, false);
  const gone = await save({ issue: null, subject: 'Scrap', body: 'Scrap' });
  const scrap = gone.body.issues[0].id;
  assert.equal((await post(admin, '/newsletter/drafts/delete', { issue: scrap })).body.issues.some((i) => i.id === scrap), false);
  await w.db.prepare("update newsletter_issues set status = 'sent' where id = ?1").bind(issue.id).run();
  assert.deepEqual(errors(await save({ issue: issue.id, subject: 'x', body: 'y' })), ["That newsletter has been sent, so it can't be changed."]);
  assert.deepEqual(errors(await post(admin, '/newsletter/drafts/delete', { issue: issue.id })), ['Only drafts can be deleted.']);
  await w.db.prepare('delete from newsletter_issues where id = ?1').bind(issue.id).run();
});

test('test copy, send and stop: the switch, the test copy first, then a copy for each member and confirmed visitor', async () => {
  const issue = (await post(admin, '/newsletter/drafts', { issue: null, subject: 'December', body: 'Winter shoots.' })).body.issues[0].id;
  assert.deepEqual(errors(await post(admin, '/newsletter/test', { issue })), ['Switch the Newsletter on in Admin, Modules first.']);
  await setModule(w, 'newsletter', true);
  assert.deepEqual(errors(await post(admin, '/newsletter/send', { issue })), ['Send yourself a test copy first, and send this once it has arrived.']);
  let s = (await post(admin, '/newsletter/test', { issue })).body;
  assert.deepEqual([s.issues[0].testWaiting, s.issues[0].testSent], [true, false]);
  assert.deepEqual(errors(await post(admin, '/newsletter/test', { issue })), ['A test copy is already on its way.']);
  const test = await first('select profile_id, is_test, status from newsletter_deliveries where issue_id = ?1', issue);
  assert.deepEqual(test, { profile_id: admin.id, is_test: 1, status: 'queued' });
  await w.db.prepare("update newsletter_deliveries set status = 'sent' where issue_id = ?1").bind(issue).run();
  // A confirmed visitor gets it too, unless their address is a member's sign-in.
  await w.db.batch([
    w.db.prepare("insert into newsletter_subscribers (id, email, confirmed_at) values (?1, 'fan@example.org', '2026-11-01T00:00:00.000Z')").bind(crypto.randomUUID()),
    w.db.prepare("insert into newsletter_subscribers (id, email, confirmed_at) values (?1, 'ana@example.test', '2026-11-01T00:00:00.000Z')").bind(crypto.randomUUID()),
    w.db.prepare("insert into newsletter_subscribers (id, email) values (?1, 'later@example.org')").bind(crypto.randomUUID()),
  ]);
  await post(ben, '/newsletter/me', { optIn: false });
  s = (await post(admin, '/newsletter/send', { issue })).body;
  assert.equal(s.issues[0].status, 'sending');
  assert.equal(s.issues[0].recipients, 4, '3 members (Ben said no) and 1 visitor');
  assert.deepEqual([s.memberSubscribers, s.visitorSubscribers, s.visitorsWaiting, s.waiting, s.issues[0].waiting], [3, 1, 1, 4, 4]);
  assert.equal(s.issues[0].body, null, 'only drafts carry their text');
  const audit = await first("select area, summary from audit_log where actor_id = ?1 and area = 'operations' order by id desc limit 1", admin.id);
  assert.deepEqual(audit, { area: 'operations', summary: 'Sent the newsletter "December" to 3 members and 1 others' });
  assert.deepEqual(errors(await post(admin, '/newsletter/send', { issue })), ['That newsletter has already been sent.']);
  // Saying no stops the copy still waiting.
  await post(ana, '/newsletter/me', { optIn: false });
  assert.equal((await first('select status from newsletter_deliveries where issue_id = ?1 and profile_id = ?2', issue, ana.id)).status, 'skipped');
  s = (await post(admin, '/newsletter/cancel', { issue })).body;
  assert.equal(s.issues[0].status, 'cancelled');
  assert.equal(s.waiting, 0);
  assert.deepEqual(errors(await post(admin, '/newsletter/cancel', { issue })), ['Only a newsletter that is still sending can be stopped.']);
  await post(ana, '/newsletter/me', { optIn: true });
});

test('a member’s own setting: on by default, never for AI or demo accounts, and only while the Newsletter is on', async () => {
  assert.deepEqual((await get(null, '/newsletter/me')).body, { optIn: false, available: true });
  assert.deepEqual((await get(mod, '/newsletter/me')).body, { optIn: true, available: true });
  assert.deepEqual((await get(bot, '/newsletter/me')).body, { optIn: false, available: true });
  assert.deepEqual((await get(demo, '/newsletter/me')).body, { optIn: false, available: true });
  assert.deepEqual(errors(await post(null, '/newsletter/me', { optIn: true })), ['Sign in to change your newsletter setting.']);
  assert.equal((await post(mod, '/newsletter/me', { optIn: false })).body, false);
  assert.deepEqual((await get(mod, '/newsletter/me')).body, { optIn: false, available: true });
  const row = await first('select newsletter_opt_in, newsletter_chosen_at, updated_at from account_settings where profile_id = ?1', mod.id);
  assert.equal(row.newsletter_opt_in, 0);
  assert.ok(row.newsletter_chosen_at && row.updated_at);
  assert.equal((await post(mod, '/newsletter/me', { optIn: true })).body, true);
  assert.deepEqual((await get(mod, '/newsletter/me', bare)).body, { optIn: false, available: false });
});

test('the unsubscribe link: a member’s turns the setting off; a visitor’s drops the address and remembers the no', async () => {
  const tok = 'u'.repeat(40);
  const hash = async (s) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  await w.db.prepare('insert into newsletter_unsubscribes (token_hash, profile_id) values (?1, ?2)').bind(await hash(tok), mod.id).run();
  assert.equal((await post(null, '/newsletter/unsubscribe', { token: 'nope' })).body, false);
  assert.equal((await post(null, '/newsletter/unsubscribe', { token: tok })).body, true);
  assert.equal((await first('select newsletter_opt_in from account_settings where profile_id = ?1', mod.id)).newsletter_opt_in, 0);
  const vtok = 'v'.repeat(40);
  await w.db.prepare('insert into newsletter_unsubscribes (token_hash, email_hash) values (?1, ?2)').bind(await hash(vtok), await hash('ifc-newsletter:fan@example.org')).run();
  assert.equal((await post(null, '/newsletter/unsubscribe', { token: vtok })).body, true);
  assert.equal(await first("select 1 as x from newsletter_subscribers where email = 'fan@example.org'"), null);
  assert.ok(await first('select 1 as x from newsletter_optouts'));
  await post(mod, '/newsletter/me', { optIn: true });
});

test('visitors’ sign-up: closed until its switches are on, Turnstile checked, a confirm email in their language, then confirmed', async () => {
  assert.deepEqual((await get(null, '/newsletter/signup')).body, { available: false, humanCheck: false });
  let r = await post(null, '/newsletter/signup', { email: 'new.fan@example.org', token: 'x'.repeat(20) });
  assert.equal(r.status, 404);
  assert.deepEqual(errors(r), ['Newsletter sign-up isn’t open right now.']);
  assert.deepEqual(errors(await post(null, '/newsletter/signup', { email: 'nope' })), ['Enter a valid email address.']);
  await setModule(w, 'turnstile', true);
  await setModule(w, 'newsletter_signup', true);
  assert.deepEqual((await get(null, '/newsletter/signup')).body, { available: true, humanCheck: true });
  r = await post(null, '/newsletter/signup', { email: 'new.fan@example.org', token: 'bad token!' });
  assert.deepEqual(errors(r), ['Finish the quick “I’m human” check first.']);
  siteverify = { success: false, 'error-codes': ['timeout-or-duplicate'] };
  r = await post(null, '/newsletter/signup', { email: 'new.fan@example.org', token: 'x'.repeat(20) });
  assert.equal(r.status, 403);
  assert.deepEqual(errors(r), ['That check has expired. Let it run again, then try again.']);
  siteverify = { success: true, action: 'newsletter', hostname: 'elsewhere.example' };
  assert.deepEqual(errors(await post(null, '/newsletter/signup', { email: 'new.fan@example.org', token: 'x'.repeat(20) })), ['The check didn’t pass. Let it run again, then try again.']);
  siteverify = { success: true, action: 'newsletter', hostname: 'community.example.test' };
  outside.length = 0;
  r = await post(null, '/newsletter/signup', { email: ' New.Fan@Example.org ', token: 'x'.repeat(20), lang: 'es-MX' }, w, { 'CF-Connecting-IP': '203.0.113.9' });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { ok: true, message: 'Check your inbox for a link to confirm. If it doesn’t come in a few minutes, look in your spam folder.' });
  const verify = outside.find((o) => o.host === 'challenges.cloudflare.com');
  const form = new URLSearchParams(verify.body);
  assert.deepEqual([form.get('secret'), form.get('response'), form.get('remoteip')], [KEYS.TURNSTILE_SECRET_KEY, 'x'.repeat(20), '203.0.113.9']);
  const mail = outside.find((o) => o.host === 'api.brevo.com');
  assert.equal(mail.headers['api-key'], KEYS.BREVO_API_KEY);
  const sent = JSON.parse(mail.body);
  assert.deepEqual(sent.to, [{ email: 'new.fan@example.org' }]);
  assert.deepEqual(sent.sender, { email: 'news@example.test', name: 'IFC News' });
  assert.equal(sent.subject, 'Confirma tu suscripción al boletín del Indie Film Collective');
  assert.deepEqual(sent.tags, ['newsletter-confirm']);
  const token = /https:\/\/community\.example\.test\/newsletter\/confirm\?token=([0-9a-f]{64})/.exec(sent.textContent)[1];
  assert.ok(sent.htmlContent.includes('<html lang="es">'));
  // EM-SIG-001: the sign-up email's signature area, its words in the reader's language.
  assert.ok(sent.htmlContent.includes('class="sig-name">Joseph A. Eulo</p>') && sent.htmlContent.includes('Sigue mi trabajo') && sent.htmlContent.includes('668 N. Broad St, Studio A-7, Elizabeth, NJ 07208'));
  assert.ok(sent.textContent.includes('Lights. Camera. Community.'));
  const sub = await first("select lang, confirmed_at from newsletter_subscribers where email = 'new.fan@example.org'");
  assert.deepEqual(sub, { lang: 'es', confirmed_at: null });
  assert.equal((await get(admin, '/newsletter/admin')).body.confirmsToday, 1);
  assert.equal((await post(null, '/newsletter/confirm', { token: 'f'.repeat(64) })).body, false);
  assert.equal((await post(null, '/newsletter/confirm', { token })).body, true);
  assert.ok((await first("select confirmed_at from newsletter_subscribers where email = 'new.fan@example.org'")).confirmed_at);
  assert.equal((await post(null, '/newsletter/confirm', { token })).body, false, 'the token works once');
  // Already confirmed: the same answer, nothing sent.
  outside.length = 0;
  r = await post(null, '/newsletter/signup', { email: 'new.fan@example.org', token: 'x'.repeat(20) });
  assert.equal(r.body.ok, true);
  assert.equal(outside.some((o) => o.host === 'api.brevo.com'), false);
  // A member's own address, when they said no: confirming turns their setting back on and drops the visitor row.
  await post(ben, '/newsletter/me', { optIn: false });
  const benEmail = (await first('select email from profiles where id = ?1', ben.id)).email;
  outside.length = 0;
  await post(null, '/newsletter/signup', { email: benEmail, token: 'x'.repeat(20) });
  const benToken = /token=([0-9a-f]{64})/.exec(JSON.parse(outside.find((o) => o.host === 'api.brevo.com').body).textContent)[1];
  assert.equal((await post(null, '/newsletter/confirm', { token: benToken })).body, true);
  assert.equal((await first('select newsletter_opt_in from account_settings where profile_id = ?1', ben.id)).newsletter_opt_in, 1);
  assert.equal(await first('select 1 as x from newsletter_subscribers where email = ?1', benEmail), null);
  // Five tries an hour from one place.
  for (let i = 0; i < 5; i++) {
    r = await post(null, '/newsletter/signup', { email: `burst${i}@example.org`, token: 'x'.repeat(20) }, w, { 'CF-Connecting-IP': '198.51.100.7' });
    assert.equal(r.status, 200);
  }
  r = await post(null, '/newsletter/signup', { email: 'burst5@example.org', token: 'x'.repeat(20) }, w, { 'CF-Connecting-IP': '198.51.100.7' });
  assert.equal(r.status, 429);
  assert.deepEqual(errors(r), ['Too many sign-ups from here. Try again in an hour.']);
  // The confirm emails' own daily limit.
  await post(admin, '/service-settings', { settings: { newsletterConfirmCap: 1 } });
  r = await post(null, '/newsletter/signup', { email: 'capped@example.org', token: 'x'.repeat(20) });
  assert.equal(r.status, 503);
  assert.deepEqual(errors(r), ['Sign-ups are full for today. Try again tomorrow.']);
  await post(admin, '/service-settings', { settings: { newsletterConfirmCap: 50 } });
  // The Super Admin's list and removal.
  const list = (await get(admin, '/newsletter/visitors?search=FAN')).body;
  assert.deepEqual(list.map((v) => v.email), ['new.fan@example.org']);
  assert.deepEqual(errors(await get(ana, '/newsletter/visitors')), ['Only the Super Admin writes and sends the newsletter.']);
  const s = (await post(admin, '/newsletter/visitors/remove', { visitor: list[0].id })).body;
  assert.equal(s.visitorSubscribers, 0);
  assert.equal((await first("select summary from audit_log where actor_id = ?1 order by id desc limit 1", admin.id)).summary, 'Removed an address from the newsletter');
});

test('sign-up without its keys: the Turnstile secret missing or malformed answers that it isn’t set up', async () => {
  await setModule(bare, 'turnstile', true);
  await setModule(bare, 'newsletter', true);
  await setModule(bare, 'newsletter_signup', true);
  const r = await post(null, '/newsletter/signup', { email: 'x@example.org', token: 'x'.repeat(20) }, bare);
  assert.equal(r.status, 404, 'the Newsletter needs its sender name too, so sign-up stays closed');
  assert.deepEqual((await get(null, '/newsletter/signup', bare)).body, { available: false, humanCheck: true });
});

test('post and event cards: only public, live posts and upcoming public events; up to 6; re-checked before a test copy', async () => {
  const space = crypto.randomUUID();
  const p1 = crypto.randomUUID(); const p2 = crypto.randomUUID(); const pDemo = crypto.randomUUID(); const pSpace = crypto.randomUUID();
  const ev = crypto.randomUUID(); const evPast = crypto.randomUUID();
  const soon = new Date(Date.now() + 5 * 86400e3).toISOString();
  await w.db.batch([
    w.db.prepare("insert into spaces (id, slug, name, visibility, kind) values (?1, 'crew', 'Crew', 'members', 'group')").bind(space),
    w.db.prepare("insert into posts (id, author_id, visibility, body, media, created_at) values (?1, ?2, 'public', ?3, ?4, ?5)")
      .bind(p1, ana.id, '**Night shoot** wrap\nWe finished the [short](https://x.test/a)   last night.', JSON.stringify({ kind: 'image', still: { src: 'https://img.example.test/a.jpg', from: '#112233' } }), new Date(Date.now() - 3600e3).toISOString()),
    w.db.prepare("insert into posts (id, author_id, visibility, body, created_at) values (?1, ?2, 'public', '', ?3)").bind(p2, bot.id, new Date(Date.now() - 7200e3).toISOString()),
    w.db.prepare("insert into posts (id, author_id, visibility, body, created_at) values (?1, ?2, 'public', 'Demo post', ?3)").bind(pDemo, demo.id, nowish()),
    w.db.prepare("insert into posts (id, author_id, visibility, body, space_id, created_at) values (?1, ?2, 'public', 'In a members Space', ?3, ?4)").bind(pSpace, ana.id, space, nowish()),
    w.db.prepare("insert into events (id, title, kind, starts_at, location, summary, image) values (?1, 'Rough cuts night', 'rough_cuts', ?2, 'Brooklyn', 'Bring a cut', ?3)")
      .bind(ev, soon, JSON.stringify({ src: 'http://not-https.test/a.png', from: 'red' })),
    w.db.prepare("insert into events (id, title, kind, starts_at, location, summary) values (?1, 'Old', 'meetup', '2020-01-01T00:00:00.000Z', 'x', 'y')").bind(evPast),
  ]);
  const choices = (await get(admin, '/newsletter/cards/choices')).body;
  assert.deepEqual(choices.posts.map((c) => c.id), [p1, p2]);
  assert.deepEqual(choices.posts[0], { kind: 'post', id: p1, title: 'Night shoot wrap', summary: 'We finished the short last night.', by: 'Ana Reyes',
    date: choices.posts[0].date, image: 'https://img.example.test/a.jpg', colour: '#112233', link: `/posts/${p1}` });
  assert.deepEqual([choices.posts[1].title, choices.posts[1].summary, choices.posts[1].by], ['A post from Guide Bot', null, 'Guide Bot (AI)']);
  assert.deepEqual(choices.events, [{ kind: 'event', id: ev, title: 'Rough cuts night', summary: 'Bring a cut', where: 'Brooklyn', date: soon, image: null, colour: null, link: `/events/${ev}` }]);
  const issue = (await post(admin, '/newsletter/drafts', { issue: null, subject: 'Cards', body: 'With cards.' })).body.issues[0].id;
  assert.deepEqual(errors(await post(admin, '/newsletter/cards', { issue, picks: [{ kind: 'post', id: pSpace }] })), ['Only public posts and upcoming public events can go in the newsletter.']);
  assert.deepEqual(errors(await post(admin, '/newsletter/cards', { issue, picks: 'x' })), ['Pick posts and events from the list.']);
  assert.deepEqual(errors(await post(admin, '/newsletter/cards', { issue, picks: Array(7).fill({ kind: 'post', id: p1 }) })), ['Pick up to 6 posts and events.']);
  await w.db.prepare("insert into newsletter_deliveries (issue_id, profile_id, is_test, status) values (?1, ?2, 1, 'sent')").bind(issue, admin.id).run();
  const r = await post(admin, '/newsletter/cards', { issue, picks: [{ kind: 'post', id: p1 }, { kind: 'event', id: ev }, { kind: 'post', id: p1 }] });
  assert.deepEqual(r.body.cards.map((c) => c.id), [p1, ev], 'each once');
  assert.equal(r.body.issues.find((i) => i.id === issue).testSent, false, 'changed cards need a new test copy');
  assert.deepEqual(Object.keys((await get(admin, '/newsletter/cards')).body[issue].map((c) => c.id)), ['0', '1']);
  // A card that stops being public stops the test copy.
  await w.db.prepare("update posts set hidden_at = '2026-11-20T00:00:00.000Z' where id = ?1").bind(p1).run();
  assert.deepEqual(errors(await post(admin, '/newsletter/test', { issue })), ['A post or event in this newsletter is no longer public. Pick again.']);
  await w.db.prepare('update posts set hidden_at = null, body = ?2 where id = ?1').bind(p1, 'New title').run();
  await post(admin, '/newsletter/test', { issue });
  assert.equal(JSON.parse((await first('select cards from newsletter_issues where id = ?1', issue)).cards)[0].title, 'New title', 'the cards are read again');
});
function nowish() { return new Date().toISOString(); }

test('the outside services’ settings: the Super Admin only, with the same checks', async () => {
  assert.deepEqual(errors(await get(mod, '/service-settings')), ['Only the Super Admin sees these settings.']);
  assert.deepEqual((await get(admin, '/service-settings')).body,
    { uptimeStatusUrl: null, newsletterDailyCap: 280, newsletterConfirmCap: 50, brevoKeysSaved: true, oneSignalKeysSaved: true });
  assert.deepEqual(errors(await post(aiAdmin, '/service-settings', { settings: {} })), ["Only the Super Admin changes these settings."]);
  assert.deepEqual(errors(await post(admin, '/service-settings', { settings: { uptimeStatusUrl: 'http://status.example.com' } })), ["Paste the status page's full address, starting with https://."]);
  assert.deepEqual(errors(await post(admin, '/service-settings', { settings: { newsletterDailyCap: 301 } })), ["The daily limit is a number from 1 to 300 (Brevo's free plan sends 300 a day)."]);
  assert.deepEqual(errors(await post(admin, '/service-settings', { settings: { newsletterDailyCap: '12.5' } })), ["The daily limit is a number from 1 to 300 (Brevo's free plan sends 300 a day)."]);
  assert.deepEqual(errors(await post(admin, '/service-settings', { settings: { newsletterConfirmCap: 0 } })), ["The confirm emails' daily limit is a number from 1 to 300."]);
  const r = await post(admin, '/service-settings', { settings: { uptimeStatusUrl: ' https://stats.uptimerobot.com/abc ', newsletterDailyCap: '200' } });
  assert.deepEqual(r.body, { uptimeStatusUrl: 'https://stats.uptimerobot.com/abc', newsletterDailyCap: 200, newsletterConfirmCap: 50, brevoKeysSaved: true, oneSignalKeysSaved: true });
  assert.equal((await post(admin, '/service-settings', { settings: { uptimeStatusUrl: '' } })).body.uptimeStatusUrl, null);
  assert.equal((await first("select summary from audit_log where actor_id = ?1 order by id desc limit 1", admin.id)).summary, "Changed the outside services' settings");
  assert.deepEqual((await get(admin, '/service-settings', bare)).status, 401);
});

test('push notifications: on with its keys, a member’s own choice, and the Super Admin’s counts', async () => {
  assert.deepEqual((await get(ana, '/push/config')).body, { available: false, appId: null, optIn: false });
  assert.deepEqual(errors(await post(null, '/push/opt-in', { optIn: true })), ['Sign in to change your notification settings.']);
  assert.deepEqual(errors(await post(ana, '/push/opt-in', { optIn: true })), ["Phone and browser notifications aren't switched on yet."]);
  await setModule(w, 'push_notifications', true);
  assert.deepEqual((await get(null, '/push/config')).body, { available: true, appId: null, optIn: false }, 'the app id only for members');
  assert.equal((await post(ana, '/push/opt-in', { optIn: true })).body, true);
  assert.deepEqual((await get(ana, '/push/config')).body, { available: true, appId: 'os-app-123', optIn: true });
  await w.db.prepare("insert into push_outbox (profile_id, heading, body) values (?1, 'Indie Film Collective', 'Ben mentioned you')").bind(ana.id).run();
  assert.deepEqual(errors(await get(mod, '/push/admin')), ['Only the Super Admin sees this.']);
  assert.deepEqual((await get(admin, '/push/admin')).body, { moduleOn: true, keysSaved: true, membersOptedIn: 1, sentToday: 0, failedToday: 0, waiting: 1 });
  assert.equal((await post(ana, '/push/opt-in', { optIn: false })).body, false);
  assert.equal((await first('select status from push_outbox where profile_id = ?1', ana.id)).status, 'skipped', 'turning it off drops pushes still waiting');
  assert.deepEqual((await get(null, '/push/config', bare)).body, { available: false, appId: null, optIn: false });
});
