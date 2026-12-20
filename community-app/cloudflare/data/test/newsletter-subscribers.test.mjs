// The website's newsletter subscribers in Super Admin (NEWS-002, src/modules/newsletterSubscribers.js; owner, Dec 20, 2026:
// "Under Newsletter"). Read live from the website's database (FRONT_DB) plus the community's own visitors' list; Super
// Admin only; switch newsletter_subscribers_view off = 404; every view and remove audited. Made-up people only.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { maskEmail, totalsOf, frontNewsletterDelete, PAGE_SIZE } from '../src/modules/newsletterSubscribers.js';
import { frontRead } from '../src/modules/frontSiteSync.js';

let w; let front; let n = 0;

// The website's tables: its newsletter list and its sign-up cards (only the columns read here matter).
const NEWSLETTER_TABLE = `create table newsletter_subscribers (id integer primary key autoincrement, email text not null unique,
  source text not null default 'front-site', status text not null default 'subscribed', ip_hash text, created_at text not null,
  unsubscribed_at text)`;
const CARDS_TABLE = `create table onboarding_signups (id integer primary key autoincrement, email text not null unique,
  first_name text not null default 'Alex', last_name text not null default 'Rivera', role text not null default 'director',
  country text not null default 'US', city text not null default 'Newark', created_at text not null default '2026-12-18T10:00:00.000Z')`;

const setModule = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?1, ?2)').bind(id, on ? 1 : 0).run();
const daysAgo = (d) => new Date(Date.now() - d * 86400e3).toISOString();

async function person(role) {
  const id = crypto.randomUUID();
  const token = 'nlsub' + String(++n).padStart(4, '0') + 'q'.repeat(40);
  await w.db.batch([
    w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location, created_at) values (?1, ?2, 'Rae Okafor', ?3, ?4, '', ?5)")
      .bind(id, `${role}${n}@example.test`, 'nlsub' + n, role, new Date().toISOString()),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return { id, token };
}
const sub = (email, joined, cols = {}) => front.prepare(`insert into newsletter_subscribers (email, created_at, status, unsubscribed_at, ip_hash)
  values (?1, ?2, ?3, ?4, 'hash')`).bind(email, joined, cols.status ?? 'subscribed', cols.unsubscribed_at ?? null).run();
const frontCard = (email) => front.prepare('insert into onboarding_signups (email) values (?1)').bind(email).run();
async function communityCard(email, websiteEmail = null) {
  const id = crypto.randomUUID();
  await w.db.prepare(`insert into onboarding_signups (id, email, first_name, last_name, role, country, state, city, why_joining, website_email)
    values (?1, ?2, 'Kim', 'Ito', 'Director', 'US', 'New Jersey', 'Newark', '[]', ?3)`).bind(id, email, websiteEmail).run();
  return id;
}
const visitor = (email, confirmed) => w.db.prepare('insert into newsletter_subscribers (id, email, consented_at, confirmed_at) values (?1, ?2, ?3, ?4)')
  .bind(crypto.randomUUID(), email, daysAgo(2.5), confirmed ? daysAgo(1) : null).run();
const audit = (action) => w.db.prepare('select * from audit_log where action = ?1 order by rowid').bind(action).all().then((r) => r.results);
const list = (token, q = '') => w.call('/admin/newsletter/subscribers' + q, { token });

let boss; let mod; let member;

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' }, d1: { FRONT_DB: 'front-db-' + Math.random() } });
  front = await w.mf.getD1Database('FRONT_DB');
  await front.prepare(NEWSLETTER_TABLE).run();
  await front.prepare(CARDS_TABLE).run();
  boss = await person('super_admin');
  mod = await person('moderator');
  member = await person('member');
  // Website: three newsletter-only people, two who also filled in the join card (one with a card in the community), one
  // who unsubscribed. Community: one confirmed visitor of its own, one visitor also on the website's list.
  await sub('Ada.Stone@example.test', daysAgo(1));
  await sub('ben.cole@example.test', daysAgo(3));
  await sub('cy.north@example.test', daysAgo(30));
  await sub('dee.full@example.test', daysAgo(2));
  await sub('eli.card@example.test', daysAgo(40));
  await sub('fay.gone@example.test', daysAgo(50), { status: 'unsubscribed', unsubscribed_at: daysAgo(10) });
  await frontCard('DEE.FULL@example.test');
  await frontCard('eli.card@example.test');
  await communityCard('eli.renamed@example.test', 'eli.card@example.test');
  await visitor('gus.local@example.test', true);
  await visitor('ben.cole@example.test', true);
});
after(async () => { await w?.mf.dispose(); });

