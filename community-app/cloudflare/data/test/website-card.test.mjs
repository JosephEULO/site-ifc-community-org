// The website card in Super Admin (src/modules/websiteCard.js, onboarding.js listCards; owner, Dec 18, 2026: "What about the
// signup cards in super admin"). While front_door_v2 is on, the Super Admin's list carries what the website holds for each
// card, read live from FRONT_DB: the agreement and its time, the policies read, the place as picked, the other roles and the
// pronouns. Off, the list is exactly as before. Made-up people only.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { agreement, policyReads, websiteDetails } from '../src/modules/websiteCard.js';

let w; let front;
let n = 0;

// The website's table after its migrations 0002 to 0004, and its history table.
const FRONT_TABLE = `create table onboarding_signups ( id integer primary key autoincrement, email text not null unique, first_name text not null,
  last_name text not null, role text not null, role_other text not null default '', role_2 text not null default '', role_3 text not null default '',
  country text not null, country_name text not null default '', state text not null default '', region_code text not null default '',
  city text not null, place_id text not null default '', place_label text not null default '', work_link text not null default '',
  why_joining text not null default '[]', consent text not null default '', consent_at text, unsubscribed_at text,
  photo_key text, bio text, pronouns text, created_at text not null default '2026-12-18T10:00:00.000Z')`;
const EVENTS_TABLE = `create table signup_events (id integer primary key autoincrement, email text not null, event text not null,
  detail text not null default '', created_at text not null default '2026-12-18T10:00:00.000Z')`;

const setModule = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?1, ?2)').bind(id, on ? 1 : 0).run();

async function boss() {
  const id = crypto.randomUUID();
  const token = 'wcard' + String(++n).padStart(4, '0') + 'k'.repeat(40);
  await w.db.batch([
    w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location, created_at) values (?1, ?2, 'Rae Okafor', ?3, 'super_admin', '', ?4)")
      .bind(id, `boss${n}@example.test`, 'wcboss' + n, new Date().toISOString()),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return token;
}

/** The community's copy of a card (what the 10-minute copy made). */
async function communityCard(email, { first = 'Alex', last = 'Rivera', country = 'US', state = 'New Jersey', city = 'Newark', pronouns = null } = {}) {
  const id = crypto.randomUUID();
  await w.db.prepare(`insert into onboarding_signups (id, email, first_name, last_name, role, country, state, city, why_joining, pronouns)
    values (?1, ?2, ?3, ?4, 'Director', ?5, ?6, ?7, '[]', ?8)`).bind(id, email, first, last, country, state, city, pronouns).run();
  return id;
}
const frontCard = (email, cols) => {
  const all = { email, first_name: 'Alex', last_name: 'Rivera', role: 'director', country: 'US', city: 'Newark', ...cols };
  const keys = Object.keys(all);
  return front.prepare(`insert into onboarding_signups (${keys.join(', ')}) values (${keys.map((_, i) => '?' + (i + 1)).join(', ')})`).bind(...keys.map((k) => all[k])).run();
};
const event = (email, ev, detail) => front.prepare('insert into signup_events (email, event, detail) values (?1, ?2, ?3)').bind(email, ev, detail).run();

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' }, d1: { FRONT_DB: 'front-db-' + Math.random() } });
  front = await w.mf.getD1Database('FRONT_DB');
  await front.prepare(FRONT_TABLE).run();
  await front.prepare(EVENTS_TABLE).run();
  await w.db.prepare("insert or ignore into role_categories (id, label, sort_order) values ('crew', 'Crew', 1)").run();
  for (const [id, label] of [['director', 'Director'], ['editor', 'Editor'], ['sound-designer', 'Sound Designer']])
    await w.db.prepare("insert or ignore into roles (id, label, category_id, aliases, active, custom) values (?1, ?2, 'crew', '[]', 1, 0)").bind(id, label).run();
  await setModule('onboarding', true);
});
after(async () => { await w?.mf.dispose(); });

test('agreement: only a version the website knows counts, with its time when it has one', () => {
  assert.deepEqual(agreement('launch-v2', '2026-12-18T15:04:05.123Z'), { consent: 'launch-v2', consent_at: '2026-12-18T15:04:05.123Z' });
  assert.deepEqual(agreement('launch-v1', null), { consent: 'launch-v1', consent_at: null });
  for (const bad of ['', '  ', 'launch-v3', 'yes', null, undefined, 1]) assert.deepEqual(agreement(bad, '2026-12-18T15:04:05Z'), { consent: null, consent_at: null }, String(bad));
  assert.equal(agreement('launch-v2', 'yesterday').consent_at, null);
});

