// Privacy care (PRIV-001): deleting an account everywhere, the time limits, the full copy, the newsletter that asks first,
// the union status consent, email tracking by region, the removal record and the AI Moderator that only flags. Every
// switch starts off and changes nothing while off. Made-up people only; Brevo, OneSignal and the AI are answered by a fake.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { runErasures, erasuresStuck, runTimeLimits, runPrivacyDaily, withTimeLimits, removalsFor, removalStatements, LIMITS, REMOVAL_DAYS } from '../src/modules/privacyCare.js';
import { newsletterChoiceSql } from '../src/modules/newsletterChoice.js';
import { COPY_TABLES, DROP } from '../src/modules/privacyExport.js';
import { mayTrackCountry, trackingFlag } from '../src/regionalTracking.js';
import { readVerdict, runAiModerator, DAILY_MAX } from '../src/modules/aiModerator.js';

const DAY = 86400e3;
const SECRET = 'test-secret-that-is-long-enough-0123456789';
const SWITCHES = ['privacy_care', 'erase_everywhere', 'data_time_limits', 'full_data_copy', 'newsletter_ask_first', 'union_status_consent', 'regional_email_tracking', 'removal_record', 'ai_moderator'];
const ago = (days) => new Date(Date.now() - days * DAY).toISOString();
let w; let front; let n = 0; let boss;
const kv = new Map(); // the fake MEDIA
const MEDIA = { list: async ({ prefix }) => ({ objects: [...kv.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })), truncated: false }),
  delete: async (keys) => { for (const k of [].concat(keys)) kv.delete(k); } };
const env = (more = {}) => ({ DB: w.db, FRONT_DB: front, MEDIA, AUTH_SECRET: SECRET, BREVO_API_KEY: 'fake', ONESIGNAL_APP_ID: 'app-1', ONESIGNAL_API_KEY: 'fake', ...more });
const setModule = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?1, ?2)').bind(id, on ? 1 : 0).run();
const on = async (...ids) => { for (const id of ['privacy_care', ...ids]) await setModule(id, true); };
const first = (sql, ...b) => w.db.prepare(sql).bind(...b).first();
const all = async (sql, ...b) => (await w.db.prepare(sql).bind(...b).all()).results;
const count = async (sql, ...b) => (await first(sql, ...b)).n;
async function person({ name = 'Ana Reyes', role = 'member', email, extra = {} } = {}) {
  const id = crypto.randomUUID(); const token = 'prv' + String(++n).padStart(4, '0') + 'k'.repeat(40);
  const p = { id, token, email: email ?? `prv${n}@example.test`, handle: 'prv' + n };
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, location, created_at) values (?1, ?2, ?3, ?4, ?5, ?6, ?7)').bind(id, p.email, name, p.handle, role, '', new Date().toISOString()),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + DAY).toISOString()),
  ]);
  for (const [k, v] of Object.entries(extra)) await w.db.prepare(`update profiles set ${k} = ?2 where id = ?1`).bind(id, v).run();
  return p;
}
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const get = (who, path) => w.call(path, { token: who?.token });
/** Runs fn with outside calls answered by reply(url, init), and hands back the calls made. */
async function outside(reply, fn) {
  const real = globalThis.fetch; const calls = [];
  globalThis.fetch = async (u, init = {}) => { const url = new URL(typeof u === 'string' ? u : u.url); calls.push({ host: url.host, path: url.pathname, method: init.method ?? 'GET' }); return reply(url, init); };
  try { return { out: await fn(), calls }; } finally { globalThis.fetch = real; }
}
const gone = () => new Response(null, { status: 204 });
const FRONT = [
  "create table onboarding_signups (id integer primary key autoincrement, email text not null unique, first_name text not null default '', photo_key text, ip_hash text not null default 'x', created_at text not null)",
  'create table newsletter_subscribers (id integer primary key autoincrement, email text not null unique, created_at text not null)',
  'create table signup_events (id integer primary key autoincrement, email text not null, created_at text not null)',
  'create table signup_kindness_code (id integer primary key autoincrement, email text not null, agreed_at text not null)',
  'create table contact_messages (id integer primary key autoincrement, email text not null, topic text not null, message text not null, created_at text not null)',
];
async function onWebsite(email, at = ago(2), topic = 'general') {
  const photo = `signup/${crypto.randomUUID()}.jpg`; kv.set(photo, 1);
  await front.batch([
    front.prepare('insert into onboarding_signups (email, first_name, photo_key, created_at) values (?1, ?2, ?3, ?4)').bind(email, 'Ana', photo, at),
    front.prepare('insert into newsletter_subscribers (email, created_at) values (?1, ?2)').bind(email, at),
    front.prepare('insert into signup_events (email, created_at) values (?1, ?2)').bind(email, at),
    front.prepare('insert into signup_kindness_code (email, agreed_at) values (?1, ?2)').bind(email, at),
    front.prepare('insert into contact_messages (email, topic, message, created_at) values (?1, ?2, ?3, ?4)').bind(email, topic, 'Hello', at),
  ]);
  return photo;
}
const websiteRows = async (email) => {
  const out = {};
  for (const t of ['onboarding_signups', 'newsletter_subscribers', 'signup_events', 'signup_kindness_code', 'contact_messages']) out[t] = (await front.prepare(`select count(*) as n from ${t} where email = ?1`).bind(email).first()).n;
  return out;
};
const NONE = { onboarding_signups: 0, newsletter_subscribers: 0, signup_events: 0, signup_kindness_code: 0, contact_messages: 0 };

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: SECRET }, d1: { FRONT_DB: 'front-' + Math.random() } });
  front = await w.mf.getD1Database('FRONT_DB');
  for (const s of FRONT) await front.prepare(s).run();
  boss = await person({ name: 'Rae Okafor', role: 'super_admin' });
});
after(async () => { await w?.mf.dispose(); });
beforeEach(async () => { for (const id of SWITCHES) await setModule(id, false); });

