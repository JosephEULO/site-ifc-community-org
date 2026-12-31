// Privacy care (PRIV-001): deleting an account everywhere, the time limits, the full copy, the newsletter that asks first,
// the union status consent, email tracking by region, the removal record and the AI Moderator that only flags. Every
// switch starts off and changes nothing while off. Made-up people only; Brevo, OneSignal and the AI are answered by a fake.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { runErasures, erasuresStuck, runTimeLimits, runPrivacyDaily, withTimeLimits, removalsFor, removalStatements, previewTimeLimits, LIMITS, REMOVAL_DAYS } from '../src/modules/privacyCare.js';
import { newsletterChoiceSql } from '../src/modules/newsletterChoice.js';
import { MEMBER_LINKS } from '../src/memberLinks.js';
import { previewUpkeep } from '../src/modules/operations.js';
import { COPY_TABLES, DROP, LEFT_OUT } from '../src/modules/privacyExport.js';
import { mayTrackCountry, trackingFlag } from '../src/regionalTracking.js';
import { readVerdict, runAiModerator, DAILY_MAX } from '../src/modules/aiModerator.js';

const DAY = 86400e3;
const SECRET = 'test-secret-that-is-long-enough-0123456789';
const SWITCHES = ['privacy_care', 'erase_everywhere', 'data_time_limits', 'full_data_copy', 'newsletter_ask_first', 'union_status_consent', 'regional_email_tracking', 'removal_record', 'ai_moderator'];
const ago = (days) => new Date(Date.now() - days * DAY).toISOString();
let w; let front; let n = 0; let boss;
const kv = new Map(); // the fake MEDIA
const bucket = (map) => ({ list: async ({ prefix }) => ({ objects: [...map.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })), truncated: false }),
  delete: async (keys) => { for (const k of [].concat(keys)) map.delete(k); } });
const MEDIA = bucket(kv);
const env = (more = {}) => ({ DB: w.db, FRONT_DB: front, MEDIA, AUTH_SECRET: SECRET, BREVO_API_KEY: 'fake', ONESIGNAL_APP_ID: 'app-1', ONESIGNAL_API_KEY: 'fake', ...more });
const setModule = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?1, ?2)').bind(id, on ? 1 : 0).run();
const on = async (...ids) => { for (const id of ['privacy_care', ...ids]) await setModule(id, true); };
const first = (sql, ...b) => w.db.prepare(sql).bind(...b).first();
const all = async (sql, ...b) => (await w.db.prepare(sql).bind(...b).all()).results;
/** A community sign-up card, days old; o: status, profile, updated and invited (days ago), website (its address there), token. */
const card = async (email, days, o = {}) => { const id = crypto.randomUUID(); await w.db.prepare(`insert into onboarding_signups (id, email, first_name, last_name, role, country, city, why_joining, status, profile_id, created_at, updated_at, invited_at, website_email, invite_token, invite_expires_at)
  values (?1, ?2, 'A', 'B', 'Director', 'US', 'Newark', '[]', ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`).bind(id, email, o.status ?? 'new', o.profile ?? null, ago(days), ago(o.updated ?? days), o.invited === undefined ? null : ago(o.invited), o.website ?? null, o.token ?? null, o.token ? ago(o.expires ?? -5) : null).run(); return id; };
