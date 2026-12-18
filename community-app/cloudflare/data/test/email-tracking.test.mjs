// Email tracking on the request cards (src/modules/emailTracking.js, migration 0063; owner, Dec 18, 2026: "I want the email
// banners on the sign up cards too"). Brevo's webhook needs the secret as a bearer token (never in the address) and the
// switch on, and every refusal looks the same; events are kept once, mapped to the series email by their tag, links without
// their query; rows go with the card, the account and after 12 months; the Super Admin's list carries them only while on.
// Made-up people and a made-up secret only.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { startWorker, root } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { cleanLink, eventRow, seriesOf, SERIES } from '../src/modules/emailTracking.js';

const SECRET = 'test-hook-secret-' + 'x'.repeat(24);
const ALEX = 'alex.rivera@example.test';
let w;
const setModule = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?1, ?2)').bind(id, on ? 1 : 0).run();
const hook = (body, token = SECRET) => w.call('/hooks/brevo', { method: 'POST', body, ...(token === null ? {} : { token }) });
const HIDDEN = { error: 'module_off', errors: ['This feature is switched off right now.'] };
const count = async () => (await w.db.prepare('select count(*) as n from email_events').first()).n;
const ev = (event, extra = {}) => ({ event, email: ALEX, 'message-id': '<m1@example.test>', ts_epoch: Date.parse('2026-12-18T15:10:00Z'), tags: ['series-3'], ...extra });

async function boss() {
  const id = crypto.randomUUID();
  const token = 'etrack' + crypto.randomUUID().replace(/-/g, '') + 'k'.repeat(12);
  await w.db.batch([
    w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location, created_at) values (?1, ?3, 'Rae Okafor', ?4, 'super_admin', '', ?2)").bind(id, new Date().toISOString(), `boss-${id}@example.test`, 'etboss' + id.slice(0, 8)),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return token;
}

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789', BREVO_WEBHOOK_TOKEN: SECRET } });
  await setModule('onboarding', true);
});
after(async () => { await w?.mf.dispose(); });

test('migration 0063 seeds the switch off', () => {
  const sql = readFileSync(root + 'migrations/0063_email_tracking.sql', 'utf8');
  assert.match(sql, /insert or ignore into community_modules \(id, enabled\) values \('email_tracking', 0\);/);
});

test('tags map to the series email; other events are dropped', async () => {
  assert.equal(SERIES.length, 11);
  assert.equal(seriesOf({ tags: ['front-site-confirmation'] }), '0');
  assert.equal(seriesOf({ tags: ['newsletter-confirm', 'series-1'] }), '1');
  assert.equal(seriesOf({ tag: 'SERIES-A' }), 'A');
  assert.equal(seriesOf({ tags: ['newsletter'] }), null);
  assert.equal((await eventRow(ev('click', { link: 'https://example.test/join' }))).event, 'clicked');
  assert.equal((await eventRow(ev('unique_opened'))).event, 'opened');
  assert.equal((await eventRow(ev('hard_bounce'))).event, 'bounced');
  assert.equal(await eventRow(ev('deferred')), null);
  assert.equal(await eventRow(ev('delivered', { tags: ['other'] })), null);
  assert.equal(await eventRow(ev('delivered', { email: 'not-an-address' })), null);
  assert.equal((await eventRow(ev('click', { link: 'javascript:alert(1)' }))).link, null);
  // Never a query or fragment: they can carry invite or unsubscribe tokens.
  assert.equal((await eventRow(ev('click', { link: 'https://example.test/join?invite=abc123&utm=x#top' }))).link, 'https://example.test/join');
  assert.equal(cleanLink('https://example.test'), 'https://example.test/');
  assert.equal(cleanLink('not a url'), null);
});

test('off, a missing token and a wrong token all get the same 404; the address carries no secret', async () => {
  await setModule('email_tracking', false);
  const off = await hook(ev('delivered'));
  assert.equal(off.status, 404);
  assert.deepEqual(off.body, HIDDEN);
  await setModule('email_tracking', true);
  for (const r of [await hook(ev('delivered'), null), await hook(ev('delivered'), 'wrong-secret'), await hook(ev('delivered'), SECRET + 'x')]) {
    assert.equal(r.status, 404);
    assert.deepEqual(r.body, off.body);
  }
  // The old secret-in-the-path address is gone.
  assert.equal((await w.call('/hooks/brevo/' + SECRET, { method: 'POST', body: ev('delivered') })).status, 404);
  assert.equal(await count(), 0);
});