// Delete everywhere ---------------------------------------------------------------------------------------------------

test('erase everywhere, off: deleting an account queues nothing', async () => {
  const p = await person();
  assert.equal((await post(p, '/account/delete', { confirmHandle: p.handle })).status, 200);
  assert.equal(await count('select count(*) as n from privacy_erasures'), 0);
});

test('erase everywhere: self-delete clears the website, Brevo, OneSignal and the uploads, then forgets the address', async () => {
  await on('erase_everywhere');
  const p = await person(); const other = await person();
  const photo = await onWebsite(p.email); await onWebsite(other.email);
  kv.set(`pictures/profile/${p.id}/avatar/800/a.jpg`, 1); kv.set(`pictures/profile/${other.id}/avatar/800/a.jpg`, 1);
  assert.equal((await post(p, '/account/delete', { confirmHandle: p.handle })).status, 200);
  assert.deepEqual((await all('select job from privacy_erasures order by job')).map((r) => r.job), ['brevo', 'onesignal', 'uploads', 'website']);
  const { out, calls } = await outside(gone, () => runErasures(env()));
  assert.deepEqual(out, { done: 4, waiting: 0 });
  assert.deepEqual(await websiteRows(p.email), NONE);
  assert.equal((await websiteRows(other.email)).onboarding_signups, 1, 'nobody else is touched');
  assert.ok(!kv.has(photo) && !kv.has(`pictures/profile/${p.id}/avatar/800/a.jpg`), 'their photos go');
  assert.ok(kv.has(`pictures/profile/${other.id}/avatar/800/a.jpg`), 'someone else’s stay');
  assert.deepEqual(calls.map((c) => [c.method, c.host, c.path.split('/').slice(0, 4).join('/')]).sort(), [
    ['DELETE', 'api.brevo.com', '/v3/contacts/' + encodeURIComponent(p.email)], ['DELETE', 'api.brevo.com', '/v3/smtp/log'], ['DELETE', 'api.onesignal.com', '/apps/app-1/users']]);
  assert.equal(await count('select count(*) as n from privacy_erasures where detail is not null or error is not null'), 0, 'no address or id is left in the queue');
});