const cardsLeft = (...emails) => count('select count(*) as n from onboarding_signups where email in (select value from json_each(?1))', JSON.stringify(emails));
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
  "create table onboarding_signups (id integer primary key autoincrement, email text not null unique, first_name text not null default '', photo_key text, ip_hash text not null default 'x', created_at text not null, updated_at text not null)",
  'create table newsletter_subscribers (id integer primary key autoincrement, email text not null unique, created_at text not null)',
  `create table signup_events (id integer primary key autoincrement, email text not null, event text not null default 'x', detail text not null default '', created_at text not null)`,
  'create table signup_kindness_code (id integer primary key autoincrement, email text not null, agreed_at text not null)',
  'create table contact_messages (id integer primary key autoincrement, email text not null, topic text not null, message text not null, created_at text not null)',
];
async function onWebsite(email, at = ago(2), topic = 'general') {
  const photo = `signup/${crypto.randomUUID()}.jpg`; kv.set(photo, 1);
  await front.batch([
    front.prepare('insert into onboarding_signups (email, first_name, photo_key, created_at, updated_at) values (?1, ?2, ?3, ?4, ?4)').bind(email, 'Ana', photo, at),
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
/** In the part of the download every member gets (members.js, exportAccount). */
const IN_BASE = new Set(['account_settings.profile_id', 'card_shares.sharer_id', 'comments.author_id', 'guide_log.target_profile_id', 'guide_memories.profile_id', 'lab_applications.profile_id',
  'posts.author_id', 'profile_reels.profile_id', 'profile_roles.profile_id', 'projects.owner_id', 'reactions.profile_id', 'space_members.profile_id', 'space_moderators.profile_id']);
/** In the full copy under a name of its own: connections, accountActions, signUpCard. */
const NAMED = new Set(['connections.requester_id', 'connections.addressee_id', 'member_sanctions.profile_id', 'onboarding_signups.profile_id']);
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

test('erase everywhere: an old website card renewed after the account was deleted stays, with what belongs to it', async () => {
  await on('erase_everywhere');
  await w.db.prepare('delete from privacy_erasures').run();
  const p = await person(); await onWebsite(p.email, ago(30));
  await post(p, '/account/delete', { confirmHandle: p.handle });
  // The website keeps created_at when someone signs up again, and moves updated_at.
  await front.prepare('update onboarding_signups set updated_at = ?2 where email = ?1').bind(p.email, new Date(Date.now() + 1000).toISOString()).run();
  const { calls } = await outside(gone, () => runErasures(env()));
  assert.deepEqual(await websiteRows(p.email), { onboarding_signups: 1, newsletter_subscribers: 1, signup_events: 1, signup_kindness_code: 1, contact_messages: 0 });
  assert.ok(!calls.some((c) => c.host === 'api.brevo.com'), 'they get emails again, so the contact stays');
});

test('erase everywhere: every address of theirs, and never one that is somebody else’s', async () => {
  await on('erase_everywhere');
  await w.db.prepare('delete from privacy_erasures').run();
  const p = await person(); const other = await person();
  await card('first-address@example.test', 40, { status: 'joined', profile: p.id, website: 'website-address@example.test' });
  const theirs = await card(p.email, 40, { status: 'joined', profile: other.id }); // the same address, on another member's card
  await onWebsite('website-address@example.test', ago(40)); await onWebsite(p.email, ago(40));
  await post(p, '/account/delete', { confirmHandle: p.handle });
  const queued = (await all("select job, detail from privacy_erasures where job in ('website', 'brevo')")).map((r) => `${r.job} ${JSON.parse(r.detail).email}`).sort();
  assert.deepEqual(queued, ['brevo first-address@example.test', `brevo ${p.email}`, 'brevo website-address@example.test', 'website first-address@example.test', 'website website-address@example.test'].sort());
  await outside(gone, () => runErasures(env()));
  assert.deepEqual(await websiteRows('website-address@example.test'), NONE);
  assert.equal((await websiteRows(p.email)).onboarding_signups, 1);
  assert.equal(await count('select count(*) as n from onboarding_signups where id = ?1', theirs), 1, 'the other member keeps their card');
});

test('erase everywhere: the emails kept by card go too, as they do with the switch off', async () => {
  for (const sw of [false, true]) {
    await setModule('privacy_care', sw); await setModule('erase_everywhere', sw);
    const p = await person(); const id = await card(p.email, 40, { status: 'joined', profile: p.id });
    await w.db.prepare("insert into email_sent_copies (id, signup_id, series, email, sent_at) values (?1, ?2, '1', ?3, ?4)").bind(crypto.randomUUID(), id, `older-${sw}@example.test`, ago(30)).run();
    assert.equal((await post(p, '/account/delete', { confirmHandle: p.handle })).status, 200);
    assert.equal(await count('select count(*) as n from email_sent_copies where signup_id = ?1', id), 0, String(sw));
  }
});

test('erase everywhere: challenge scripts and the backup’s copies go with the uploads', async () => {
  await on('erase_everywhere');
  await w.db.prepare('delete from privacy_erasures').run();
  const p = await person(); const other = await person(); const ch = crypto.randomUUID();
  const mine = `challenge-scripts/${ch}/${p.id}/no-entry-names-it.pdf`; const others = `challenge-scripts/${ch}/${other.id}/abcdefgh12.pdf`;
  const pic = `pictures/profile/${p.id}/avatar/800/a.jpg`; const otherPic = `pictures/profile/${other.id}/avatar/800/a.jpg`;
  const backup = new Map([mine, others, pic, otherPic].flatMap((k) => [[`current/${k}`, 1], [`versions/2026-12-01/${k}`, 1]]));
  for (const k of [mine, others, pic, otherPic]) kv.set(k, 1);
  await w.db.prepare("insert into privacy_erasures (id, job, detail, created_at, next_try_at) values (?1, 'uploads', ?2, ?3, ?3)")
    .bind(crypto.randomUUID(), JSON.stringify({ id: p.id, projects: [], photos: [] }), ago(0)).run();
  const { out } = await outside(gone, () => runErasures(env({ MEDIA_BACKUP: bucket(backup) })));
  assert.deepEqual(out, { done: 1, waiting: 0 });
  assert.ok(!kv.has(mine) && !kv.has(pic) && kv.has(others) && kv.has(otherPic));
  assert.deepEqual([...backup.keys()].sort(), [others, otherPic].flatMap((k) => [`current/${k}`, `versions/2026-12-01/${k}`]).sort());
});

test('erase everywhere: a renewed card keeps its photo, and the community newsletter list lets go of every address', async () => {
  await on('erase_everywhere');
  await w.db.prepare('delete from privacy_erasures').run();
  const p = await person(); const photo = await onWebsite(p.email, ago(30)); const old = `signup/${crypto.randomUUID()}.jpg`; kv.set(old, 1);
  const id = await card(p.email, 30, { status: 'joined', profile: p.id }); await w.db.prepare('update onboarding_signups set photo_key = ?2 where id = ?1').bind(id, photo).run();
  const two = await card('second-card@example.test', 30, { status: 'joined', profile: p.id }); await w.db.prepare('update onboarding_signups set photo_key = ?2 where id = ?1').bind(two, old).run();
  await w.db.prepare('insert into newsletter_subscribers (id, email, consented_at, confirmed_at) values (?1, ?2, ?3, ?3)').bind(crypto.randomUUID(), 'second-card@example.test', ago(30)).run();
  await post(p, '/account/delete', { confirmHandle: p.handle });
  assert.equal(await count("select count(*) as n from newsletter_subscribers where email = 'second-card@example.test'"), 0);
  await front.prepare('update onboarding_signups set updated_at = ?2 where email = ?1').bind(p.email, new Date(Date.now() + 1000).toISOString()).run();
  await outside(gone, () => runErasures(env()));
  assert.ok(kv.has(photo) && !kv.has(old));
});

test('erase everywhere: the Super Admin’s Delete leaves a card that is another member’s', async () => {
  await setModule('member_actions', true); await on('erase_everywhere');
  const p = await person(); const other = await person();
  const id = await card(p.email, 40, { status: 'joined', profile: other.id });
  assert.equal((await post(boss, `/admin/members/${p.id}/delete`, { confirm_text: 'DELETE' })).status, 200);
  assert.equal(await count('select count(*) as n from onboarding_signups where id = ?1', id), 1);
});

test('erase everywhere: a line logged after the delete goes with the card', async () => {
  await on('erase_everywhere');
  const p = await person(); await onWebsite(p.email, ago(3));
  await post(p, '/account/delete', { confirmHandle: p.handle });
  await front.prepare("insert into signup_events (email, event, created_at) values (?1, 'email_sent', ?2)").bind(p.email, new Date(Date.now() + 1000).toISOString()).run();
  await outside(gone, () => runErasures(env()));
  assert.deepEqual(await websiteRows(p.email), NONE);
});

// Time limits ---------------------------------------------------------------------------------------------------------

test('time limits: 12 months for sign-ups who never joined and contact messages, 3 years for the staff log', async () => {
  assert.deepEqual([LIMITS, REMOVAL_DAYS], [{ signupDays: 365, contactDays: 365, auditDays: 1095 }, 730]);
  const m = await person();
  await card('old@example.test', 400); await card('new@example.test', 300); await card(m.email, 500, { status: 'joined', profile: m.id });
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

test('time limits: a card renewed, invited or still open stays, and so does a member’s website card under another address', async () => {
  await on('data_time_limits');
  const m = await person({ email: 'now@example.test' });
  await card('renewed@example.test', 400, { updated: 2 }); await card('invited@example.test', 400, { status: 'invited', invited: 3 });
  await card('open-invite@example.test', 400, { status: 'invited', invited: 390, token: 'a'.repeat(64) });
  await card('closed-invite@example.test', 400, { status: 'invited', invited: 390, token: 'b'.repeat(64), expires: 300 });
  await card('then@example.test', 400, { status: 'joined', profile: m.id, website: 'website-then@example.test' });
  for (const e of ['then@example.test', 'website-then@example.test', 'renewed@example.test']) await onWebsite(e, ago(400));
  await onWebsite('website-renewed@example.test', ago(400)); await front.prepare("update onboarding_signups set updated_at = ?1 where email = 'website-renewed@example.test'").bind(ago(1)).run();
  await runTimeLimits(env());
  assert.equal(await cardsLeft('renewed@example.test', 'invited@example.test', 'open-invite@example.test', 'then@example.test'), 4);
  assert.equal(await cardsLeft('closed-invite@example.test'), 0);
  for (const e of ['then@example.test', 'website-then@example.test', 'renewed@example.test', 'website-renewed@example.test']) {
    const r = await websiteRows(e); assert.deepEqual([r.onboarding_signups, r.signup_kindness_code], [1, 1], e);
  }
});

test('time limits: a long list of members doesn’t hide an old card behind it', async () => {
  await on('data_time_limits');
  const people = Array.from({ length: 501 }, (_, i) => ({ id: crypto.randomUUID(), email: `many${i}@example.test`, handle: `many${i}` }));
  await w.db.prepare("insert into profiles (id, email, display_name, handle, created_at) select value ->> 'id', value ->> 'email', 'M', value ->> 'handle', ?2 from json_each(?1)").bind(JSON.stringify(people), ago(500)).run();
  await front.prepare("insert into onboarding_signups (email, created_at, updated_at) select value ->> 'email', ?2, ?2 from json_each(?1)").bind(JSON.stringify(people), ago(500)).run();
  await onWebsite('last@example.test', ago(400));
  await runTimeLimits(env());
  assert.equal((await websiteRows('last@example.test')).onboarding_signups, 0);
  assert.equal((await front.prepare("select count(*) as n from onboarding_signups where email like 'many%'").first()).n, 501);
  await w.db.prepare("delete from profiles where handle like 'many%'").run(); await front.prepare("delete from onboarding_signups where email like 'many%'").run();
});

test('time limits: the counts are there before switching on, and match what then goes', async () => {
  await card('count@example.test', 400); await onWebsite('count@example.test', ago(400)); await onWebsite('count2@example.test', ago(400));
  await w.db.prepare("insert into audit_log (actor_id, area, action, created_at) values (null, 'x', 'y', ?1)").bind(ago(1200)).run();
  const dry = (await previewUpkeep(env())).timeLimits;
  assert.equal(dry.on, false);
  assert.ok(dry.signups >= 1 && dry.website >= 2 && dry.messages >= 2 && dry.staffLog >= 1, JSON.stringify(dry));
  assert.equal(await cardsLeft('count@example.test'), 1, 'counting removes nothing');
  assert.ok(!JSON.stringify(dry).includes('example.test'));
  await on('data_time_limits');
  assert.deepEqual(await runTimeLimits(env()), { signups: dry.signups, website: dry.website, messages: dry.messages });
  const left = await previewTimeLimits(env());
  assert.deepEqual([left.on, left.signups, left.website, left.messages], [true, 0, 0, 0]);
});

test('time limits: someone who signed up again on the website keeps their card here and their photo', async () => {
  await on('data_time_limits');
  for (const [mail, site] of [['again@example.test', 'again@example.test'], ['corrected@example.test', 'typed-first@example.test']]) {
    const photo = await onWebsite(site, ago(400)); const id = await card(mail, 400, { website: site });
    await w.db.prepare('update onboarding_signups set photo_key = ?2 where id = ?1').bind(id, photo).run();
    await front.prepare('update onboarding_signups set updated_at = ?2 where email = ?1').bind(site, ago(1)).run();
    await runTimeLimits(env());
    assert.equal(await cardsLeft(mail), 1); assert.ok(kv.has(photo));
    await front.prepare('update onboarding_signups set updated_at = ?2 where email = ?1').bind(site, ago(400)).run();
    const dry = await runTimeLimits(env(), null, { dry: true });
    assert.deepEqual([dry.signups, dry.website], [1, 1]);
    assert.deepEqual(await runTimeLimits(env()), dry);
    assert.ok(!kv.has(photo));
  }
});

test('time limits: the log lets go of an address when its message goes, and not for a concern', async () => {
  await on('data_time_limits');
  const line = async (mail, topic) => { await onWebsite(mail, ago(400), topic); const m = await front.prepare('select id from contact_messages where email = ?1').bind(mail).first();
    await front.prepare("insert into signup_events (email, event, detail, created_at) values (?1, 'contact_sent', ?2, ?3)").bind(mail, `#${m.id} ${topic}`, ago(400)).run();
    await front.prepare('delete from onboarding_signups where email = ?1').bind(mail).run(); await front.prepare("delete from signup_events where email = ?1 and event = 'x'").bind(mail).run(); };
  await line('asked@example.test', 'general'); await line('worried@example.test', 'concern');
  await runTimeLimits(env());
  assert.deepEqual([(await websiteRows('asked@example.test')).signup_events, (await websiteRows('worried@example.test')).signup_events], [0, 1]);
});

test('time limits: the preview still answers when the website’s database doesn’t', async () => {
  const broken = { prepare: () => { throw new Error('no'); } };
  const p = await previewUpkeep(env({ FRONT_DB: broken }));
  assert.equal(p.timeLimits, null); assert.ok(p.wouldRemove);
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

test('full copy: every table a deleted account is cleared from is in the download, or left out for a reason', async () => {
  const base = readFileSync(new URL('../src/modules/members.js', import.meta.url), 'utf8');
  const missing = Object.entries(MEMBER_LINKS).filter(([k, v]) => { const [t, c] = k.split('.'); return v === 'delete' && COPY_TABLES[t] !== c && !LEFT_OUT[k] && !IN_BASE.has(k) && !NAMED.has(k); }).map(([k]) => k);
  assert.deepEqual(missing, []);
  for (const k of IN_BASE) assert.ok(k === 'card_shares.sharer_id' ? base.includes('exportEngagement(env, me)') : base.includes(`from ${k.split('.')[0]}`), k);
  for (const k of Object.keys(LEFT_OUT)) assert.ok(k in MEMBER_LINKS, k);
});

test('full copy: only their own card, and no decision nobody has made', async () => {
  await on('full_data_copy');
  const x = await person(); const y = await person();
  const id = await card(y.email, 40, { status: 'joined', profile: x.id });
  await w.db.prepare("update onboarding_signups set city = 'Xtown' where id = ?1").bind(id).run();
  const act = (status) => w.db.prepare("insert into member_sanctions (id, profile_id, level, reason_key, note, status, applied_by, applied_by_ai, created_at) values (?1, ?2, 2, 'other', 'a note by the team', ?3, null, 1, ?4)").bind(crypto.randomUUID(), y.id, status, ago(1)).run();
  await act('proposed'); await act('pending_confirm'); await act('rejected');
  const one = (await get(y, '/account/export')).body;
  assert.ok(!JSON.stringify(one).includes('Xtown'));
  assert.ok(!('accountActions' in one.everythingElse));
  await act('active');
  const two = (await get(y, '/account/export')).body;
  assert.equal(two.everythingElse.accountActions.length, 1);
  assert.ok(!JSON.stringify(two).includes('a note by the team'));
  assert.equal((await get(x, '/account/export')).body.signUpCard[0].city, 'Xtown');
});

test('full copy: emails, sign-ins and listing dates are in it; keys and codes are not', async () => {
  await on('full_data_copy');
  const p = await person();
  await w.db.batch([
    w.db.prepare("insert into email_sent_copies (id, signup_id, series, email, sent_at) values (?1, 'gone', '1', ?2, ?3)").bind(crypto.randomUUID(), p.email, ago(3)),
    w.db.prepare("insert into passkeys (credential_id, profile_id, public_key, alg, name, created_at) values ('cred-secret', ?1, 'key-secret', -7, 'My phone', ?2)").bind(p.id, ago(3)),
  ]);
  const staff = await person();
  await w.db.prepare("insert into notifications (profile_id, kind, actor_id, created_at) values (?1, 'film_review', ?2, ?3)").bind(p.id, staff.id, ago(1)).run();
  const more = (await get(p, '/account/export')).body.everythingElse;
  assert.equal(more.notifications.length, 1); assert.ok(!JSON.stringify(more).includes(staff.id), 'not who decided');
  assert.equal(more.email_sent_copies.length, 1);
  assert.deepEqual(Object.keys(more.sessions[0]).filter((k) => /hash/.test(k)), []);
  assert.equal(more.passkeys[0].name, 'My phone');
  assert.ok(!JSON.stringify(more).includes('cred-secret') && !JSON.stringify(more).includes('key-secret'));
  assert.ok(!DROP.test('apply_by') && DROP.test('granted_by') && DROP.test('created_by'));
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
  // Someone who confirmed the public form and then joined with the same address chose it already.
  await w.db.prepare('insert into newsletter_subscribers (id, email, consented_at, confirmed_at) values (?1, ?2, ?3, ?3)').bind(crypto.randomUUID(), never.email, ago(30)).run();
  assert.equal((await get(never, '/newsletter/me')).body.optIn, true);
  await post(never, '/newsletter/me', { optIn: false });
  assert.equal((await get(never, '/newsletter/me')).body.optIn, false, 'their own setting wins');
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
  for (const c of ['FR', 'de', 'Germany', 'GB', 'UK', 'NO', 'Ireland', 'GF', 'GP', 'MQ', 'YT', 'RE', 'MF', 'AX', 'Deutschland', 'Holland', 'FRA', 'U.K.', 'ZZ', 'xyz', '', null, undefined]) assert.equal(mayTrackCountry(c), false, String(c));
  for (const c of ['US', 'us', 'USA', 'CA', 'United States', 'Canada', 'BR', 'CH']) assert.equal(mayTrackCountry(c), true, c);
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

test('removal record: a removal from the trash is one too', async () => {
  await setModule('member_actions', true); await on('removal_record'); await w.db.prepare('delete from privacy_removals').run();
  const p = await person(); const t = await post(boss, '/trash', { kind: 'member', item: p.id });
  assert.equal((await post(boss, `/trash/${t.body}/purge`, {})).status, 200);
  assert.equal(await count("select count(*) as n from privacy_removals where reason = 'other'"), 1);
});

test('removal record: an invite nobody accepted is not a removed member', async () => {
  await setModule('member_actions', true); await on('removal_record'); await w.db.prepare('delete from privacy_removals').run();
  const p = await person();
  await w.db.prepare('insert into member_invites (profile_id, created_at, expires_at, cancelled_at) values (?1, ?2, ?3, ?2)').bind(p.id, ago(3), ago(-3)).run();
  const t = await post(boss, '/trash', { kind: 'member', item: p.id });
  assert.equal((await post(boss, `/trash/${t.body}/purge`, {})).status, 200);
  assert.equal(await count('select count(*) as n from privacy_removals'), 0);
});

// The AI Moderator -----------------------------------------------------------------------------------------------------

test('AI Moderator: reads the model’s answers, and flags nothing it can’t read', () => {
  assert.deepEqual(readVerdict({ response: 'safe' }), []);
  assert.deepEqual(readVerdict({ response: '\n\nunsafe\nS1,S10' }), ['S1', 'S10']);
  assert.deepEqual(readVerdict({ response: { safe: false, categories: ['S7'] } }), ['S7']);
  assert.deepEqual(readVerdict({ response: 'unsafe' }), ['S0'], 'unsafe without a topic still goes to a person');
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

test('AI Moderator: one it can’t answer never holds up the rest, every try counts toward the day, and pictures alone aren’t sent', async () => {
  await on('ai_moderator');
  for (const t of ['posts', 'reports', 'ai_moderator_checks', 'ai_moderator_days']) await w.db.prepare(`delete from ${t}`).run();
  const p = await person();
  const write = async (body, seconds) => { const id = crypto.randomUUID(); await w.db.prepare("insert into posts (id, author_id, visibility, body, created_at) values (?1, ?2, 'members', ?3, ?4)").bind(id, p.id, body, new Date(Date.now() - seconds * 1000).toISOString()).run(); return id; };
  for (let i = 0; i < 25; i += 1) await write(`ODD ${i}`, 3600 + i);
  await write('', 20); await write('\n', 21); await write('BAD words', 1);
  let calls = 0; const said = [];
  const AI = { run: async (_m, { messages }) => { calls += 1; const t = messages[0].content; said.push(t); if (t === 'ODD 3') throw new Error('no'); return { response: t.includes('ODD') ? 'I think so' : 'unsafe\nS1' }; } };
  for (let i = 0; i < 8; i += 1) await runAiModerator(env({ AI }));
  assert.equal(await count('select count(*) as n from reports'), 1);
  assert.ok(said.every((t) => t.trim() !== ''));
  assert.equal(calls, 26, 'nothing is tried again at once');
  assert.equal((await first('select calls from ai_moderator_days')).calls, calls);
  await w.db.prepare('update ai_moderator_checks set checked_at = ?1 where tries > 0').bind(ago(0.1)).run();
  await w.db.prepare('update posts set created_at = ?1 where created_at > ?1').bind(ago(0.11)).run();
  await runAiModerator(env({ AI }));
  assert.ok(calls > 26, 'later it is');
  await w.db.prepare('update ai_moderator_days set calls = ?1').bind(DAILY_MAX).run();
  assert.equal((await (await runAiModerator(env({ AI }))).json()).full, true);
});