test('policyReads: one entry per policy, in order, each step at its earliest time; odd events are left out', () => {
  const reads = policyReads([
    { event: 'policy_confirmed', detail: 'code-of-conduct v1 at 2026-12-18T16:52:03.120Z' },
    { event: 'policy_opened', detail: 'code-of-conduct v1 at 2026-12-18T16:50:00.000Z' },
    { event: 'policy_opened', detail: 'code-of-conduct v1 at 2026-12-18T17:50:00.000Z' },
    { event: 'policy_opened', detail: 'terms-of-service v2 at 2026-12-18T16:40:00.000Z' },
    { event: 'policy_reached_end', detail: 'privacy-policy ? at 2026-12-18T16:41:00.000Z' },
    { event: 'policy_flew', detail: 'privacy-policy v1 at 2026-12-18T16:41:00.000Z' },
    { event: 'signed_up', detail: '' },
    { event: 'policy_opened', detail: 'cookie-policy v1 at 2026-12-18T16:41:00.000Z' },
  ]);
  assert.deepEqual(reads, [
    { doc: 'terms-of-service', version: '2', steps: { opened: '2026-12-18T16:40:00.000Z' } },
    { doc: 'code-of-conduct', version: '1', steps: { confirmed: '2026-12-18T16:52:03.120Z', opened: '2026-12-18T16:50:00.000Z' } },
  ]);
});

test('off: the list is as before, with nothing from the website', async () => {
  await setModule('front_door_v2', false);
  const id = await communityCard('off.person@example.test');
  await frontCard('off.person@example.test', { consent: 'launch-v2', consent_at: '2026-12-18T15:00:00.000Z' });
  const row = (await w.call('/admin/onboarding', { token: await boss() })).body.cards.find((c) => c.id === id);
  assert.ok(!('website' in row) && !('pronouns' in row));
});

test('on: the agreement, the policies read, the place as picked, the other roles and the pronouns come from the website', async () => {
  await setModule('front_door_v2', true);
  const token = await boss();
  const alex = 'alex.rivera@example.test';
  const alexId = await communityCard(alex);
  await frontCard(alex, { consent: 'launch-v2', consent_at: '2026-12-18T15:04:05.123Z', country_name: 'United States', state: 'New Jersey',
    region_code: 'NJ', place_label: 'Newark, New Jersey, United States', role_2: 'editor', role_3: 'sound-designer', pronouns: ' they/them ' });
  for (const doc of ['terms-of-service', 'privacy-policy', 'code-of-conduct']) await event(alex, 'policy_opened', `${doc} v1 at 2026-12-18T15:01:00.000Z`);
  await event(alex, 'policy_reached_end', 'code-of-conduct v1 at 2026-12-18T15:02:00.000Z');
  await event(alex, 'policy_confirmed', 'code-of-conduct v1 at 2026-12-18T15:03:00.000Z');
  await event(alex, 'signed_up', '');

  // An older card (launch-v1), a card the website never had (the community's own intake), and one whose agreement is empty.
  const olderId = await communityCard('ade.bello@example.test', { first: 'Ade', last: 'Bello', country: 'NG', state: 'Lagos', city: 'Lagos' });
  await frontCard('ade.bello@example.test', { first_name: 'Ade', last_name: 'Bello', country: 'NG', country_name: 'Nigeria', state: 'Lagos', region_code: '05', city: 'Lagos', consent: 'launch-v1', consent_at: '2026-11-21T09:00:00.000Z' });
  const ownId = await communityCard('own.intake@example.test', { first: 'Kim', last: 'Ito' });
  const emptyId = await communityCard('no.consent@example.test', { first: 'Lee', last: 'Moss' });
  await frontCard('no.consent@example.test', { consent: '', consent_at: null });

  const cards = (await w.call('/admin/onboarding', { token })).body.cards;
  const a = cards.find((c) => c.id === alexId);
  assert.deepEqual(a.website, {
    consent: 'launch-v2', consent_at: '2026-12-18T15:04:05.123Z', country_name: 'United States', region_code: 'NJ',
    place_label: 'Newark, New Jersey, United States', roles: ['Editor', 'Sound Designer'],
    policies: [
      { doc: 'terms-of-service', version: '1', steps: { opened: '2026-12-18T15:01:00.000Z' } },
      { doc: 'privacy-policy', version: '1', steps: { opened: '2026-12-18T15:01:00.000Z' } },
      { doc: 'code-of-conduct', version: '1', steps: { opened: '2026-12-18T15:01:00.000Z', reached_end: '2026-12-18T15:02:00.000Z', confirmed: '2026-12-18T15:03:00.000Z' } },
    ],
  });
  // Pronouns the copy didn't carry come from the website (step 1 always offers them), trimmed.
  assert.equal(a.pronouns, 'they/them');

  const older = cards.find((c) => c.id === olderId).website;
  assert.equal(older.consent, 'launch-v1');
  assert.equal(older.country_name, 'Nigeria');
  assert.deepEqual(older.policies, []);
  // Never an agreement that isn't stored.
  for (const id of [ownId, emptyId]) {
    const s = cards.find((c) => c.id === id).website;
    assert.equal(s.consent, null, id);
    assert.equal(s.consent_at, null, id);
    assert.deepEqual(s.policies, [], id);
  }
});

