// Front-site sign-ups into the community's list (src/modules/frontSiteSync.js): the 10-minute job copies the front
// site's cards (its own D1, bound as FRONT_DB) into onboarding_signups, one per email, in the community's shape.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { mapFrontCard, roleLabel, frontRead, syncFrontSiteSignups } from '../src/modules/frontSiteSync.js';

let w; let front;

// The front site's table as ifc-front-site has it (Nov 27).
const FRONT_TABLE = `create table onboarding_signups ( id integer primary key autoincrement, email text not null unique, first_name text not null,
  last_name text not null, role text not null, role_other text not null default '', country text not null, state text not null default '',
  city text not null, work_link text not null default '', why_joining text not null default '[]', source text not null default 'front-site',
  status text not null default 'new', invite_sent_at text, ip_hash text not null default '',
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')), updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  role_2 text not null default '', role_3 text not null default '', country_name text not null default '', region_code text not null default '',
  place_id text not null default '', place_label text not null default '', consent text not null default '', consent_at text,
  email_status text not null default '', email_sent_at text, unsubscribed_at text, founding_member integer not null default 0)`;

async function frontCard({ email, role = 'director', roleOther = '', city = 'Elizabeth', link = '', why = '["find_collaborators"]',
  first = 'Nia', last = 'Reyes', unsub = null, consent = 'launch-v1', created = '2026-11-19T18:04:38.660Z' }) {
  await front.prepare(`insert into onboarding_signups (email, first_name, last_name, role, role_other, country, country_name, state, region_code,
      city, work_link, why_joining, created_at, unsubscribed_at, consent) values (?1, ?2, ?3, ?4, ?5, 'US', 'United States', 'New Jersey', 'NJ', ?6, ?7, ?8, ?9, ?10, ?11)`)
    .bind(email, first, last, role, roleOther, city, link, why, created, unsub, consent).run();
}
const setModule = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?1, ?2)').bind(id, on ? 1 : 0).run();
const run = async () => (await w.mf.getWorker()).scheduled({ cron: '*/10 * * * *' });
const sync = () => syncFrontSiteSignups({ DB: w.db, FRONT_DB: front });
const place = async () => (await w.db.prepare('select last_front_id as n from front_site_sync where id = 1').first()).n;
const card = (email) => w.db.prepare('select * from onboarding_signups where email = ?1').bind(email).first();

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' }, d1: { FRONT_DB: 'front-db-' + Math.random() } });
  front = await w.mf.getD1Database('FRONT_DB');
  await front.prepare(FRONT_TABLE).run();
  await w.db.batch([
    w.db.prepare("insert or ignore into role_categories (id, label, sort_order) values ('crew', 'Crew', 1)"),
    w.db.prepare(`insert or ignore into roles (id, label, category_id, aliases, active, custom) values
      ('director', 'Director', 'crew', '[]', 1, 0), ('re-recording-mixer', 'Re-recording Mixer', 'crew', '[]', 1, 0)`),
  ]);
});
after(async () => { await w?.mf.dispose(); });

test('roleLabel: the roles list first, then the slug in title case', () => {
  const labels = new Map([['re-recording-mixer', 'Re-recording Mixer']]);
  assert.equal(roleLabel('re-recording-mixer', labels), 'Re-recording Mixer');
  assert.equal(roleLabel('gaffer', labels), 'Gaffer');
  assert.equal(roleLabel('script-supervisor', labels), 'Script Supervisor');
  assert.equal(roleLabel('', labels), null);
});

test('mapFrontCard: empty text to null, links must be http(s), reasons kept to the six, other needs its words', () => {
  const c = mapFrontCard({ email: ' Nia@Example.TEST ', first_name: 'Nia', last_name: 'Reyes', role: 'director', role_other: '', country: 'US',
    state: '', city: 'Newark', work_link: 'www.nia.film', why_joining: '["get_work_seen","nope","find_collaborators","get_work_seen"]', created_at: '2026-11-19T18:04:38.660Z' });
  assert.deepEqual(c, { email: 'nia@example.test', first_name: 'Nia', last_name: 'Reyes', role: 'Director', role_other: null, country: 'US',
    state: null, city: 'Newark', work_link: null, why_joining: '["find_collaborators","get_work_seen"]',
    // KC-008: a reason outside the six is kept as the Other answer; no social profile on this card.
    social_platform: null, social_url: null, why_other: 'nope', created_at: '2026-11-19T18:04:38.660Z' });
  assert.equal(mapFrontCard({ email: 'a@b.test', first_name: 'A', last_name: 'B', role: 'other', role_other: 'Puppeteer', city: 'X' }).role, 'other');
  assert.equal(mapFrontCard({ email: 'a@b.test', first_name: 'A', last_name: 'B', role: 'other', role_other: '', city: 'X' }).role, 'Other');
  assert.equal(mapFrontCard({ email: 'a@b.test', first_name: 'A', last_name: 'B', role: 'actor', city: '', place_label: 'Newark, NJ' }).city, 'Newark, NJ');
  assert.equal(mapFrontCard({ email: 'nope', first_name: 'A', last_name: 'B', role: 'actor', city: 'X' }), null);
  assert.equal(mapFrontCard({ email: 'a@b.test', first_name: ' ', last_name: 'B', role: 'actor', city: 'X' }), null);
  assert.equal(mapFrontCard({ email: 'a@b.test', first_name: 'N'.repeat(80), last_name: 'B', role: 'actor', city: 'X' }).first_name.length, 60);
});