test('on, with the right bearer token, events are kept once', async () => {
  await setModule('email_tracking', true);
  const batch = [ev('request'), ev('delivered'), ev('opened'), ev('click', { link: 'https://example.test/guide?t=secret-token' }), ev('delivered', { tags: ['newsletter'] })];
  const first = await hook(batch);
  assert.equal(first.status, 200);
  assert.equal(first.body.kept, 4);
  const again = await hook(batch); // Brevo retries: nothing new
  assert.equal(again.body.kept, 0);
  assert.equal(await count(), 4);
  assert.equal((await hook(ev('opened'))).body.kept, 0); // a single event, already kept
  const links = (await w.db.prepare("select link from email_events where event = 'clicked'").all()).results.map((r) => r.link);
  assert.deepEqual(links, ['https://example.test/guide']);
});

test('bodies over 256 KB are refused, by Content-Length and while streaming without one', async () => {
  await setModule('email_tracking', true);
  const big = JSON.stringify([ev('delivered', { pad: 'x'.repeat(300 * 1024) })]);
  const declared = await w.mf.dispatchFetch('https://data.local/hooks/brevo', { method: 'POST', headers: { Authorization: 'Bearer ' + SECRET, 'Content-Type': 'application/json', 'Content-Length': String(big.length) }, body: big });
  assert.equal(declared.status, 413);
  await declared.text();
  const bytes = new TextEncoder().encode(big);
  const stream = new ReadableStream({ start(c) { for (let i = 0; i < bytes.length; i += 16384) c.enqueue(bytes.slice(i, i + 16384)); c.close(); } });
  const streamed = await w.mf.dispatchFetch('https://data.local/hooks/brevo', { method: 'POST', headers: { Authorization: 'Bearer ' + SECRET, 'Content-Type': 'application/json' }, body: stream, duplex: 'half' });
  assert.equal(streamed.status, 413);
  await streamed.text();
});

test('no secret set: the same 404 even with the switch on and a token sent', async () => {
  const bare = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  try {
    await bare.db.prepare("insert or replace into community_modules (id, enabled) values ('email_tracking', 1)").run();
    await bare.db.prepare("insert or replace into community_modules (id, enabled) values ('onboarding', 1)").run();
    const r = await bare.call('/hooks/brevo', { method: 'POST', body: ev('delivered'), token: 'anything' });
    assert.equal(r.status, 404);
    assert.deepEqual(r.body, HIDDEN);
  } finally { await bare.mf.dispose(); }
});

test('the daily job deletes events older than 12 months only while the switch is on', async () => {
  const old = new Date(Date.now() - 400 * 86400e3).toISOString();
  await w.db.prepare(`insert into email_events (id, email, series, event, kind, link, message_id, happened_at, created_at)
    values ('old-row', 'kemi.ade@example.test', '2', 'delivered', 'delivered', null, null, ?1, ?1)`).bind(old).run();
  const token = await boss();
  const run = async () => (await w.call('/senders/run', { method: 'POST', token, body: { cron: '0 9 * * *' } })).body.jobs.find((j) => j.job === 'email-retention');
  const oldRows = async () => (await w.db.prepare("select count(*) as n from email_events where id = 'old-row'").first()).n;
  await setModule('email_tracking', false);
  assert.equal((await run()).status, 200);
  assert.equal(await oldRows(), 1, 'off: nothing runs');
  await setModule('email_tracking', true);
  assert.equal((await run()).status, 200);
  assert.equal(await oldRows(), 0);
  assert.equal(await count(), 4); // this year's rows stay
});

test('the Super Admin list carries emails only while the switch is on', async () => {
  const token = await boss();
  const id = crypto.randomUUID();
  await w.db.prepare(`insert into onboarding_signups (id, email, first_name, last_name, role, country, state, city, why_joining)
    values (?1, ?2, 'Alex', 'Rivera', 'Director', 'US', 'New Jersey', 'Newark', '[]')`).bind(id, ALEX).run();
  await setModule('email_tracking', true);
  const on = (await w.call('/admin/onboarding', { token })).body.cards.find((c) => c.id === id);
  const s3 = on.emails['3'];
  assert.equal(s3.sent.length, 1);
  assert.equal(s3.delivered.length, 1);
  assert.equal(s3.opened.length, 1);
  assert.deepEqual(s3.clicks, [{ link: 'https://example.test/guide', at: '2026-12-18T15:10:00.000Z' }]);
  assert.equal(s3.bounce, null);
  await setModule('email_tracking', false);
  const off = (await w.call('/admin/onboarding', { token })).body.cards.find((c) => c.id === id);
  assert.equal('emails' in off, false);
});