test('the community’s own pronouns win over the website’s', async () => {
  await setModule('front_door_v2', true);
  const id = await communityCard('kept.pronouns@example.test', { first: 'Sol', last: 'Vega', pronouns: 'she/her' });
  await frontCard('kept.pronouns@example.test', { pronouns: 'he/him' });
  const row = (await w.call('/admin/onboarding', { token: await boss() })).body.cards.find((c) => c.id === id);
  assert.equal(row.pronouns, 'she/her');
});

test('without the website database (or when it fails), website is null: the screen says it couldn’t check', async () => {
  assert.equal(await websiteDetails({}, ['a@example.test']), null);
  const broken = { FRONT_DB: { prepare: () => { throw new Error('down'); } } };
  const quiet = console.error; console.error = () => {};
  try { assert.equal(await websiteDetails(broken, ['a@example.test']), null); } finally { console.error = quiet; }
});

test('the website database is only read', async () => {
  const seen = [];
  const spy = { prepare: (sql) => { seen.push(sql); return front.prepare(sql); } };
  await websiteDetails({ FRONT_DB: spy }, ['alex.rivera@example.test']);
  assert.ok(seen.length >= 3);
  for (const sql of seen) assert.match(sql, /^\s*select\b/i);
});

test('many cards: emails are asked in parts, under D1’s 100 values a statement', async () => {
  const emails = Array.from({ length: 205 }, (_, i) => `bulk${i}@example.test`);
  for (const e of emails.slice(0, 3)) await frontCard(e, { consent: 'launch-v2', consent_at: '2026-12-18T15:00:00.000Z' });
  const out = await websiteDetails({ FRONT_DB: front }, [...emails, 'BULK0@example.test']);
  assert.equal(out.size, 205);
  assert.equal(out.get('bulk0@example.test').consent, 'launch-v2');
  assert.equal(out.get('bulk204@example.test').consent, null);
});

test('a joined card carries the member’s community picture while front_door_v2 is on (never the website photo key)', async () => {
  const token = await boss();
  const pid = crypto.randomUUID();
  await w.db.prepare(`insert into profiles (id, email, display_name, handle, platform_role, location, avatar, created_at)
    values (?1, 'ade.joined@example.test', 'Ade Bello', 'adebello', 'member', 'Lagos', ?2, ?3)`)
    .bind(pid, JSON.stringify({ path: 'profiles/' + pid + '/avatar/400/a.webp' }), new Date().toISOString()).run();
  const key = crypto.randomUUID();
  const id = await communityCard('ade.joined@example.test', { first: 'Ade', last: 'Bello', country: 'NG', state: 'Lagos', city: 'Lagos' });
  const gone = await communityCard('gone.member@example.test', { first: 'Kemi', last: 'Ade' });
  await w.db.prepare("update onboarding_signups set status = 'joined', profile_id = ?2, joined_at = ?3, photo_key = ?4 where id = ?1")
    .bind(id, pid, new Date().toISOString(), `signup/${key}.jpg`).run();
  const gonePid = crypto.randomUUID(); // a member who has since deleted their account
  await w.db.prepare(`insert into profiles (id, email, display_name, handle, platform_role, location, deleted_at, created_at)
    values (?1, 'gone.member@example.test', 'Kemi Ade', 'kemiade', 'member', '', ?2, ?2)`).bind(gonePid, new Date().toISOString()).run();
  await w.db.prepare("update onboarding_signups set status = 'joined', profile_id = ?2 where id = ?1").bind(gone, gonePid).run();
  await setModule('front_door_v2', true);
  const cards = (await w.call('/admin/onboarding', { token })).body.cards;
  const row = cards.find((c) => c.id === id);
  assert.deepEqual(row.member, { id: pid, handle: 'adebello', display_name: 'Ade Bello', avatar: { path: 'profiles/' + pid + '/avatar/400/a.webp' } });
  assert.equal(JSON.stringify(row).includes(key), false);
  assert.equal(cards.find((c) => c.id === gone).member, null);
  await setModule('front_door_v2', false);
  const off = (await w.call('/admin/onboarding', { token })).body.cards.find((c) => c.id === id);
  assert.equal('member' in off, false);
});