test('the 10-minute job: off with the onboarding module off', async () => {
  await setModule('onboarding', false);
  await frontCard({ email: 'off@example.test' });
  await run();
  assert.equal(await card('off@example.test'), null);
  assert.equal(await place(), 0, 'nothing read while off');
});

test('the 10-minute job: copies new cards once, keeps cards already here, skips the unsubscribed and the unusable', async () => {
  await setModule('onboarding', true);
  await w.db.prepare(`insert into onboarding_signups (id, email, first_name, last_name, role, country, state, city, why_joining)
    values ('here', 'here@example.test', 'Kept', 'AsIs', 'Student / Emerging', 'US', 'New Jersey', 'Elizabeth', '[]')`).run();
  await frontCard({ email: 'here@example.test', role: 'actor' });
  await frontCard({ email: 'mixer@example.test', role: 're-recording-mixer', link: 'https://mixer.example.test', why: '["find_collaborators","come_to_events"]' });
  await frontCard({ email: 'nolink@example.test', link: 'www.example.test' });
  await frontCard({ email: 'gone@example.test', unsub: '2026-11-20T00:00:00Z' });
  await frontCard({ email: 'nocity@example.test', city: '' });
  await frontCard({ email: 'noconsent@example.test', consent: '' });

  const r = await sync();
  assert.deepEqual(r.body, { copied: 3, skipped: 3 }, 'off@ (waiting since the switch was off), mixer@, nolink@; skipped gone@, nocity@, noconsent@');

  const kept = await card('here@example.test');
  assert.equal(kept.role, 'Student / Emerging', 'a card already here stays as it is');
  const mixer = await card('mixer@example.test');
  assert.equal(mixer.role, 'Re-recording Mixer');
  assert.equal(mixer.work_link, 'https://mixer.example.test');
  assert.equal(mixer.why_joining, '["come_to_events","find_collaborators"]');
  assert.equal(mixer.status, 'new');
  assert.equal(mixer.created_at, '2026-11-19T18:04:38.660Z', 'keeps when they signed up');
  assert.equal((await card('nolink@example.test')).work_link, null);
  assert.equal(await card('gone@example.test'), null, 'unsubscribed on the front site: not copied');
  assert.equal(await card('nocity@example.test'), null);
  assert.equal(await card('noconsent@example.test'), null, 'no consent on the front site: not copied');
  assert.equal(await place(), Number((await front.prepare('select max(id) as n from onboarding_signups').first()).n));

  await run(); // the cron itself, again: nothing new
  const n = await w.db.prepare("select count(*) as n from onboarding_signups where email like '%@example.test'").first();
  assert.equal(n.n, 4);
});

test('each front card is copied once: a card removed in the community stays gone; only newer cards are read', async () => {
  await w.db.prepare("delete from onboarding_signups where email = 'mixer@example.test'").run(); // the Super Admin's Remove, or a deleted account
  assert.deepEqual((await sync()).body, { copied: 0, skipped: 0 });
  assert.equal(await card('mixer@example.test'), null, 'stays gone');
  await frontCard({ email: 'newer@example.test', created: '2026-11-28T10:00:00.000Z' });
  assert.deepEqual((await sync()).body, { copied: 1, skipped: 0 });
  assert.equal((await card('newer@example.test')).created_at, '2026-11-28T10:00:00.000Z');
});

test('a page that fails is read again next run: the place moves only with its copies', async () => {
  const before = await place();
  await frontCard({ email: 'retry@example.test' });
  const broken = { prepare: (sql) => (/^\s*insert/i.test(sql) ? w.db.prepare('insert into no_such_table values (1)') : w.db.prepare(sql)), batch: (s) => w.db.batch(s) };
  await assert.rejects(syncFrontSiteSignups({ DB: broken, FRONT_DB: front }));
  assert.equal(await place(), before, 'the place didn’t move');
  assert.deepEqual((await sync()).body, { copied: 1, skipped: 0 });
});

test('frontRead: the front site’s database is only read', () => {
  const fake = { prepare: (sql) => sql };
  assert.equal(frontRead(fake).prepare('  select 1'), '  select 1');
  for (const sql of ['insert into x values (1)', 'update x set a = 1', 'delete from x', 'drop table x', 'with a as (select 1) delete from x'])
    assert.throws(() => frontRead(fake).prepare(sql), /only read/);
});

test('KC-008 mapFrontCard: the social profile is kept only as a known platform with an https address; why_other wins over free text', () => {
  const base = { email: 'tam@example.test', first_name: 'Tam', last_name: 'Okafor', role: 'editor', city: 'Newark' };
  const ok = mapFrontCard({ ...base, social_platform: 'Vimeo', social_url: 'https://vimeo.com/tamcuts', why_other: ' Mentoring ', why_joining: '["find_collaborators","free words"]' });
  assert.equal(ok.social_platform, 'vimeo');
  assert.equal(ok.social_url, 'https://vimeo.com/tamcuts');
  assert.equal(ok.why_other, 'Mentoring');
  assert.equal(ok.why_joining, '["find_collaborators"]');
  for (const bad of [{ social_platform: 'myspace', social_url: 'https://x.test/a' }, { social_platform: 'x', social_url: 'http://x.com/a' },
    { social_platform: 'x', social_url: 'https://' }, { social_platform: 'x' }, { social_url: 'https://x.com/a' }]) {
    const c = mapFrontCard({ ...base, ...bad });
    assert.equal(c.social_platform, null); assert.equal(c.social_url, null);
  }
  assert.equal(mapFrontCard({ ...base, why_other: 'w'.repeat(300) }).why_other.length, 200);
});