test('switch off (and no row at all): both routes are 404 module_off, for the Super Admin too', async () => {
  await w.db.prepare("delete from community_modules where id = 'newsletter_subscribers_view'").run();
  assert.equal((await list(boss.token)).status, 404);
  await setModule('newsletter_subscribers_view', false);
  const r = await list(boss.token);
  assert.equal(r.status, 404);
  assert.equal(r.body.error, 'module_off');
  const rm = await w.call('/admin/newsletter/subscribers/remove', { method: 'POST', token: boss.token, body: { source: 'website', id: '1' } });
  assert.equal(rm.status, 404);
  assert.equal((await front.prepare('select count(*) as n from newsletter_subscribers').first()).n, 6, 'nothing removed');
  assert.equal((await audit('newsletter.subscribers_view')).length, 0);
});

test('Super Admin only: signed out 401, a moderator or member 403', async () => {
  await setModule('newsletter_subscribers_view', true);
  assert.equal((await list(undefined)).status, 401);
  assert.equal((await list(mod.token)).status, 403);
  assert.equal((await list(member.token)).status, 403);
  for (const t of [mod.token, member.token]) {
    const r = await w.call('/admin/newsletter/subscribers/remove', { method: 'POST', token: t, body: { source: 'website', id: '1' } });
    assert.equal(r.status, 403);
  }
  assert.equal((await front.prepare('select count(*) as n from newsletter_subscribers').first()).n, 6);
});

test('the list: one row per email, labelled full sign-up or newsletter only, with the card id, newest first, and totals', async () => {
  const r = await list(boss.token);
  assert.equal(r.status, 200);
  assert.equal(r.body.websiteRead, true);
  const by = new Map(r.body.rows.map((p) => [p.email, p]));
  assert.deepEqual(r.body.rows.map((p) => p.email), ['ada.stone@example.test', 'dee.full@example.test', 'gus.local@example.test',
    'ben.cole@example.test', 'cy.north@example.test', 'eli.card@example.test', 'fay.gone@example.test']);
  assert.equal(by.get('ada.stone@example.test').origin, 'newsletter_only');
  assert.equal(by.get('ada.stone@example.test').source, 'website');
  // A website card with the same email in another case counts; no community card, so no link.
  assert.deepEqual([by.get('dee.full@example.test').origin, by.get('dee.full@example.test').cardId], ['full_signup', null]);
  // The community's card, found by the address it arrived with.
  const eli = by.get('eli.card@example.test');
  assert.equal(eli.origin, 'full_signup');
  assert.match(eli.cardId, /^[0-9a-f-]{36}$/);
  // On both lists: one row, the website's, naming both.
  assert.deepEqual(by.get('ben.cole@example.test').sources, ['website', 'community']);
  assert.deepEqual([by.get('gus.local@example.test').source, by.get('gus.local@example.test').status], ['community', 'subscribed']);
  assert.deepEqual([by.get('fay.gone@example.test').status, Boolean(by.get('fay.gone@example.test').unsubscribedAt)], ['unsubscribed', true]);
  assert.deepEqual(r.body.totals, { total: 7, fullSignup: 2, newsletterOnly: 5, last7Days: 4, unsubscribed: 1 });
  // Nothing was copied into the community: its list still has just its two visitors.
  assert.equal((await w.db.prepare('select count(*) as n from newsletter_subscribers').first()).n, 2);
});

