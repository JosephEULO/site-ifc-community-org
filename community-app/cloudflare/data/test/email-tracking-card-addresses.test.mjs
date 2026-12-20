// EMAILTRACK-002 (owner: "Fix the super admin signup cards to reflect email tracking and verify the email was sent"): the
// Super Admin's list reads a card's Brevo events from every address the card has had, its email and the address it
// arrived with (website_email, kept by signup_card_edit), merged newest first, each event once. An old address another card
// holds, or that two cards both kept, is never read, so one card's events never show on another. A card with one address
// reads as before. Made-up people and addresses only.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { emailSeriesFor, emailSeriesForCards } from '../src/modules/emailTracking.js';

let w; let n = 0; let admin;
const setModule = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?1, ?2)').bind(id, on ? 1 : 0).run();

async function superAdmin() {
  const id = crypto.randomUUID();
  const token = 'addr' + crypto.randomUUID().replace(/-/g, '') + 'k'.repeat(12);
  await w.db.batch([
    w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role) values (?1, 'boss.addr@example.test', 'Rae Okafor', 'addrboss', 'super_admin')").bind(id),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return { token };
}
async function card(email, websiteEmail = null) {
  const id = crypto.randomUUID();
  await w.db.prepare(`insert into onboarding_signups (id, email, first_name, last_name, role, country, state, city, why_joining, website_email, updated_at)
    values (?1, ?2, 'Jo', 'Tester', 'Director', 'United States', 'Oregon', 'Portland', '["cast_or_crew"]', ?3, '2026-12-01T00:00:00.000Z')`)
    .bind(id, email, websiteEmail).run();
  return id;
}
const event = (email, series, ev, at, link = null) => w.db.prepare(`insert into email_events (id, email, series, event, kind, link, happened_at, created_at)
  values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)`).bind('e' + String(++n).padStart(4, '0'), email, series, ev, ev, link, at).run();
const list = async () => (await w.call('/admin/onboarding', { token: admin.token })).body.cards;
const edit = (signupId, email) => w.call('/admin/onboarding/edit', { method: 'POST', token: admin.token, body: { signupId, card: {
  email, first_name: 'Jo', last_name: 'Tester', pronouns: '', roles: ['dp'], country: 'US', state: 'Oregon', city: 'Portland', place_label: '',
  work_link: '', why_joining: ['cast_or_crew'], bio: '' } } });

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  admin = await superAdmin();
  await w.db.batch([
    w.db.prepare("insert or replace into community_modules (id, enabled) values ('onboarding', 1)"),
    w.db.prepare("insert or replace into community_modules (id, enabled) values ('email_tracking', 1)"),
    w.db.prepare("insert or replace into community_modules (id, enabled) values ('signup_card_edit', 1)"),
    w.db.prepare("insert or ignore into role_categories (id, label, sort_order) values ('crew', 'Crew', 1)"),
    w.db.prepare("insert or ignore into roles (id, label, category_id, aliases, active, custom) values ('dp', 'Cinematographer', 'crew', '[]', 1, 0)"),
  ]);
});
after(async () => { await w?.mf.dispose(); });