test('a card’s events go when the card is removed, and an account’s when it is deleted', async () => {
  const token = await boss();
  await setModule('email_tracking', true);
  // Remove: the card's address loses its rows.
  const card = crypto.randomUUID();
  await w.db.prepare(`insert into onboarding_signups (id, email, first_name, last_name, role, country, state, city, why_joining)
    values (?1, 'ade.bello@example.test', 'Ade', 'Bello', 'Editor', 'NG', 'Lagos', 'Lagos', '[]')`).bind(card).run();
  await hook([ev('delivered', { email: 'ade.bello@example.test' })]);
  assert.equal((await w.db.prepare("select count(*) as n from email_events where email = 'ade.bello@example.test'").first()).n, 1);
  const removed = await w.call('/admin/onboarding/remove', { method: 'POST', token, body: { signup: card } });
  assert.equal(removed.body, true);
  assert.equal((await w.db.prepare("select count(*) as n from email_events where email = 'ade.bello@example.test'").first()).n, 0);

  // Delete account: the profile's address and its joined card's address.
  const pid = crypto.randomUUID();
  const me = 'etme' + crypto.randomUUID().replace(/-/g, '') + 'q'.repeat(12);
  await w.db.batch([
    w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location, created_at) values (?1, 'tola.member@example.test', 'Tola Member', 'tolamember', 'member', 'Lagos', ?2)").bind(pid, new Date().toISOString()),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(me), pid, new Date(Date.now() + 86400e3).toISOString()),
    w.db.prepare(`insert into onboarding_signups (id, email, first_name, last_name, role, country, state, city, why_joining, status, profile_id)
      values (?1, 'tola.card@example.test', 'Tola', 'Member', 'Editor', 'NG', 'Lagos', 'Lagos', '[]', 'joined', ?2)`).bind(crypto.randomUUID(), pid),
  ]);
  await hook([ev('delivered', { email: 'tola.member@example.test' }), ev('opened', { email: 'tola.card@example.test' })]);
  const deleted = await w.call('/account/delete', { method: 'POST', token: me, body: { confirmHandle: 'tolamember' } });
  assert.equal(deleted.status, 200);
  assert.equal((await w.db.prepare("select count(*) as n from email_events where email in ('tola.member@example.test', 'tola.card@example.test')").first()).n, 0);
});

test('a Worker deployed before migration 0063: no table and no switch row read as off, nothing fails', async () => {
  const sentMail = [];
  const outbound = async (req) => {
    if (new URL(req.url).hostname === 'api.brevo.com') { sentMail.push(await req.json()); return new Response(JSON.stringify({ messageId: '<m@brevo>' }), { status: 201 }); }
    return new Response('no', { status: 404 });
  };
  const pre = await startWorker({ outbound, bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789', BREVO_WEBHOOK_TOKEN: SECRET,
    BREVO_API_KEY: 'xkeysib-test', BREVO_SENDER_EMAIL: 'news@example.test', BREVO_SENDER_NAME: 'Indie Film Collective', APP_ORIGIN: 'https://community.example.test' } });
  try {
    await pre.db.batch([
      pre.db.prepare('drop table email_events'),
      pre.db.prepare("delete from community_modules where id = 'email_tracking'"),
      pre.db.prepare("insert or replace into community_modules (id, enabled) values ('onboarding', 1)"),
    ]);
    const id = crypto.randomUUID();
    const token = 'etpre' + crypto.randomUUID().replace(/-/g, '') + 'p'.repeat(12);
    const card = crypto.randomUUID();
    await pre.db.batch([
      pre.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location, created_at) values (?1, 'boss.pre@example.test', 'Rae Okafor', 'etpreboss', 'super_admin', '', ?2)").bind(id, new Date().toISOString()),
      pre.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
      pre.db.prepare(`insert into onboarding_signups (id, email, first_name, last_name, role, country, state, city, why_joining)
        values (?1, 'sam.pre@example.test', 'Sam', 'Pre', 'Editor', 'US', 'New Jersey', 'Newark', '[]')`).bind(card),
    ]);
    // The same answers with no row (deployed before the migration) and with the row on but no table.
    for (const label of ['no switch row', 'switch row on, no table']) {
      if (label === 'switch row on, no table') await pre.db.prepare("insert into community_modules (id, enabled) values ('email_tracking', 1)").run();
      const list = await pre.call('/admin/onboarding', { token });
      assert.equal(list.status, 200, label);
      assert.equal('emails' in list.body.cards.find((c) => c.id === card), false, label);
      const job = (await pre.call('/senders/run', { method: 'POST', token, body: { cron: '0 9 * * *' } })).body.jobs.find((j) => j.job === 'email-retention');
      assert.equal(job.status, 200, label); // 0 when the job threw
      const hooked = await pre.call('/hooks/brevo', { method: 'POST', body: ev('delivered'), token: SECRET });
      assert.equal(hooked.status, 404, label);
      assert.deepEqual(hooked.body, HIDDEN, label);
    }
    // Invites still go out, without the series tag.
    await pre.db.prepare("delete from community_modules where id = 'email_tracking'").run();
    const invited = await pre.call('/admin/onboarding/invite', { method: 'POST', token, body: { signupId: card } });
    assert.equal(invited.status, 200);
    assert.deepEqual(sentMail.at(-1).tags, ['newsletter-confirm']);
    // The table is still missing: nothing made it by accident.
    assert.equal(await pre.db.prepare("select 1 from sqlite_master where name = 'email_events'").first(), null);
  } finally { await pre.mf.dispose(); }
});