test('search by email (any case) and paging; the totals still cover everyone', async () => {
  const r = await list(boss.token, '?search=' + encodeURIComponent(' FULL@ '));
  assert.deepEqual(r.body.rows.map((p) => p.email), ['dee.full@example.test']);
  assert.equal(r.body.matched, 1);
  assert.equal(r.body.totals.total, 7);
  assert.equal((await list(boss.token, '?search=nobody-here')).body.rows.length, 0);
  // Page past the end: the last page.
  const p = await list(boss.token, '?page=99');
  assert.deepEqual([p.body.page, p.body.pages, p.body.pageSize], [1, 1, PAGE_SIZE]);
});

test('every view writes one audit line, without the search text or any address', async () => {
  const before = (await audit('newsletter.subscribers_view')).length;
  await list(boss.token, '?search=ada.stone');
  const lines = await audit('newsletter.subscribers_view');
  assert.equal(lines.length, before + 1);
  const last = lines.at(-1);
  assert.equal(last.area, 'outreach');
  assert.equal(last.actor_id, boss.id);
  const detail = JSON.parse(last.detail);
  assert.equal(detail.searched, true);
  assert.ok(!JSON.stringify(last).includes('ada.stone'), 'no address or search text');
  assert.ok(!JSON.stringify(last).includes('@example.test'), 'no address');
});

test('remove: deletes the website row (and the community copy), audited with a masked address only', async () => {
  const ben = (await list(boss.token)).body.rows.find((p) => p.email === 'ben.cole@example.test');
  const r = await w.call('/admin/newsletter/subscribers/remove', { method: 'POST', token: boss.token, body: { source: ben.source, id: ben.id } });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.removed, { website: 1, community: 1 });
  assert.equal(await front.prepare("select 1 from newsletter_subscribers where email = 'ben.cole@example.test'").first(), null);
  assert.equal(await w.db.prepare("select 1 from newsletter_subscribers where email = 'ben.cole@example.test'").first(), null);
  // The others are untouched.
  assert.equal((await front.prepare('select count(*) as n from newsletter_subscribers').first()).n, 5);
  const [line] = (await audit('newsletter.subscriber_remove')).slice(-1);
  assert.equal(line.area, 'outreach');
  assert.equal(line.target_id, `website:${ben.id}`);
  const detail = JSON.parse(line.detail);
  assert.match(detail.attempt, /^[0-9a-f-]{36}$/);
  assert.deepEqual({ ...detail, attempt: undefined }, { attempt: undefined, source: 'website', address: 'b***@example.test', origin: 'newsletter_only',
    result: 'done', removedWebsite: 1, removedCommunity: 1 });
  assert.ok(!JSON.stringify(line).includes('ben.cole'));
  // The attempt line was written first, with the same attempt id, and also carries no address.
  const [tried] = (await audit('newsletter.subscriber_remove_attempt')).slice(-1);
  assert.equal(JSON.parse(tried.detail).attempt, detail.attempt);
  assert.equal(JSON.parse(tried.detail).result, 'attempted');
  assert.equal(tried.target_id, `website:${ben.id}`);
  assert.ok(tried.id < line.id, 'attempt line before the outcome line');
  assert.ok(!JSON.stringify(tried).includes('ben.cole'));
  // Gone from the list and the totals.
  const after = (await list(boss.token)).body;
  assert.ok(!after.rows.some((p) => p.email === 'ben.cole@example.test'));
  assert.equal(after.totals.total, 6);
  // Again: it isn't there any more.
  const gone = await w.call('/admin/newsletter/subscribers/remove', { method: 'POST', token: boss.token, body: { source: 'website', id: ben.id } });
  assert.equal(gone.status, 404);
  assert.deepEqual(gone.body, { error: 'refused', errors: ['That subscriber isn’t on the list any more.'] });
});

test('remove: a community-only visitor, and bad requests', async () => {
  const gus = (await list(boss.token)).body.rows.find((p) => p.email === 'gus.local@example.test');
  const r = await w.call('/admin/newsletter/subscribers/remove', { method: 'POST', token: boss.token, body: { source: 'community', id: gus.id } });
  assert.deepEqual([r.status, r.body.removed], [200, { website: 0, community: 1 }]);
  for (const body of [{}, { source: 'elsewhere', id: '1' }, { source: 'website', id: "1' or 1=1" }, { source: 'website', id: '' }]) {
    assert.equal((await w.call('/admin/newsletter/subscribers/remove', { method: 'POST', token: boss.token, body })).status, 400, JSON.stringify(body));
  }
});

