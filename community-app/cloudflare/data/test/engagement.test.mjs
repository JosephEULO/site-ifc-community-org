// Engagement Tracker (migrations/0028_engagement_tracker.sql; Joey, Nov 30, 2026: event QR check-in from the member card app,
// with the time and place of the scan, card shares and who members met). The switch engagement_tracker starts off.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';

let w;
let n = 0;
async function person({ name, handle, role = 'member', email = null }) {
  const id = crypto.randomUUID();
  const token = 'tok-en' + String(++n).padStart(4, '0') + 'a'.repeat(40);
  await w.db.batch([
    w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, ?5, '')").bind(id, email ?? `en${n}@example.test`, name, handle, role),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return { id, token, name, handle };
}
async function event({ by, online = 0, startsIn = 3600e3, endsIn = null, status = 'scheduled', title = 'Brooklyn Mixer' }) {
  const id = crypto.randomUUID();
  await w.db.prepare(`insert into events (id, title, kind, starts_at, ends_at, location, summary, created_by, online, status)
    values (?1, ?2, 'meetup', ?3, ?4, 'Brooklyn, NY', 'A meetup for filmmakers in Brooklyn.', ?5, ?6, ?7)`)
    .bind(id, title, new Date(Date.now() + startsIn).toISOString(), endsIn == null ? null : new Date(Date.now() + endsIn).toISOString(), by.id, online, status).run();
  return id;
}
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const get = (who, path) => w.call(path, { token: who?.token });
const switchTo = (on) => w.db.prepare("update community_modules set enabled = ?1 where id = 'engagement_tracker'").bind(on ? 1 : 0).run();

let host; let ana; let ben; let joey; let mod; let stranger; let mixer; let token;
before(async () => {
  w = await startWorker();
  host = await person({ name: 'Hana Host', handle: 'hana' });
  ana = await person({ name: 'Ana Reyes', handle: 'anareyes' });
  ben = await person({ name: 'Ben Ito', handle: 'benito' });
  joey = await person({ name: 'Joey', handle: 'joey', role: 'super_admin' });
  mod = await person({ name: 'Mo Derator', handle: 'mo', role: 'moderator' });
  stranger = await person({ name: 'Sam Else', handle: 'sam' });
  mixer = await event({ by: host });
});
after(async () => { await w?.mf.dispose(); });

test('the switch starts off: every route refuses with reason switched_off', async () => {
  assert.equal((await w.db.prepare("select enabled from community_modules where id = 'engagement_tracker'").first()).enabled, 0);
  for (const [method, path] of [['GET', `/events/${mixer}/check-in-code`], ['POST', `/events/${mixer}/check-in-code`], ['POST', '/engagement/check-in'],
    ['POST', '/engagement/card-shares'], ['GET', '/engagement/me'], ['GET', '/engagement/summary']]) {
    const r = await w.call(path, { method, token: host.token, body: method === 'POST' ? {} : undefined });
    assert.equal(r.status, 403, path);
    assert.equal(r.body.reason, 'switched_off', path);
  }
  assert.equal((await post(null, '/engagement/check-in', { token: 'x' })).status, 401, 'signed out: sign in first');
});

test('a host makes the check-in code; asking again keeps it; others are refused', async () => {
  await switchTo(true);
  assert.deepEqual((await get(host, `/events/${mixer}/check-in-code`)).body.token, null);
  const made = (await post(host, `/events/${mixer}/check-in-code`)).body;
  assert.match(made.token, /^[A-Za-z0-9_-]{32}$/);
  assert.equal(made.url, `https://community.theindiefilmcollective.org/check-in/${made.token}`);
  assert.equal(made.check_ins, 0);
  assert.equal((await post(host, `/events/${mixer}/check-in-code`)).body.token, made.token, 'no rotate: same code');
  assert.equal((await get(mod, `/events/${mixer}/check-in-code`)).body.token, made.token, 'the community team too');
  assert.equal((await get(joey, `/events/${mixer}/check-in-code`)).body.token, made.token);
  const no = await get(ana, `/events/${mixer}/check-in-code`);
  assert.equal(no.status, 403);
  assert.equal(no.body.reason, 'not_host');
  token = made.token;
});

test('online events have no code', async () => {
  const online = await event({ by: host, online: 1, title: 'Online Panel' });
  assert.equal((await post(host, `/events/${online}/check-in-code`)).body.reason, 'online_event');
});

test('a member checks in once, with the time only; the preview says so', async () => {
  const pre = (await get(ana, `/engagement/check-in/${token}`)).body;
  assert.equal(pre.event.title, 'Brooklyn Mixer');
  assert.equal(pre.open, true);
  assert.equal(pre.checked_in_at, null);
  assert.ok(!('share_location' in pre));
  const r = await post(ana, '/engagement/check-in', { token, source: 'card_app' });
  assert.equal(r.status, 200);
  assert.equal(r.body.result, 'checked_in');
  assert.ok(!('location_saved' in r.body));
  const row = await w.db.prepare('select source from event_checkins where profile_id = ?1').bind(ana.id).first();
  assert.deepEqual({ ...row }, { source: 'card_app' });
  const again = await post(ana, '/engagement/check-in', { token });
  assert.equal(again.body.result, 'already');
  assert.equal(again.body.checked_in_at, r.body.checked_in_at);
  assert.equal((await w.db.prepare('select count(*) as n from event_checkins where profile_id = ?1').bind(ana.id).first()).n, 1);
  assert.equal((await get(ana, `/engagement/check-in/${token}`)).body.checked_in_at, r.body.checked_in_at);
});

test('no location is ever kept (Joey, Nov 30: "Remove location tracking All together")', async () => {
  const r = await post(ben, '/engagement/check-in', { token, lat: 40.678178, lng: -73.944158 });
  assert.equal(r.body.result, 'checked_in', 'a phone that still sends a place is checked in, and the place is dropped');
  const other = await event({ by: host, title: 'Second Mixer' });
  const code = (await post(host, `/events/${other}/check-in-code`)).body.token;
  assert.equal((await post(ben, '/engagement/check-in', { token: code })).body.result, 'checked_in');
  for (const table of ['event_checkins', 'engagement_settings', 'card_shares']) {
    const cols = (await w.db.prepare(`select name from pragma_table_info('${table}')`).all()).results.map((c) => c.name);
    assert.ok(!cols.some((c) => /lat|lng|location/.test(c)), `${table} has no place columns: ${cols}`);
  }
  assert.equal((await post(ben, '/engagement/me/settings', { share_location: false })).body.reason, 'bad_setting', 'there is no location setting');
  assert.equal((await post(ben, '/engagement/me/forget-locations')).status, 404);
});

test('bad, rotated, early, late and cancelled codes are refused with their reasons', async () => {
  assert.equal((await post(ana, '/engagement/check-in', { token: 'nope' })).body.reason, 'bad_code');
  assert.equal((await post(ana, '/engagement/check-in', { token: 'A'.repeat(32) })).status, 404);
  const rotated = (await post(host, `/events/${mixer}/check-in-code`, { rotate: true })).body;
  assert.notEqual(rotated.token, token);
  assert.ok(rotated.rotated_at);
  assert.equal((await post(stranger, '/engagement/check-in', { token })).body.reason, 'bad_code', 'the old code stops working');
  assert.equal((await post(stranger, '/engagement/check-in', { token: rotated.token })).body.result, 'checked_in');
  token = rotated.token;

  const later = await event({ by: host, startsIn: 3 * 86400e3, title: 'Later' });
  const lt = (await post(host, `/events/${later}/check-in-code`)).body.token;
  const early = await post(ana, '/engagement/check-in', { token: lt });
  assert.equal(early.status, 409);
  assert.equal(early.body.reason, 'not_open_yet');
  const past = await event({ by: host, startsIn: -3 * 86400e3, endsIn: -2 * 86400e3, title: 'Past' });
  const pt = (await post(host, `/events/${past}/check-in-code`)).body.token;
  assert.equal((await post(ana, '/engagement/check-in', { token: pt })).body.reason, 'closed');
  const multi = await event({ by: host, startsIn: -2 * 86400e3, endsIn: 86400e3, title: 'Festival' });
  const mt = (await post(host, `/events/${multi}/check-in-code`)).body.token;
  assert.equal((await post(ana, '/engagement/check-in', { token: mt })).body.result, 'checked_in', 'a several-day event stays open until its end');
  const off = await event({ by: host, title: 'Called off' });
  const ot = (await post(host, `/events/${off}/check-in-code`)).body.token;
  await w.db.prepare("update events set status = 'cancelled' where id = ?1").bind(off).run();
  assert.equal((await post(ana, '/engagement/check-in', { token: ot })).body.reason, 'cancelled');
});

test('card shares: with a member, by handle, or a name only; retries saved once; event only after checking in', async () => {
  const a = await post(ana, '/engagement/card-shares', { recipient_id: ben.id, event_id: mixer, client_ref: 'share-1' });
  assert.equal(a.body.result, 'saved');
  assert.deepEqual((await post(ana, '/engagement/card-shares', { recipient_id: ben.id, event_id: mixer, client_ref: 'share-1' })).body, { result: 'already', id: a.body.id });
  assert.equal((await post(ana, '/engagement/card-shares', { recipient_handle: '@Hana' })).body.result, 'saved');
  assert.equal((await post(ana, '/engagement/card-shares', { recipient_name: 'Priya at the bar', recipient_email: ' Priya@Example.com ', recipient_role: 'Director of Photography' })).body.result, 'saved', 'she filled out the form');
  assert.equal((await post(ben, '/engagement/card-shares', { recipient_id: ana.id, event_id: mixer })).body.result, 'saved');
  assert.equal((await post(ana, '/engagement/card-shares', { recipient_id: ana.id })).body.reason, 'self');
  assert.equal((await post(ana, '/engagement/card-shares', { recipient_handle: 'nobody-here' })).body.reason, 'unknown_member');
  assert.equal((await post(ana, '/engagement/card-shares', {})).body.reason, 'no_recipient');
  assert.equal((await post(ana, '/engagement/card-shares', { recipient_name: 'x'.repeat(81) })).body.reason, 'no_recipient');
  assert.equal((await post(ana, '/engagement/card-shares', { recipient_name: 'Old', shared_at: '2020-01-01T00:00:00Z' })).body.reason, 'bad_time');
  assert.equal((await post(ana, '/engagement/card-shares', { recipient_name: 'Bad', client_ref: 'has space' })).body.reason, 'bad_client_ref');
  assert.equal((await post(ana, '/engagement/card-shares', { recipient_name: 'Bad', recipient_email: 'not-an-email' })).body.reason, 'bad_email');
  assert.equal((await post(ana, '/engagement/card-shares', { recipient_name: 'Bad', recipient_role: 'r'.repeat(81) })).body.reason, 'bad_role');
  const later = await event({ by: host, startsIn: 2 * 86400e3, title: 'Not yet' });
  assert.equal((await post(ana, '/engagement/card-shares', { recipient_id: ben.id, event_id: later })).body.reason, 'not_checked_in');
  const row = await w.db.prepare("select recipient_id, recipient_name, recipient_email, recipient_role from card_shares where recipient_name is not null").first();
  assert.deepEqual({ ...row }, { recipient_id: null, recipient_name: 'Priya at the bar', recipient_email: 'priya@example.com', recipient_role: 'Director of Photography' });
});

test('a share TO a member counts only at an event both checked in to (Governor L1)', async () => {
  assert.equal((await post(stranger, '/engagement/card-shares', { recipient_id: ana.id })).body.result, 'saved');
  const me = (await get(ana, '/engagement/me')).body;
  assert.ok(!me.met.some((m) => m.member?.id === stranger.id), 'a share from afar is not "who you met"');
});

test('a member sees their own check-ins, shares and who they met, with what the form gave', async () => {
  const me = (await get(ana, '/engagement/me')).body;
  assert.ok(!('share_location' in me));
  assert.equal(me.check_ins.length, 2);
  assert.ok(me.check_ins.every((c) => !('lat' in c)));
  assert.equal(me.shares_count, 3);
  assert.equal(me.received_count, 1);
  const names = me.met.map((m) => m.member?.display_name ?? m.name).sort();
  assert.deepEqual(names, ['Ben Ito', 'Hana Host', 'Priya at the bar']);
  const benMet = me.met.find((m) => m.member?.id === ben.id);
  assert.equal(benMet.times, 2);
  assert.equal(benMet.shared, true);
  assert.equal(benMet.received, true);
  assert.equal(benMet.status, 'member', 'a member: a gold star');
  const priya = me.met.find((m) => m.name === 'Priya at the bar');
  assert.deepEqual([priya.email, priya.role, priya.status, priya.member], ['priya@example.com', 'Director of Photography', null, null]);
});

test('hosts and the Super Admin see who checked in to an event and when', async () => {
  const forHost = (await get(host, `/engagement/events/${mixer}`)).body;
  assert.equal(forHost.count, 3);
  assert.equal(forHost.card_shares, 2);
  assert.deepEqual(forHost.check_ins.map((c) => c.member.handle), ['anareyes', 'benito', 'sam']);
  const forJoey = (await get(joey, `/engagement/events/${mixer}`)).body;
  assert.equal(forJoey.count, 3);
  assert.ok([...forHost.check_ins, ...forJoey.check_ins].every((c) => !('lat' in c)));
  assert.equal((await get(ana, `/engagement/events/${mixer}`)).body.reason, 'not_host');
});

test('the Super Admin summary: totals, months, events and members; nobody else', async () => {
  const s = (await get(joey, '/engagement/summary?days=30')).body;
  assert.equal(s.days, 30);
  assert.equal(s.totals.check_ins, 5);
  assert.equal(s.totals.members_checked_in, 3);
  assert.equal(s.totals.card_shares, 5);
  assert.equal(s.totals.members_sharing, 3);
  assert.ok(s.totals.people_met >= 4);
  assert.deepEqual([s.totals.form_contacts, s.totals.joined], [1, 0]);
  assert.equal(s.months.reduce((t, m) => t + m.check_ins, 0), 5);
  assert.equal(s.events.find((e) => e.id === mixer).check_ins, 3);
  const anaRow = s.members.find((m) => m.member.id === ana.id);
  assert.deepEqual([anaRow.check_ins, anaRow.card_shares, anaRow.met, anaRow.joined], [2, 3, 3, 0]);
  assert.equal((await get(mod, '/engagement/summary')).body.reason, 'super_admin_only');
  assert.equal((await get(ana, '/engagement/summary')).status, 403);
  const one = (await get(joey, `/engagement/members/${ana.id}`)).body;
  assert.equal(one.member.handle, 'anareyes');
  assert.equal(one.shares_count, 3);
  assert.equal((await get(mod, `/engagement/members/${ana.id}`)).body.reason, 'super_admin_only');
});

test('View as is look-only: no check-in while a Super Admin views the site as a member', async () => {
  await w.db.prepare("update community_modules set enabled = 1 where id = 'view_as'").run();
  const r = await w.call('/engagement/check-in', { method: 'POST', token: joey.token, body: { token }, headers: { 'X-View-As': 'community' } });
  assert.equal(r.status, 403);
  assert.equal(r.body.error, 'viewing_as');
  const s = await w.call('/engagement/summary', { token: joey.token, headers: { 'X-View-As': 'community' } });
  assert.equal(s.body.reason, 'super_admin_only');
  await w.db.prepare("update community_modules set enabled = 0 where id = 'view_as'").run();
});

test('code check fixes: no code for unapproved events; names only, never contact details; Download my data includes it', async () => {
  const pending = await event({ by: host, title: 'Waiting for approval' });
  await w.db.prepare("update events set approval = 'pending' where id = ?1").bind(pending).run();
  assert.equal((await post(host, `/events/${pending}/check-in-code`)).body.reason, 'not_approved');
  assert.equal((await post(ana, '/engagement/card-shares', { recipient_name: 'pri@example.com' })).body.reason, 'name_only');
  assert.equal((await post(ana, '/engagement/card-shares', { recipient_name: 'Call 555 123 4567' })).body.reason, 'name_only');
  assert.equal((await post(ana, '/engagement/card-shares', { recipient_name: 'Table 12 Jo' })).body.result, 'saved');
  const out = (await get(ana, '/account/export')).body.engagement;
  assert.ok(!('shareLocation' in out));
  assert.deepEqual(out.cardsShared.find((x) => x.with.name === 'Priya at the bar').with, { name: 'Priya at the bar', email: 'priya@example.com', role: 'Director of Photography' });
  assert.equal(out.checkIns.length, 2);
  assert.ok(out.cardsShared.some((x) => x.with.name === 'Priya at the bar'));
  assert.ok(out.cardsShared.some((x) => x.with.handle === 'benito'));
  assert.deepEqual(out.cardsReceived.map((x) => x.from.handle).sort(), ['benito', 'sam'], 'the export keeps every share stored, even ones "who you met" leaves out (Governor 113d)');
});

test('the Engagement Card: numbers only, for its owner and the Super Admin, other members once shown; SparkScore check-ins', async () => {
  const card = (who, id = ana.id, headers) => w.call(`/engagement/profiles/${id}`, { token: who.token, headers }).then((r) => r.body);
  const mine = await card(ana);
  assert.deepEqual({ ...mine, first_check_in_at: typeof mine.first_check_in_at, last_check_in_at: typeof mine.last_check_in_at }, {
    member_id: ana.id, own: true, shown_to_members: false, check_ins: 2, cards_shared: 4, cards_received: 1, people_met: 4, joined: null,
    first_check_in_at: 'string', last_check_in_at: 'string',
  }, 'numbers only: no places, names or events');
  assert.equal(await card(ben), null, 'hidden from other members until Ana shows it');
  assert.equal((await card(joey)).own, false, 'the Super Admin sees it');
  await w.db.prepare("update community_modules set enabled = 1 where id = 'view_as'").run();
  assert.equal(await card(joey, ana.id, { 'X-View-As': 'community' }), null, 'View as reads as a plain member');
  await w.db.prepare("update community_modules set enabled = 0 where id = 'view_as'").run();
  assert.equal(await card(ana, 'not-an-id'), null);
  assert.equal((await post(ana, '/engagement/me/settings', { show_card: 'yes' })).body.reason, 'bad_setting');
  assert.equal((await post(ana, '/engagement/me/settings', {})).body.reason, 'bad_setting');
  assert.deepEqual((await post(ana, '/engagement/me/settings', { show_card: true })).body, { show_card: true });
  assert.equal((await card(ben)).check_ins, 2, 'shown: other members see the numbers');
  assert.equal((await get(ana, '/engagement/me')).body.show_card, true);
  assert.equal((await get(ana, '/account/export')).body.engagement.showEngagementCard, true);
  // SparkScore's Check-ins part (Joey, Nov 30): 3 points a check-in, up to 5, only while the Engagement Tracker is on.
  await w.db.prepare("insert into community_modules (id, enabled) values ('member_score', 1) on conflict (id) do update set enabled = 1").run();
  const part = async () => (await get(ana, '/member-score')).body.parts.find((p) => p.key === 'check_ins');
  assert.deepEqual(await part(), { key: 'check_ins', count: 2, points: 6, max: 15 });
  await switchTo(false);
  assert.equal(await part(), undefined, 'switched off: the part is left out');
  await switchTo(true);
});

let lee;
test('a gold star and a green check, and a typed email never tells the sharer whose account it is (Joey, Dec 2; Code check H1, Governor M1)', async () => {
  assert.equal((await post(ana, '/engagement/card-shares', { recipient_name: 'Lee Park', recipient_email: 'lee@example.test', recipient_role: 'Editor' })).body.result, 'saved');
  // A form email that already belongs to a member: noted for the Super Admin only. The sharer's answer is the same.
  const typed = await post(ana, '/engagement/card-shares', { recipient_name: 'Sam', recipient_email: 'EN6@example.test', recipient_role: 'Gaffer' });
  assert.deepEqual(Object.keys(typed.body).sort(), ['id', 'result']);
  const row = await w.db.prepare("select recipient_id, matched_member_id from card_shares where recipient_email = 'en6@example.test'").first();
  assert.deepEqual({ ...row }, { recipient_id: null, matched_member_id: stranger.id });
  assert.equal((await post(stranger, '/engagement/card-shares', { recipient_name: 'Me', recipient_email: 'en6@example.test' })).body.result, 'saved', 'your own email: saved like any other, nothing revealed');
  let me = (await get(ana, '/engagement/me')).body;
  assert.equal(me.met.find((m) => m.member?.id === ben.id).status, 'member', 'picked a member: a gold star');
  const sam = me.met.find((m) => m.name === 'Sam');
  assert.deepEqual([sam.member, sam.status, sam.email, sam.role], [null, null, 'en6@example.test', 'Gaffer'], 'the sharer sees only what they typed');
  assert.ok(!JSON.stringify(me).includes(stranger.id), 'no trace of the matched member for the sharer');
  // Lee joins with that email: the Super Admin sees a green check and Lee's card; Ana still sees only what she typed.
  lee = await person({ name: 'Lee Park', handle: 'leepark', email: 'lee@example.test' });
  await w.db.prepare('update profiles set created_at = ?2 where id = ?1').bind(lee.id, new Date(Date.now() + 1000).toISOString()).run();
  me = (await get(ana, '/engagement/me')).body;
  const leeRow = me.met.find((m) => m.name === 'Lee Park');
  assert.deepEqual([leeRow.member, leeRow.status, leeRow.email, leeRow.role], [null, null, 'lee@example.test', 'Editor']);
  assert.equal(me.joined_count, 0);
  assert.ok(!JSON.stringify(me).includes(lee.id), 'no trace of who joined for the sharer');
  assert.equal((await get(ana, `/engagement/profiles/${ana.id}`)).body.joined, null, 'the member\'s own card has no joined count');
  const admin = (await get(joey, `/engagement/members/${ana.id}`)).body;
  const seen = admin.met.find((m) => m.member?.id === lee.id);
  assert.deepEqual([seen.status, seen.email, seen.role], ['joined', 'lee@example.test', 'Editor'], 'the Super Admin: a green check with Lee\'s card');
  assert.equal(admin.met.find((m) => m.member?.id === stranger.id).status, 'member', 'the Super Admin: a gold star for the matched email');
  assert.equal(admin.joined_count, 1);
  assert.equal((await get(joey, `/engagement/profiles/${ana.id}`)).body.joined, 1, 'the Super Admin sees the joined count on the card');
  const s = (await get(joey, '/engagement/summary?days=30')).body;
  assert.equal(s.totals.joined, 1);
  assert.equal(s.members.find((m) => m.member.id === ana.id).joined, 1);
  await w.db.prepare("update community_modules set enabled = 1 where id = 'view_as'").run();
  const asMember = (await w.call(`/engagement/profiles/${ana.id}`, { token: joey.token, headers: { 'X-View-As': 'community' } })).body;
  assert.ok(asMember === null || asMember.joined === null, 'View as reads as a plain member');
  await w.db.prepare("update community_modules set enabled = 0 where id = 'view_as'").run();
  const other = (await w.call(`/engagement/profiles/${ana.id}`, { token: ben.token })).body;
  assert.ok(!JSON.stringify(other).includes('lee@example.test'), 'other members get numbers only, never emails');
  assert.equal(other.joined, null);
});

test('deleting an account forgets its check-ins and shares; shares others made to it keep only a count', async () => {
  const r = await post(ben, '/account/delete', { confirmHandle: 'benito' });
  assert.equal(r.status, 200);
  assert.equal((await w.db.prepare('select count(*) as n from event_checkins where profile_id = ?1').bind(ben.id).first()).n, 0);
  assert.equal((await w.db.prepare('select count(*) as n from card_shares where sharer_id = ?1').bind(ben.id).first()).n, 0);
  const toBen = await w.db.prepare('select recipient_id, recipient_name from card_shares where sharer_id = ?1 and client_ref = ?2').bind(ana.id, 'share-1').first();
  assert.deepEqual({ ...toBen }, { recipient_id: null, recipient_name: null });
  assert.equal((await get(ana, '/engagement/me')).body.shares_count, 6);
  assert.equal((await post(lee, '/account/delete', { confirmHandle: 'leepark' })).status, 200);
  const toLee = await w.db.prepare("select recipient_id, recipient_name, recipient_email, recipient_role from card_shares where sharer_id = ?1 and recipient_role is null and recipient_name is null and recipient_email is null and recipient_id is null").bind(ana.id).all();
  assert.equal(toLee.results.length, 2, 'the form details given by someone who deleted their account go too (Ben\'s and Lee\'s)');
});