test('erase everywhere: what can’t be reached is tried again, shows after a day, and never writes the address down', async () => {
  await on('erase_everywhere');
  await w.db.prepare('delete from privacy_erasures').run();
  const p = await person();
  await post(p, '/account/delete', { confirmHandle: p.handle });
  await outside(() => { throw new TypeError(`no route to ${p.email}`); }, () => runErasures(env()));
  const stuck = await all('select job, tries, error, next_try_at from privacy_erasures where done_at is null order by job');
  assert.deepEqual(stuck.map((r) => [r.job, r.tries]), [['brevo', 1], ['onesignal', 1]]);
  assert.ok(stuck.every((r) => !r.error.includes(p.email) && r.next_try_at > new Date().toISOString()));
  assert.equal(await erasuresStuck(env()), 0, 'not yet a day old');
  await w.db.prepare('update privacy_erasures set created_at = ?1, next_try_at = ?1 where done_at is null').bind(ago(2)).run();
  assert.equal(await erasuresStuck(env()), 2);
  await setModule('erase_everywhere', false); // work already queued is still finished
  const { out } = await outside(() => new Response('{}', { status: 404 }), () => runErasures(env()));
  assert.deepEqual(out, { done: 2, waiting: 0 });
});

test('erase everywhere: someone who signs up again after deleting keeps the new sign-up, and their emails', async () => {
  await on('erase_everywhere');
  await w.db.prepare('delete from privacy_erasures').run();
  const p = await person();
  await post(p, '/account/delete', { confirmHandle: p.handle });
  await onWebsite(p.email, new Date(Date.now() + 1000).toISOString());
  await person({ email: p.email });
  const { calls } = await outside(gone, () => runErasures(env()));
  assert.equal((await websiteRows(p.email)).onboarding_signups, 1);
  assert.ok(!calls.some((c) => c.host === 'api.brevo.com'));
});

test('erase everywhere: a message sent as a concern is left for a person', async () => {
  await on('erase_everywhere');
  const p = await person(); await onWebsite(p.email, ago(1), 'concern');
  await post(p, '/account/delete', { confirmHandle: p.handle });
  await outside(gone, () => runErasures(env()));
  assert.deepEqual(await websiteRows(p.email), { ...NONE, contact_messages: 1 });
});

// Time limits ---------------------------------------------------------------------------------------------------------

test('time limits: 12 months for sign-ups who never joined and contact messages, 3 years for the staff log', async () => {
  assert.deepEqual([LIMITS, REMOVAL_DAYS], [{ signupDays: 365, contactDays: 365, auditDays: 1095 }, 730]);
  const card = (email, days, status = 'new', profile = null) => w.db.prepare(`insert into onboarding_signups (id, email, first_name, last_name, role, country, city, why_joining, status, profile_id, created_at, updated_at)
    values (?1, ?2, 'A', 'B', 'Director', 'US', 'Newark', '[]', ?3, ?4, ?5, ?5)`).bind(crypto.randomUUID(), email, status, profile, ago(days)).run();
  const m = await person();
  await card('old@example.test', 400); await card('new@example.test', 300); await card(m.email, 500, 'joined', m.id);
  await onWebsite('old@example.test', ago(400)); await onWebsite('new@example.test', ago(300)); await onWebsite('worry@example.test', ago(400), 'concern'); await onWebsite(m.email, ago(500));
  assert.deepEqual(await runTimeLimits(env()), { off: true });
  assert.equal(await count("select count(*) as n from onboarding_signups where email = 'old@example.test'"), 1, 'off: nothing goes');
  assert.equal((await withTimeLimits(env(), { audit_days: null })).audit_days, null);
  await on('data_time_limits');
  const r = await runTimeLimits(env());
  assert.equal(r.signups, 1);
  assert.deepEqual((await all("select email from onboarding_signups where email in ('old@example.test', 'new@example.test', ?1) order by email", m.email)).map((x) => x.email).sort(), ['new@example.test', m.email].sort());
  const old = await websiteRows('old@example.test');
  assert.deepEqual([old.onboarding_signups, old.contact_messages], [0, 0]);
  assert.equal((await websiteRows('new@example.test')).onboarding_signups, 1);
  assert.equal((await websiteRows('worry@example.test')).contact_messages, 1, 'a concern waits for a person');
  assert.equal((await websiteRows(m.email)).onboarding_signups, 1, 'a member’s card goes with their account, not before');
  assert.equal((await withTimeLimits(env(), { audit_days: null })).audit_days, 1095);
  assert.equal((await withTimeLimits(env(), { audit_days: 400 })).audit_days, 400, 'a limit the Super Admin set wins');
});