test('without FRONT_DB (staging, rehearsal): the community list only, and the screen is told the website was not read', async () => {
  const solo = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  try {
    const id = crypto.randomUUID(); const token = 'nlsolo' + 'z'.repeat(44);
    await solo.db.batch([
      solo.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location, created_at) values (?1, 'boss.solo@example.test', 'Rae Okafor', 'nlsolo', 'super_admin', '', ?2)").bind(id, new Date().toISOString()),
      solo.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
      solo.db.prepare("insert or replace into community_modules (id, enabled) values ('newsletter_subscribers_view', 1)"),
      solo.db.prepare("insert into newsletter_subscribers (id, email, consented_at) values (?1, 'pat.wait@example.test', ?2)").bind(crypto.randomUUID(), daysAgo(1)),
    ]);
    const r = await solo.call('/admin/newsletter/subscribers', { token });
    assert.equal(r.status, 200);
    assert.equal(r.body.websiteRead, false);
    assert.deepEqual(r.body.rows.map((p) => [p.email, p.status, p.origin]), [['pat.wait@example.test', 'pending', 'newsletter_only']]);
    const rm = await solo.call('/admin/newsletter/subscribers/remove', { method: 'POST', token, body: { source: 'website', id: '1' } });
    assert.equal(rm.status, 503);
  } finally { await solo.mf.dispose(); }
});

test('helpers: masked address, totals, and the one write FRONT_DB allows', () => {
  assert.equal(maskEmail('Some.One@Example.test'), 's***@example.test');
  assert.equal(maskEmail('nope'), '***');
  const now = Date.parse('2026-12-20T12:00:00.000Z');
  assert.deepEqual(totalsOf([
    { origin: 'full_signup', status: 'subscribed', joinedAt: '2026-12-19T00:00:00.000Z' },
    { origin: 'newsletter_only', status: 'unsubscribed', joinedAt: '2026-11-01T00:00:00.000Z' },
    { origin: 'newsletter_only', status: 'pending', joinedAt: null },
  ], now), { total: 3, fullSignup: 1, newsletterOnly: 2, last7Days: 1, unsubscribed: 1 });
  // The delete is the only statement the module sends to the website; everything else still goes through frontRead.
  assert.equal(frontNewsletterDelete({ prepare: () => ({ bind: () => ({ run: () => null }) }) }).sql, 'delete from newsletter_subscribers where lower(email) = ?1');
  assert.throws(() => frontRead({ prepare: (s) => s }).prepare('delete from newsletter_subscribers'), /only read/);
});

// The audit trail of a remove (review note on PR #133): the attempt is recorded before the website's row is touched, and it
// stays whatever fails after it.
const removeCall = (body) => w.call('/admin/newsletter/subscribers/remove', { method: 'POST', token: boss.token, body });
const frontCount = async (email) => (await front.prepare('select count(*) as n from newsletter_subscribers where lower(email) = ?1').bind(email).first()).n;
const communityCount = async (email) => (await w.db.prepare('select count(*) as n from newsletter_subscribers where lower(email) = ?1').bind(email).first()).n;
const lastDetail = async (action) => JSON.parse((await audit(action)).at(-1)?.detail ?? 'null');
const websiteId = async (email) => String((await front.prepare('select id from newsletter_subscribers where email = ?1').bind(email).first()).id);