test('an edited card shows the events sent to its old address, merged newest first; another card’s events do not leak', async () => {
  const id = await card('first.addr@example.test');
  const other = await card('someone.else@example.test');
  // Before the edit: the website confirmation (0) and the invite (1) went to the address the card arrived with.
  await event('first.addr@example.test', '0', 'sent', '2026-12-10T10:00:00.000Z');
  await event('first.addr@example.test', '1', 'sent', '2026-12-11T10:00:00.000Z');
  await event('someone.else@example.test', '1', 'sent', '2026-12-11T11:00:00.000Z');
  await event('someone.else@example.test', '1', 'clicked', '2026-12-11T12:00:00.000Z', 'https://example.test/join');
  const res = await edit(id, 'second.addr@example.test');
  assert.equal(res.status, 200, JSON.stringify(res.body));
  // The edit moved what it found; Brevo then reports late events for the mail sent before it, under the old address.
  await event('first.addr@example.test', '1', 'delivered', '2026-12-11T10:01:00.000Z');
  await event('first.addr@example.test', '1', 'opened', '2026-12-12T09:00:00.000Z');
  await event('first.addr@example.test', '1', 'clicked', '2026-12-12T09:05:00.000Z', 'https://example.test/join');
  await event('second.addr@example.test', '1', 'sent', '2026-12-13T10:00:00.000Z');
  const cards = await list();
  const mine = cards.find((c) => c.id === id);
  assert.equal(mine.email, 'second.addr@example.test');
  assert.deepEqual(mine.emails['0'].sent, ['2026-12-10T10:00:00.000Z'], 'the website confirmation still shows');
  assert.deepEqual(mine.emails['1'].sent, ['2026-12-13T10:00:00.000Z', '2026-12-11T10:00:00.000Z'], 'both sends, newest first');
  assert.deepEqual(mine.emails['1'].delivered, ['2026-12-11T10:01:00.000Z']);
  assert.deepEqual(mine.emails['1'].opened, ['2026-12-12T09:00:00.000Z']);
  assert.deepEqual(mine.emails['1'].clicks, [{ link: 'https://example.test/join', at: '2026-12-12T09:05:00.000Z' }]);
  const theirs = cards.find((c) => c.id === other);
  assert.deepEqual(theirs.emails['1'].sent, ['2026-12-11T11:00:00.000Z'], 'the other card sees only its own');
  assert.equal(theirs.emails['0'], undefined);
  assert.doesNotMatch(JSON.stringify(theirs.emails), /2026-12-1[023]/);
  // The address the card arrived with never leaves the data service.
  assert.equal('website_email' in mine, false);
});

test('a card with one address reads exactly as before', async () => {
  await card('solo.addr@example.test');
  await event('solo.addr@example.test', '1', 'sent', '2026-12-14T10:00:00.000Z');
  await event('solo.addr@example.test', '1', 'bounced', '2026-12-14T10:02:00.000Z');
  for (let i = 0; i < 25; i++) await event('solo.addr@example.test', '1', 'opened', `2026-12-15T10:${String(i).padStart(2, '0')}:00.000Z`);
  const env = { DB: w.db };
  const before = (await emailSeriesFor(env, ['solo.addr@example.test'])).get('solo.addr@example.test');
  const now = (await emailSeriesForCards(env, [{ email: 'solo.addr@example.test', website_email: null }])).get('solo.addr@example.test');
  assert.deepEqual(now, before);
  assert.equal(now['1'].opened.length, 20, 'still the newest 20');
  assert.equal(now['1'].opened[0], '2026-12-15T10:24:00.000Z');
  // The same address twice (website_email equal to email) is read once: no doubled events.
  const same = (await emailSeriesForCards(env, [{ email: 'solo.addr@example.test', website_email: 'solo.addr@example.test' }])).get('solo.addr@example.test');
  assert.deepEqual(same, before);
  const shown = (await list()).find((c) => c.email === 'solo.addr@example.test');
  assert.deepEqual(shown.emails, before);
});

test('an old address another card now holds, or that two cards both kept, is never read', async () => {
  // Card A moved off taken.addr; card B now uses it. B's events must not show on A.
  const a = await card('a.now@example.test', 'taken.addr@example.test');
  const b = await card('taken.addr@example.test');
  // Cards C and D both arrived with shared.addr at some point: neither gets its events.
  const c = await card('c.now@example.test', 'shared.addr@example.test');
  const d = await card('d.now@example.test', 'shared.addr@example.test');
  await event('taken.addr@example.test', '1', 'sent', '2026-12-16T10:00:00.000Z');
  await event('shared.addr@example.test', '1', 'sent', '2026-12-16T11:00:00.000Z');
  const cards = await list();
  const by = (id) => cards.find((x) => x.id === id);
  assert.deepEqual(by(a).emails, {});
  assert.deepEqual(by(b).emails['1'].sent, ['2026-12-16T10:00:00.000Z']);
  assert.deepEqual(by(c).emails, {});
  assert.deepEqual(by(d).emails, {});
  // The check covers the whole table, not only the cards listed: asked for A alone, B's address is still B's.
  const env = { DB: w.db };
  assert.deepEqual((await emailSeriesForCards(env, [{ email: 'a.now@example.test', website_email: 'taken.addr@example.test' }])).get('a.now@example.test'), {});
});

test('switched off, the list carries no emails at all', async () => {
  await setModule('email_tracking', false);
  for (const c of await list()) assert.equal('emails' in c, false);
  await setModule('email_tracking', true);
});