// The full copy -------------------------------------------------------------------------------------------------------

test('full copy: every table and column named exists, and no staff or security column can come through', async () => {
  for (const [table, col] of Object.entries(COPY_TABLES)) {
    const cols = (await all(`select name from pragma_table_info('${table}')`)).map((r) => r.name);
    assert.ok(cols.includes(col), `${table}.${col}`);
  }
  for (const c of ['token_hash', 'staff_note', 'internal_notes', 'granted_by', 'ip', 'client_ip', 'stripe_customer_id', 'resolved_at', 'photo_key']) assert.ok(DROP.test(c), c);
  for (const c of ['body', 'created_at', 'headline', 'description', 'membership', 'zip']) assert.ok(!DROP.test(c), c);
});

test('full copy: the download holds the rest only while on, with nothing the team wrote', async () => {
  const p = await person(); const other = await person();
  await onWebsite(p.email);
  await w.db.batch([
    w.db.prepare("insert into talent_listings (profile_id, headline, updated_at) values (?1, 'Actor', ?2)").bind(p.id, ago(1)),
    w.db.prepare('insert into member_blocks (blocker_id, blocked_id, created_at) values (?1, ?2, ?3)').bind(other.id, p.id, ago(1)),
  ]);
  const before = (await get(p, '/account/export')).body;
  assert.ok(!('everythingElse' in before));
  await on('full_data_copy');
  const after = (await get(p, '/account/export')).body;
  assert.equal(after.everythingElse.talent_listings[0].headline, 'Actor');
  assert.ok(!JSON.stringify(after).includes(other.id), 'that someone blocked them stays between that person and us');
  assert.equal(after.website.signUp.length, 1);
  assert.ok(!('ip_hash' in after.website.signUp[0]) && !('photo_key' in after.website.signUp[0]));
  assert.deepEqual(Object.keys(before).filter((k) => !(k in after)), [], 'the download keeps everything it had');
});

// The newsletter --------------------------------------------------------------------------------------------------------

test('newsletter, ask first: only members who chose it get it, and the setting reads off until they do', async () => {
  const [never, yes, no] = [await person(), await person(), await person()];
  await setModule('newsletter', true);
  assert.equal(await newsletterChoiceSql(env()), '');
  assert.deepEqual((await get(never, '/newsletter/me')).body, { optIn: true, available: false }, 'off: on by default, as today');
  await on('newsletter_ask_first');
  assert.deepEqual((await get(never, '/newsletter/me')).body, { optIn: false, available: false, askFirst: true });
  await post(yes, '/newsletter/me', { optIn: true }); await post(no, '/newsletter/me', { optIn: false });
  assert.equal((await get(yes, '/newsletter/me')).body.optIn, true);
  const ids = (await all(`select p.id from profiles p left join account_settings s on s.profile_id = p.id where coalesce(s.newsletter_opt_in, 1) = 1${await newsletterChoiceSql(env())}`)).map((r) => r.id);
  assert.deepEqual(ids, [yes.id]);
});

// Union status --------------------------------------------------------------------------------------------------------