test('remove: no attempt line, no delete (the audit is written before the website is touched)', async () => {
  await sub('hal.first@example.test', daysAgo(4));
  const id = await websiteId('hal.first@example.test');
  const attempts = (await audit('newsletter.subscriber_remove_attempt')).length;
  await w.db.prepare(`create trigger no_attempt_line before insert on audit_log when new.action = 'newsletter.subscriber_remove_attempt'
    begin select raise(abort, 'audit unavailable'); end`).run();
  try {
    const r = await removeCall({ source: 'website', id });
    assert.equal(r.status, 500);
  } finally { await w.db.prepare('drop trigger no_attempt_line').run(); }
  assert.equal(await frontCount('hal.first@example.test'), 1, 'the website row is still there');
  assert.equal((await audit('newsletter.subscriber_remove_attempt')).length, attempts);
});

test('remove: the website delete fails, 502 and nothing removed, but the attempt and a failed outcome are audited', async () => {
  await sub('ivy.stays@example.test', daysAgo(5));
  await visitor('ivy.stays@example.test', true);
  const id = await websiteId('ivy.stays@example.test');
  const [attempts, outcomes] = [(await audit('newsletter.subscriber_remove_attempt')).length, (await audit('newsletter.subscriber_remove')).length];
  await front.prepare(`create trigger website_locked before delete on newsletter_subscribers begin select raise(abort, 'locked'); end`).run();
  let r;
  try { r = await removeCall({ source: 'website', id }); } finally { await front.prepare('drop trigger website_locked').run(); }
  assert.equal(r.status, 502);
  assert.deepEqual(r.body, { error: 'refused', errors: ['The website’s list couldn’t be changed. Nothing was removed. Try again.'] });
  assert.equal(await frontCount('ivy.stays@example.test'), 1);
  assert.equal(await communityCount('ivy.stays@example.test'), 1);
  assert.equal((await audit('newsletter.subscriber_remove_attempt')).length, attempts + 1);
  assert.equal((await audit('newsletter.subscriber_remove')).length, outcomes + 1);
  const tried = await lastDetail('newsletter.subscriber_remove_attempt');
  const out = await lastDetail('newsletter.subscriber_remove');
  assert.equal(tried.result, 'attempted');
  assert.deepEqual([out.result, out.step, out.removedWebsite, out.removedCommunity, out.attempt], ['failed', 'website', 0, 0, tried.attempt]);
  assert.equal(out.address, 'i***@example.test');
  // Unlocked, the same request goes through.
  assert.equal((await removeCall({ source: 'website', id })).status, 200);
  assert.equal(await frontCount('ivy.stays@example.test'), 0);
  assert.equal((await lastDetail('newsletter.subscriber_remove')).result, 'done');
});

test('remove: the community batch fails after the website delete, the attempt line stays and the outcome says partial', async () => {
  await sub('jo.split@example.test', daysAgo(6));
  await visitor('jo.split@example.test', true);
  const id = await websiteId('jo.split@example.test');
  const attempts = (await audit('newsletter.subscriber_remove_attempt')).length;
  await w.db.prepare(`create trigger community_locked before delete on newsletter_subscribers begin select raise(abort, 'locked'); end`).run();
  let r;
  try { r = await removeCall({ source: 'website', id }); } finally { await w.db.prepare('drop trigger community_locked').run(); }
  assert.equal(r.status, 500);
  assert.equal(await frontCount('jo.split@example.test'), 0, 'the website row was deleted');
  assert.equal(await communityCount('jo.split@example.test'), 1, 'the community batch rolled back');
  const lines = await audit('newsletter.subscriber_remove_attempt');
  assert.equal(lines.length, attempts + 1, 'the website deletion is audited even though the batch failed');
  const tried = JSON.parse(lines.at(-1).detail);
  assert.deepEqual([tried.result, tried.source, tried.address], ['attempted', 'website', 'j***@example.test']);
  const out = await lastDetail('newsletter.subscriber_remove');
  assert.deepEqual([out.result, out.step, out.removedWebsite, out.removedCommunity, out.attempt], ['partial', 'community', 1, 0, tried.attempt]);
  // No address anywhere in the remove lines.
  const all = JSON.stringify([...(await audit('newsletter.subscriber_remove_attempt')), ...(await audit('newsletter.subscriber_remove'))]);
  for (const name of ['hal.first', 'ivy.stays', 'jo.split']) assert.ok(!all.includes(name));
});