test('a Super Admin’s erase (purge by hand, and the 30-day purge in the upkeep) takes the member’s email events too', async () => {
  const token = await boss();
  await setModule('email_tracking', true);
  const member = async (handle, mail, cardMail) => {
    const pid = crypto.randomUUID();
    await w.db.batch([
      w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location, created_at) values (?1, ?2, 'Ines Moreau', ?3, 'member', 'Lyon', ?4)").bind(pid, mail, handle, new Date().toISOString()),
      w.db.prepare(`insert into onboarding_signups (id, email, first_name, last_name, role, country, state, city, why_joining, status, profile_id)
        values (?1, ?2, 'Ines', 'Moreau', 'Editor', 'FR', 'Rhône', 'Lyon', '[]', 'joined', ?3)`).bind(crypto.randomUUID(), cardMail, pid),
    ]);
    await hook([ev('delivered', { email: mail }), ev('opened', { email: cardMail })]);
    return pid;
  };
  const left = async (...mails) => (await w.db.prepare(`select count(*) as n from email_events where email in (${mails.map((_, i) => '?' + (i + 1)).join(', ')})`).bind(...mails).first()).n;
  const bystander = 'kept.bystander@example.test';
  await hook([ev('delivered', { email: bystander })]);

  // By hand: trash, then Delete for good.
  const a = await member('inesbyhand', 'ines.hand@example.test', 'ines.hand.card@example.test');
  assert.equal(await left('ines.hand@example.test', 'ines.hand.card@example.test'), 2);
  const entry = (await w.call('/trash', { method: 'POST', token, body: { kind: 'member', item: a } })).body;
  const purged = await w.call(`/trash/${entry}/purge`, { method: 'POST', token });
  assert.equal(purged.status, 200, JSON.stringify(purged.body));
  assert.equal(await left('ines.hand@example.test', 'ines.hand.card@example.test'), 0);

  // The upkeep: a trashed member past the 30 days goes for good with their events.
  const b = await member('inesauto', 'ines.auto@example.test', 'ines.auto.card@example.test');
  const entry2 = (await w.call('/trash', { method: 'POST', token, body: { kind: 'member', item: b } })).body;
  await w.db.prepare('update trash_items set purge_after = ?2 where id = ?1').bind(entry2, new Date(Date.now() - 86400e3).toISOString()).run();
  const run = await w.call('/upkeep/run', { method: 'POST', token });
  assert.equal(run.status, 200, JSON.stringify(run.body));
  assert.equal(await left('ines.auto@example.test', 'ines.auto.card@example.test'), 0);
  assert.equal(await left(bystander), 1, 'nobody else’s events');
});

test('Remove takes the card and its email events in one batch: if one delete fails, neither happens', async () => {
  const token = await boss();
  await setModule('email_tracking', true);
  const card = crypto.randomUUID();
  await w.db.prepare(`insert into onboarding_signups (id, email, first_name, last_name, role, country, state, city, why_joining)
    values (?1, 'bo.atomic@example.test', 'Bo', 'Atomic', 'Editor', 'US', 'Oregon', 'Portland', '[]')`).bind(card).run();
  await hook([ev('delivered', { email: 'bo.atomic@example.test' })]);
  const events = async () => (await w.db.prepare("select count(*) as n from email_events where email = 'bo.atomic@example.test'").first()).n;
  const cards = async () => (await w.db.prepare('select count(*) as n from onboarding_signups where id = ?1').bind(card).first()).n;
  // A failing events delete (a test-only trigger) rolls the card's delete back too.
  await w.db.prepare("create trigger email_events_no_delete before delete on email_events begin select raise(abort, 'test: no delete'); end").run();
  try {
    const failed = await w.call('/admin/onboarding/remove', { method: 'POST', token, body: { signup: card } });
    assert.equal(failed.status, 500);
    assert.equal(await cards(), 1, 'the card is still there');
    assert.equal(await events(), 1);
  } finally { await w.db.prepare('drop trigger email_events_no_delete').run(); }
  const removed = await w.call('/admin/onboarding/remove', { method: 'POST', token, body: { signup: card } });
  assert.equal(removed.body, true);
  assert.equal(await cards(), 0);
  assert.equal(await events(), 0);
});