test('union status: kept only with the member’s yes, and shown to others only then', async () => {
  await setModule('talent', true);
  const a = await person({ extra: { tier: 'talent' } });
  const listing = { listed: true, headline: 'Actor for hire', union_status: 'sag_aftra', skills: [], gear: [], availability: 'open', travel: 'local' };
  assert.deepEqual((await get(a, '/talent/union-ask')).body, { ask: false, agreed: false });
  assert.equal((await post(a, '/talent/listing', listing)).status, 200, 'off: saved as before');
  assert.ok(!('union_agreed' in (await get(a, '/talent/listing')).body));
  await on('union_status_consent');
  const mine = (await get(a, '/talent/listing')).body;
  assert.deepEqual([mine.union_status, mine.union_agreed], ['sag_aftra', false], 'asked again, for a status from before');
  const refused = await post(a, '/talent/listing', listing);
  assert.equal(refused.status, 400); assert.match(refused.body.errors.join(' '), /Tick the box/);
  await w.db.prepare("insert or ignore into role_categories (id, label, sort_order) values ('actor', 'Actors', 1)").run();
  await w.db.prepare("insert or ignore into roles (id, label, category_id, aliases, active, custom) values ('actor', 'Actor', 'actor', '[]', 1, 0)").run();
  await w.db.prepare("insert into profile_roles (profile_id, role_id, rank) values (?1, 'actor', 1)").bind(a.id).run();
  const shown = async () => (await post(boss, '/talent/find', { side: 'actors' })).body.find((r) => r.profile_id === a.id).union_status;
  assert.equal(await shown(), null, 'hidden from others until they agree');
  assert.equal((await post(a, '/talent/listing', { ...listing, union_agreed: true })).body.union_agreed, true);
  assert.equal(await shown(), 'sag_aftra');
  assert.equal(await count('select count(*) as n from privacy_union_consent where profile_id = ?1', a.id), 1);
  await post(a, '/talent/listing', { ...listing, union_status: null });
  assert.equal(await count('select count(*) as n from privacy_union_consent where profile_id = ?1', a.id), 0, 'clearing the status takes the yes back');
});

// Tracking by region --------------------------------------------------------------------------------------------------

test('email tracking: off for the EU, the EEA, the UK and unknown countries, as before for everyone else', async () => {
  for (const c of ['FR', 'de', 'Germany', 'GB', 'UK', 'NO', 'Ireland', '', null, undefined]) assert.equal(mayTrackCountry(c), false, String(c));
  for (const c of ['US', 'CA', 'United States', 'BR', 'CH']) assert.equal(mayTrackCountry(c), true, c);
  const at = async (country) => { const p = await person(); await w.db.prepare(`insert into onboarding_signups (id, email, first_name, last_name, role, country, city, why_joining, created_at, updated_at)
    values (?1, ?2, 'A', 'B', 'Director', ?3, 'X', '[]', ?4, ?4)`).bind(crypto.randomUUID(), p.email, country, ago(1)).run(); return p.email; };
  const [paris, newark] = [await at('FR'), await at('US')];
  assert.deepEqual(await trackingFlag(env(), paris), {}, 'the switch is off');
  await on('regional_email_tracking');
  assert.deepEqual(await trackingFlag(env(), paris), { contactPixelTrackingConsent: false });
  assert.deepEqual(await trackingFlag(env(), newark), {});
  assert.deepEqual(await trackingFlag(env(), 'who@example.test'), { contactPixelTrackingConsent: false });
  assert.deepEqual(await trackingFlag(env(), paris, false), {}, 'a run that read the switch once says so');
});

// The removal record --------------------------------------------------------------------------------------------------

test('removal record: two years, scrambled, for the Super Admin to see; it blocks nobody', async () => {
  await setModule('member_actions', true); await setModule('members', true); await setModule('onboarding', true);
  const p = await person(); const leaver = await person();
  assert.deepEqual(await removalStatements(env(), p.email, 'threats'), [], 'off: nothing is kept');
  await on('removal_record');
  assert.equal((await post(boss, `/admin/members/${p.id}/delete`, { confirm_text: 'DELETE', reason: 'threats' })).status, 200);
  await post(leaver, '/account/delete', { confirmHandle: leaver.handle });
  const rows = await all('select * from privacy_removals');
  assert.equal(rows.length, 1, 'leaving on your own is never recorded');
  assert.ok(!JSON.stringify(rows).includes(p.email) && !JSON.stringify(rows).includes(p.id), 'no address, name or id');
  assert.equal(rows[0].reason, 'threats');
  assert.equal(Math.round((Date.parse(rows[0].keep_until) - Date.parse(rows[0].removed_at)) / DAY), 730);
  assert.equal((await removalsFor(env(), [p.email.toUpperCase(), leaver.email])).size, 1);
  const card = { email: p.email, first_name: 'Ana', last_name: 'Reyes', role: 'Director', country: 'US', state: 'NJ', city: 'Newark', why_joining: ['find_collaborators'] };
  await w.db.prepare(`insert into onboarding_signups (id, email, first_name, last_name, role, country, city, why_joining, created_at, updated_at) values (?1, ?2, 'Ana', 'Reyes', 'Director', 'US', 'Newark', '[]', ?3, ?3)`)
    .bind(crypto.randomUUID(), card.email, ago(0)).run();
  const listed = (await get(boss, '/admin/onboarding')).body.cards;
  assert.equal(listed.find((c) => c.email === p.email).removed_before.reason, 'threats');
  assert.ok(listed.filter((c) => c.email !== p.email).every((c) => !('removed_before' in c)));
  await w.db.prepare('update privacy_removals set keep_until = ?1').bind(ago(1)).run();
  await setModule('removal_record', false);
  assert.equal((await (await runPrivacyDaily(env())).json()).records, 1, 'past two years it goes, whatever the switch');
});

// The AI Moderator -----------------------------------------------------------------------------------------------------

test('AI Moderator: reads the model’s answers, and flags nothing it can’t read', () => {
  assert.deepEqual(readVerdict({ response: 'safe' }), []);
  assert.deepEqual(readVerdict({ response: '\n\nunsafe\nS1,S10' }), ['S1', 'S10']);
  assert.deepEqual(readVerdict({ response: { safe: false, categories: ['S7'] } }), ['S7']);
  assert.equal(readVerdict({ response: 'I think so' }), null);
});

test('AI Moderator: puts a flag in the queue for a person and does nothing else', async () => {
  const p = await person({ name: 'Secret Name' }); const bot = await person({ extra: { is_ai: 1 } });
  const write = async (by, body, visibility = 'members') => { const id = crypto.randomUUID(); await w.db.prepare('insert into posts (id, author_id, visibility, body, created_at) values (?1, ?2, ?3, ?4, ?5)').bind(id, by.id, visibility, body, ago(0.1)).run(); return id; };
  await w.db.prepare('delete from posts').run();
  const bad = await write(p, 'BAD words'); const fine = await write(p, 'See you on set', 'public'); await write(bot, 'BAD from a guide'); const tax = await write(p, 'ADVICE about taxes');
  const said = []; const seen = [];
  const AI = { run: async (_m, { messages }) => { seen.push(messages); const t = messages[0].content; said.push(t); return { response: t.includes('BAD') ? 'unsafe\nS10' : t.includes('ADVICE') ? 'unsafe\nS6' : 'safe' }; } };
  assert.deepEqual(await (await runAiModerator(env({ AI }))).json(), { off: true });
  await on('ai_moderator');
  assert.equal((await runAiModerator(env())).status, 503, 'no AI connected: nothing is read');
  const state = async () => ({ posts: await all('select * from posts order by id'), people: await all('select * from profiles order by id'), sanctions: await count('select count(*) as n from member_sanctions') });
  const was = await state();
  assert.deepEqual(await (await runAiModerator(env({ AI }))).json(), { read: 3, flagged: 1 });
  assert.deepEqual(await state(), was, 'no post, member or sanction changed');
  assert.ok(!JSON.stringify(seen).includes('Secret') && !JSON.stringify(seen).includes(p.id) && !JSON.stringify(seen).includes(p.handle), 'only the words are read');
  assert.ok(!said.some((t) => t.includes('guide')));
  const reports = await all('select post_id, reporter_id, reason, status, note from reports');
  assert.equal(reports.length, 1);
  assert.deepEqual([reports[0].post_id, reports[0].reporter_id, reports[0].reason, reports[0].status], [bad, null, 'hate', 'open']);
  assert.match(reports[0].note, /You decide/);
  assert.deepEqual(await (await runAiModerator(env({ AI }))).json(), { read: 0, flagged: 0 }, 'each version is read once');
  await w.db.prepare('update posts set edited_at = ?2 where id = ?1').bind(bad, new Date(Date.now() + 50).toISOString()).run();
  await runAiModerator(env({ AI }));
  assert.equal(await count('select count(*) as n from reports'), 1, 'one open flag at a time');
  assert.ok(fine && tax && DAILY_MAX === 300);
});
