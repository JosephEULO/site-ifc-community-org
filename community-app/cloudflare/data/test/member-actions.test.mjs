// Member actions (MEM-001; migrations/0069_member_actions.sql, src/modules/memberActions.js). Switch member_actions, off
// to start. The Super Admin hibernates, suspends (levels 1-4) or deletes a member; the AI Moderator applies L1, L2 and a
// 7-day L4 hold itself and proposes the rest. Hidden members leave every listing through the shared trashed_at rule.
// Made-up people only.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { keyedHash } from '../src/auth/crypto.js';
import { ACTIVITY, AI_HOLD_DAYS, L3_FIRST_DAYS, L3_REPEAT_DAYS, STAFF_ROLES, issueAppealLink, mediaPrefixes } from '../src/modules/memberActions.js';

const SECRET = 'test-secret-that-is-long-enough-0123456789';
const AI_KEY = 'ai-moderator-key-for-tests-0123456789abcdef';
const DAY = 86400e3;
const sent = [];
let w; let n = 0; let media;

async function person(role = 'member', name = null) {
  const id = crypto.randomUUID();
  const handle = `maperson${++n}`;
  const token = 'tok-ma' + String(n).padStart(4, '0') + 'm'.repeat(40);
  await w.db.batch([
    w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, ?5, '')")
      .bind(id, `${handle}@example.test`, name ?? `Person ${n}`, handle, role),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + DAY).toISOString()),
  ]);
  return { id, token, handle, email: `${handle}@example.test`, name: name ?? `Person ${n}` };
}
const get = (who, path) => w.call(path, { token: who?.token });
const post = (who, path, body = {}, headers = {}) => w.call(path, { method: 'POST', token: who?.token, body, headers });
const switchTo = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?2, ?1)').bind(on ? 1 : 0, id).run();
const audits = async (action, target) => (await w.db.prepare('select * from audit_log where action = ?1 and target_id = ?2 order by id').bind(action, target).all()).results;
const count = async (sql, ...b) => (await w.db.prepare(sql).bind(...b).first()).n;
const ai = (body) => w.call('/moderation/ai/actions', { method: 'POST', body, headers: { 'X-AI-Moderator-Key': AI_KEY } });
async function signIn(who) {
  await w.call('/auth/email/start', { method: 'POST', body: { email: who.email } });
  await w.db.prepare('update email_codes set code_hash = ?2 where email = ?1').bind(who.email, await keyedHash(SECRET, 'code', who.email, '123456')).run();
  return w.call('/auth/email/verify', { method: 'POST', body: { email: who.email, code: '123456' } });
}

// Every place a member shows that this table checks: a hidden member is in none of them for another member.
const LISTINGS = [
  ['profile page', async (v, who) => Boolean((await get(v, `/profile-page/${who.handle}`)).body?.profile)],
  ['profile by id', async (v, who) => Boolean((await get(v, `/profiles/${who.id}`)).body?.id)],
  ['directory', async (v, who) => ((await post(v, '/members/find', { query: who.handle })).body ?? []).some((c) => c.id === who.id)],
  ['cards by id', async (v, who) => ((await post(v, '/members/by-ids', { ids: [who.id] })).body ?? []).some((c) => c.id === who.id)],
  ['search', async (v, who) => ((await get(v, `/search?q=${who.handle}`)).body?.members ?? []).some((m) => m.id === who.id)],
];
async function visible(viewer, who) {
  const out = {};
  for (const [name, check] of LISTINGS) out[name] = await check(viewer, who);
  return out;
}
const all = (v) => Object.fromEntries(LISTINGS.map(([name]) => [name, v]));

let boss; let boss2; let mod; let viewer;
before(async () => {
  w = await startWorker({
    bindings: { AUTH_SECRET: SECRET, BREVO_API_KEY: 'fake', BREVO_SENDER_EMAIL: 'hello@example.test', AI_MODERATOR_KEY: AI_KEY },
    r2: { MEDIA: 'ma-media', FRONT_PHOTOS: 'ma-photos' },
    outbound: async (req) => {
      const u = new URL(req.url);
      if (u.hostname === 'api.brevo.com') { sent.push(await req.json()); return new Response('{"messageId":"x"}', { status: 201 }); }
      return new Response('blocked in tests', { status: 599 });
    },
  });
  media = await w.mf.getR2Bucket('MEDIA');
  boss = await person('super_admin', 'Rae Okafor');
  boss2 = await person('super_admin', 'Lena Park');
  mod = await person('moderator', 'Theo Grant');
  viewer = await person('member', 'Ivy Chen');
  await switchTo('members', 1);
});
after(async () => { await w?.mf.dispose(); });

test('the rules: 7 days, 30 on a repeat, the AI holds for 7', () => {
  assert.deepEqual([L3_FIRST_DAYS, L3_REPEAT_DAYS, AI_HOLD_DAYS], [7, 30, 7]);
});

test('off (row present, 0): every action answers 404 module_off and nothing changes, visibility included', async () => {
  const x = await person();
  assert.equal((await w.db.prepare("select enabled from community_modules where id = 'member_actions'").first()).enabled, 0, 'seeded off');
  for (const path of ['hibernate', 'suspend', 'delete', 'lift', 'wake']) {
    const r = await post(boss, `/admin/members/${x.id}/${path}`, { level: 3, reason: 'kindness_code', confirm_text: 'DELETE' });
    assert.deepEqual([r.status, r.body.error], [404, 'module_off'], path);
  }
  assert.deepEqual([(await ai({ member_id: x.id, level: 2, reason: 'kindness_code' })).status], [404]);
  assert.deepEqual(await visible(viewer, x), all(true));
  const list = (await get(boss, '/admin/members')).body;
  assert.ok(!('member_state' in list[0]), 'Admin › Members unchanged while off');
  assert.equal(await count("select count(*) as n from audit_log where area = 'member_activity'"), 0);
});

test('switch on for the rest', async () => { await switchTo('member_actions', 1); });

test('only the Super Admin: a member and a moderator are refused', async () => {
  const x = await person();
  assert.equal((await post(viewer, `/admin/members/${x.id}/hibernate`)).status, 403);
  assert.equal((await post(mod, `/admin/members/${x.id}/suspend`, { level: 2, reason: 'kindness_code' })).status, 403);
});

test('hibernate: hidden from every listing, sessions end, data kept; Wake brings everything back', async () => {
  const x = await person();
  await w.db.prepare("insert into posts (id, author_id, visibility, body) values (?1, ?2, 'members', 'Hi')").bind(crypto.randomUUID(), x.id).run();
  assert.deepEqual(await visible(viewer, x), all(true));
  assert.equal((await post(boss, `/admin/members/${x.id}/hibernate`)).status, 200);
  assert.deepEqual(await visible(viewer, x), all(false));
  assert.equal(await count('select count(*) as n from sessions where profile_id = ?1', x.id), 0, 'signed out');
  assert.equal(await count('select count(*) as n from posts where author_id = ?1', x.id), 1, 'data kept');
  const list = (await get(boss, '/admin/members')).body;
  assert.equal(list.find((m) => m.id === x.id)?.member_state, 'hibernated', 'still in Admin › Members, with its status');
  assert.equal((await audits(ACTIVITY.hibernated, x.id)).length, 1);
  assert.equal((await post(boss, `/admin/members/${x.id}/wake`)).status, 200);
  assert.deepEqual(await visible(viewer, x), all(true));
  assert.equal((await audits(ACTIVITY.woken, x.id)).length, 1);
});

test('hibernate: signing in again wakes the account', async () => {
  const x = await person();
  await post(boss, `/admin/members/${x.id}/hibernate`);
  const r = await signIn(x);
  assert.equal(r.body.result, 'ok');
  assert.deepEqual(await visible(viewer, x), all(true));
});

test('suspend L3: hidden, sessions revoked, sign-in refused with the notice; 7 days, then 30 on a repeat; lifts by itself', async () => {
  const x = await person();
  const r = await post(boss, `/admin/members/${x.id}/suspend`, { level: 3, reason: 'kindness_code', note: 'Repeated insults' });
  assert.equal(r.status, 200);
  const days = Math.round((Date.parse(r.body.ends_at) - Date.now()) / DAY);
  assert.equal(days, 7);
  assert.deepEqual(await visible(viewer, x), all(false));
  assert.equal((await get(x, '/viewer')).body?.signedIn ?? false, false, 'the old session no longer works');
  const refused = await signIn(x);
  assert.deepEqual([refused.status, refused.body.result, refused.body.reason], [403, 'account_suspended', 'kindness_code']);
  assert.ok(refused.body.until, 'the notice says when it lifts');
  // Its time is up: the sweep lifts it.
  await w.db.prepare("update member_sanctions set ends_at = ?2 where profile_id = ?1 and status = 'active'").bind(x.id, new Date(Date.now() - 1000).toISOString()).run();
  const job = (await post(boss, '/senders/run', { cron: '*/10 * * * *' })).body.jobs.find((j) => j.job === 'member-actions');
  assert.equal(job.status, 200);
  assert.deepEqual(await visible(viewer, x), all(true));
  assert.equal((await audits(ACTIVITY.expired, x.id)).length, 1);
  const again = await post(boss, `/admin/members/${x.id}/suspend`, { level: 3, reason: 'kindness_code' });
  assert.equal(Math.round((Date.parse(again.body.ends_at) - Date.now()) / DAY), 30, 'a repeat is 30 days');
  // While suspended they can't rejoin with a new card (the answer looks like any other) or be invited.
  await switchTo('onboarding', 1);
  const card = { email: x.email.toUpperCase(), first_name: 'Ana', last_name: 'Diaz', role: 'Director', country: 'US', city: 'Newark', why_joining: ['learn_and_grow'] };
  const rejoin = await w.call('/onboarding-signup', { method: 'POST', body: card, headers: { 'cf-connecting-ip': '198.51.100.40' } });
  assert.equal(rejoin.body.result, 'ok');
  assert.equal(await count('select count(*) as n from onboarding_signups where lower(email) = lower(?1)', x.email), 0, 'no card saved');
  const cardId = crypto.randomUUID();
  await w.db.prepare("insert into onboarding_signups (id, email, first_name, last_name, role, country, city, why_joining, created_at, updated_at) values (?1, ?2, 'Ana', 'Diaz', 'Director', 'US', 'Newark', '[\"learn_and_grow\"]', ?3, ?3)")
    .bind(cardId, x.email, new Date().toISOString()).run();
  const before = sent.length;
  const invite = await post(boss, '/admin/onboarding/invite', { signupId: cardId });
  assert.equal(invite.status, 409, 'a suspended member is not invited');
  assert.equal(sent.length, before, 'no invite email');
  await w.db.prepare('delete from onboarding_signups where id = ?1').bind(cardId).run();
  assert.equal((await post(boss, `/admin/members/${x.id}/lift`)).status, 200);
  assert.deepEqual(await visible(viewer, x), all(true));
  assert.equal((await signIn(x)).body.result, 'ok', 'can sign in again after Lift');
});

test('suspend: L1 is not a sanction, L2 is logged and stays visible, L4 is only for the serious reasons; every sanction needs a reason', async () => {
  const x = await person();
  assert.equal((await post(boss, `/admin/members/${x.id}/suspend`, { level: 2 })).status, 400, 'no reason');
  assert.equal((await post(boss, `/admin/members/${x.id}/suspend`, { level: 2, reason: 'other' })).status, 400, 'Other needs a note');
  assert.equal((await post(boss, `/admin/members/${x.id}/suspend`, { level: 4, reason: 'kindness_code' })).status, 400, 'L4 is for serious reasons');
  assert.equal((await post(boss, `/admin/members/${x.id}/suspend`, { level: 1, reason: 'kindness_code' })).body.status, 'reminded');
  assert.equal((await audits(ACTIVITY.reminder, x.id)).length, 1);
  assert.equal((await post(boss, `/admin/members/${x.id}/suspend`, { level: 2, reason: 'kindness_code' })).body.status, 'active');
  assert.equal((await audits(ACTIVITY.warning, x.id)).length, 1);
  assert.deepEqual(await visible(viewer, x), all(true), 'a warning does not hide');
  const hold = await post(boss, `/admin/members/${x.id}/suspend`, { level: 4, reason: 'threats' });
  assert.equal(hold.body.ends_at, null, 'a person’s hold has no end date');
  assert.deepEqual(await visible(viewer, x), all(false));
  assert.equal((await audits(ACTIVITY.hold, x.id)).length, 1);
});

test('every sanction notifies everyone on staff in the app, once each (moderators, admins, Super Admins; not the one who acted), never the member by email', async () => {
  assert.deepEqual(STAFF_ROLES, ['moderator', 'admin', 'super_admin'], 'everyone on staff (owner, 2026-12-19)');
  const x = await person();
  const before = sent.length;
  await post(boss, `/admin/members/${x.id}/suspend`, { level: 3, reason: 'hate_speech' });
  const to = (await w.db.prepare("select profile_id from notifications where kind = 'member_sanctioned' and link like ?1").bind(`%${x.id}`).all()).results.map((r) => r.profile_id).sort();
  assert.deepEqual(to, [boss2.id, mod.id].sort(), 'each staff member once, the actor skipped');
  assert.equal(new Set(to).size, to.length, 'no one gets two alerts');
  assert.equal(sent.length, before, 'no email while the text is not approved');
  assert.equal(await count("select count(*) as n from email_outbox where profile_id = ?1", x.id), 0);
});

test('audit lines carry ids and counts only: no note, no name, no email', async () => {
  const x = await person('member', 'Quinn Ortega');
  await post(boss, `/admin/members/${x.id}/suspend`, { level: 2, reason: 'other', note: 'Private detail here' });
  const line = (await audits(ACTIVITY.warning, x.id))[0];
  assert.equal(line.area, 'member_activity');
  assert.equal(line.target_kind, 'member');
  for (const secret of ['Private detail', 'Quinn', x.email]) assert.ok(!line.detail.includes(secret), secret);
});

test('protections: never your own account; a Super Admin can’t be hibernated or deleted; suspending one waits for a second Super Admin', async () => {
  assert.equal((await post(boss, `/admin/members/${boss.id}/suspend`, { level: 3, reason: 'kindness_code' })).status, 400);
  assert.equal((await post(boss, `/admin/members/${boss.id}/delete`, { confirm_text: 'DELETE' })).status, 400);
  assert.equal((await post(boss, `/admin/members/${boss2.id}/hibernate`)).status, 400);
  assert.equal((await post(boss, `/admin/members/${boss2.id}/delete`, { confirm_text: 'DELETE' })).status, 400);
  const pending = await post(boss, `/admin/members/${boss2.id}/suspend`, { level: 3, reason: 'under_review' });
  assert.deepEqual([pending.status, pending.body.status], [202, 'pending_confirm']);
  assert.deepEqual(await visible(viewer, boss2), all(true), 'nothing applied yet');
  assert.equal((await post(boss, `/admin/sanctions/${pending.body.id}/confirm`)).status, 403, 'not by the same Super Admin');
  const third = await person('super_admin', 'Omar Haddad');
  assert.equal((await post(third, `/admin/sanctions/${pending.body.id}/confirm`)).body.status, 'active');
  assert.deepEqual(await visible(viewer, boss2), all(false));
  assert.equal((await post(third, `/admin/members/${boss2.id}/lift`)).status, 200);
  await w.db.prepare("insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)").bind(await sha256Hex(boss2.token), boss2.id, new Date(Date.now() + DAY).toISOString()).run();
});

test('AI Moderator: L1, L2 and a 7-day L4 by itself, logged as "AI Moderator"; 30 days and removal only proposed; a wrong key is refused', async () => {
  const x = await person();
  assert.equal((await w.call('/moderation/ai/actions', { method: 'POST', body: { member_id: x.id, level: 2, reason: 'kindness_code' }, headers: { 'X-AI-Moderator-Key': 'x'.repeat(AI_KEY.length) } })).status, 403);
  assert.equal((await ai({ member_id: x.id, level: 2, reason: 'kindness_code' })).body.status, 'active');
  const warn = (await audits(ACTIVITY.warning, x.id))[0];
  assert.equal(warn.actor_id, null);
  assert.equal(JSON.parse(warn.detail).actor, 'AI Moderator');
  const hold = await ai({ member_id: x.id, level: 4, reason: 'threats', days: 30 });
  assert.equal(hold.status, 202, 'a longer hold is only proposed');
  const hold7 = await ai({ member_id: x.id, level: 4, reason: 'threats' });
  assert.equal(Math.round((Date.parse(hold7.body.ends_at) - Date.now()) / DAY), 7);
  assert.deepEqual(await visible(viewer, x), all(false));
  const remove = await ai({ member_id: x.id, level: 5, reason: 'hate_speech' });
  assert.deepEqual([remove.status, remove.body.status], [202, 'proposed']);
  const l3 = await ai({ member_id: x.id, level: 3, reason: 'kindness_code' });
  assert.equal(l3.body.status, 'proposed');
  const staff = await count("select count(*) as n from profiles where platform_role in ('moderator', 'super_admin') and deleted_at is null");
  assert.equal(await count("select count(*) as n from notifications where kind = 'sanction_proposed' and link like ?1", `%${x.id}`), 3 * staff, 'every staff member, three proposals');
  const board = (await get(boss, '/admin/member-actions')).body;
  assert.ok(board.queued.some((q) => q.id === remove.body.id && q.applied_by_ai === 1));
  assert.equal((await post(boss, `/admin/sanctions/${remove.body.id}/reject`)).body.status, 'rejected');
  assert.equal(await count('select count(*) as n from profiles where id = ?1 and deleted_at is null', x.id), 1, 'not removed');
  // Staff are never sanctioned by the AI directly.
  assert.equal((await ai({ member_id: mod.id, level: 2, reason: 'kindness_code' })).body.status, 'proposed');
});

test('appeals: within 14 days, by the member or by the emailed link; decided by someone else; an AI sanction goes to a person; overturning lifts', async () => {
  const x = await person();
  const warned = await post(boss, `/admin/members/${x.id}/suspend`, { level: 2, reason: 'kindness_code' });
  const mine = (await get(x, '/me/sanctions')).body.sanctions;
  assert.equal(mine[0].can_appeal, true);
  const appeal = await post(x, `/me/sanctions/${warned.body.id}/appeal`, { message: 'It was a joke between friends.' });
  assert.equal(appeal.status, 200);
  assert.equal((await post(x, `/me/sanctions/${warned.body.id}/appeal`, { message: 'Again' })).status, 404, 'once');
  assert.equal((await post(boss, `/admin/appeals/${appeal.body.id}/decide`, { outcome: 'overturned' })).status, 403, 'not whoever applied it');
  assert.equal((await post(mod, `/admin/appeals/${appeal.body.id}/decide`, { outcome: 'upheld' })).body.outcome, 'upheld');
  assert.equal((await audits(ACTIVITY.appealUpheld, x.id)).length, 1);
  // A suspended member appeals by the link in their email; an AI hold is decided by a person.
  const y = await person();
  const held = await ai({ member_id: y.id, level: 4, reason: 'threats' });
  const link = await issueAppealLink({ DB: w.db }, held.body.id, 'https://site.example.test/');
  const token = new URL(link).searchParams.get('t');
  assert.match(token, /^[0-9a-f]{48}$/);
  const stored = (await w.db.prepare('select appeal_token_hash from member_sanctions where id = ?1').bind(held.body.id).first()).appeal_token_hash;
  assert.equal(stored, await sha256Hex('sanction-appeal:' + token), 'only the hash is stored');
  assert.ok(!stored.includes(token));
  const appealBy = (sid, t, message = 'Please look again') => w.call(`/sanctions/${sid}/appeal-by-link`, { method: 'POST', body: { token: t, message } });
  assert.equal((await appealBy(held.body.id, 'f'.repeat(48))).status, 403, 'a wrong token');
  // Single-member: the token works only for its own sanction.
  const other = await person();
  const otherHold = await ai({ member_id: other.id, level: 4, reason: 'threats' });
  await issueAppealLink({ DB: w.db }, otherHold.body.id, 'https://site.example.test/');
  assert.equal((await appealBy(otherHold.body.id, token)).status, 403, 'not for another member’s sanction');
  const byLink = await appealBy(held.body.id, token);
  assert.equal(byLink.status, 200);
  assert.equal((await appealBy(held.body.id, token, 'Again')).status, 403, 'single use: the link is spent');
  assert.equal((await w.db.prepare('select appeal_token_hash as h from member_sanctions where id = ?1').bind(held.body.id).first()).h, null);
  assert.equal(await issueAppealLink({ DB: w.db }, held.body.id, 'https://site.example.test/'), null, 'no new link once appealed');
  // Expires with the appeal window (14 days): a link made in time no longer works after it.
  const late2 = await ai({ member_id: (await person()).id, level: 4, reason: 'threats' });
  const lateToken = new URL(await issueAppealLink({ DB: w.db }, late2.body.id, 'https://site.example.test/')).searchParams.get('t');
  await w.db.prepare('update member_sanctions set appeal_until = ?2 where id = ?1').bind(late2.body.id, new Date(Date.now() - 1000).toISOString()).run();
  assert.equal((await appealBy(late2.body.id, lateToken)).status, 404, 'expired after 14 days');
  assert.equal(await issueAppealLink({ DB: w.db }, late2.body.id, 'https://site.example.test/'), null, 'no link after the window');
  assert.equal((await post(boss, `/admin/appeals/${byLink.body.id}/decide`, { outcome: 'overturned' })).body.outcome, 'overturned');
  assert.deepEqual(await visible(viewer, y), all(true), 'overturned: visible again');
  // Past 14 days: closed.
  const z = await person();
  const late = await post(boss, `/admin/members/${z.id}/suspend`, { level: 2, reason: 'kindness_code' });
  await w.db.prepare('update member_sanctions set appeal_until = ?2 where id = ?1').bind(late.body.id, new Date(Date.now() - 1000).toISOString()).run();
  assert.equal((await post(z, `/me/sanctions/${late.body.id}/appeal`, { message: 'Late' })).status, 404);
});

test('suspension email: not sent while unapproved; once approved, L3 and L4 queue it with the owner’s text and an appeal link; the test goes only to the Super Admin', async () => {
  const x = await person('member', 'Sam Rivera');
  await post(boss, `/admin/members/${x.id}/suspend`, { level: 3, reason: 'kindness_code' });
  assert.equal(await count('select count(*) as n from email_outbox where profile_id = ?1', x.id), 0, 'unapproved: nothing queued');
  const before = sent.length;
  const test_ = await post(boss, '/admin/member-action-emails/member_suspended/test');
  assert.equal(test_.body.outcome, 'sent');
  assert.equal(sent.length, before + 1);
  const mail = sent[sent.length - 1];
  assert.deepEqual(mail.to.map((t) => t.email), [boss.email], 'only to the Super Admin who asked');
  assert.equal(mail.subject, 'Your Indie Film Collective account is suspended');
  for (const line of ['is suspended until', 'Why: Kindness Code violation, under our Kindness Code.', '/community-standards',
    "While you're suspended, you can't post or send messages, and your profile won't appear in the community. Your work, credits and profile are kept safe.",
    'A person on our team will review it, and it won\'t be the person who made this decision.',
    'When the suspension ends, your account comes back automatically.', 'With care,', 'The tifc Community Team']) {
    assert.ok(mail.textContent.includes(line), line);
  }
  await post(boss, '/admin/member-action-emails/member_suspended', { approved: true });
  await post(boss, `/admin/members/${x.id}/lift`);
  await post(boss, `/admin/members/${x.id}/suspend`, { level: 4, reason: 'threats' });
  const queued = await w.db.prepare("select data from email_outbox where profile_id = ?1 and template = 'member_suspended'").bind(x.id).first();
  const data = JSON.parse(queued.data);
  assert.equal(data.until ?? null, null, 'L4: under review');
  assert.equal(data.appealUrl, undefined, 'the queued email holds no link or token');
  assert.match(data.sanctionId, /^[0-9a-f-]{36}$/);
  await post(boss, '/admin/member-action-emails/member_suspended', { approved: false });
  const job = (await post(boss, '/senders/run', { cron: '* * * * *' })).body.jobs.find((j) => j.job === 'send-emails');
  assert.equal(job.status, 200);
  const hold = sent[sent.length - 1];
  assert.ok(hold.textContent.includes('is suspended while we review what happened'), 'L4 text');
  assert.ok(hold.textContent.includes("We'll let you know our decision within 7 days."), 'L4 last line');
  // The link in the sent email works once; the database holds only its hash.
  const sentLink = hold.textContent.match(/https?:\/\/\S+\/appeal\?s=([0-9a-f-]{36})&t=([0-9a-f]{48})/);
  assert.ok(sentLink, 'the sent email carries the appeal link');
  assert.equal(sentLink[1], data.sanctionId);
  const h = (await w.db.prepare('select appeal_token_hash as h from member_sanctions where id = ?1').bind(data.sanctionId).first()).h;
  assert.equal(h, await sha256Hex('sanction-appeal:' + sentLink[2]));
  assert.equal((await w.db.prepare('select data from email_outbox where profile_id = ?1 and template = ?2').bind(x.id, 'member_suspended').first()).data.includes(sentLink[2]), false, 'the token is not kept in the outbox');
  assert.equal((await w.call(`/sanctions/${sentLink[1]}/appeal-by-link`, { method: 'POST', body: { token: sentLink[2], message: 'Please review' } })).status, 200);
});

test('Delete: everything goes, R2 and the sign-up photo included; the card leaves Admin › Members; credits on another member’s project keep the name, no link, no id', async () => {
  const x = await person('member', 'Nora Vance');
  const owner = await person('member', 'Eli Brooks');
  const postId = crypto.randomUUID();
  const ownProject = crypto.randomUUID();
  const othersProject = crypto.randomUUID();
  const film = crypto.randomUUID();
  const conv = crypto.randomUUID();
  const card = crypto.randomUUID();
  const photoKey = `signup/${crypto.randomUUID()}.jpg`;
  await w.db.batch([
    w.db.prepare("insert into posts (id, author_id, visibility, body) values (?1, ?2, 'members', 'Mine')").bind(postId, x.id),
    w.db.prepare("insert into comments (id, post_id, author_id, body) values (?1, ?2, ?3, 'Also mine')").bind(crypto.randomUUID(), postId, x.id),
    w.db.prepare("insert into projects (id, kind, title, stage, summary, owner_id) values (?1, 'project', 'Nora Short', 'idea', 'Hers', ?2)").bind(ownProject, x.id),
    w.db.prepare("insert into projects (id, kind, title, stage, summary, owner_id) values (?1, 'project', 'Eli Feature', 'idea', 'His', ?2)").bind(othersProject, owner.id),
    w.db.prepare("insert into project_members (project_id, profile_id, role) values (?1, ?2, 'Editor')").bind(othersProject, x.id),
    w.db.prepare(`insert into films (id, kind, owner_id, title, logline, video_url, consent_rights, consent_people, status, film_people)
      values (?1, 'rough_cut', ?2, 'Paper Boats', 'Two sisters.', 'https://youtu.be/dQw4w9WgXcQ', 1, 1, 'listed', ?3)`)
      .bind(film, owner.id, JSON.stringify([{ role: 'Editor', name: 'Nora Vance', member_id: x.id }, { role: 'Director', name: 'Eli Brooks', member_id: owner.id }])),
    w.db.prepare("insert into conversations (id, pair_key) values (?1, 'ma-pair')").bind(conv),
    w.db.prepare("insert into direct_messages (conversation_id, sender_id, body) values (?1, ?2, 'hello')").bind(conv, x.id),
    w.db.prepare(`insert into onboarding_signups (id, email, first_name, last_name, role, role_other, country, state, city, why_joining, status, photo_key)
      values (?1, ?2, 'Nora', 'Vance', 'Editor', null, 'CA', null, 'Toronto', '[]', 'joined', ?3)`).bind(card, x.email, photoKey),
  ]);
  for (const key of [`pictures/profile/${x.id}/avatar/800/a.jpg`, `originals/pictures/profile/${x.id}/avatar/a.jpg`, `post-images/${x.id}/p.jpg`,
    `originals/post-images/${x.id}/p.jpg`, `pictures/project/${ownProject}/cover.jpg`, `pictures/profile/${owner.id}/avatar/800/keep.jpg`]) await media.put(key, 'x');
  await media.put(photoKey, 'x'); // sign-up photos live in MEDIA since main 37b2103
  assert.ok(mediaPrefixes(x.id).includes(`originals/pictures/profile/${x.id}/`));

  assert.equal((await post(boss, `/admin/members/${x.id}/delete`, { confirm_text: 'nope' })).status, 400, 'strong confirm');
  const del = await post(boss, `/admin/members/${x.id}/delete`, { confirm_text: 'nora vance' });
  assert.equal(del.status, 200);
  assert.equal(del.body.counts.files, 5);
  assert.equal(del.body.counts.card_photos, 1);
  for (const [sql, label] of [['select count(*) as n from posts where author_id = ?1', 'posts'], ['select count(*) as n from comments where author_id = ?1', 'comments'],
    ['select count(*) as n from projects where owner_id = ?1', 'own projects'], ['select count(*) as n from direct_messages where sender_id = ?1', 'DMs sent'],
    ['select count(*) as n from project_members where profile_id = ?1', 'team rows'], ['select count(*) as n from sessions where profile_id = ?1', 'sessions'],
    ['select count(*) as n from onboarding_signups where id = ?1', 'sign-up card']]) {
    assert.equal(await count(sql, label === 'sign-up card' ? card : x.id), 0, label);
  }
  assert.equal((await media.list({ prefix: `pictures/profile/${x.id}/` })).objects.length, 0);
  assert.equal((await media.list({ prefix: `pictures/profile/${owner.id}/` })).objects.length, 1, 'other members’ files stay');
  assert.equal(await media.get(photoKey), null, 'sign-up photo gone');
  const list = (await get(boss, '/admin/members')).body;
  assert.ok(!list.some((m) => m.id === x.id), 'the card leaves Admin › Members');
  // Gone from the community: the old handle, the directory and search find nothing; an old id resolves at most to the
  // shared "Deleted member" tombstone (kept for links in other people's threads), never the name.
  const seen = await visible(viewer, x);
  assert.deepEqual([seen['profile page'], seen.directory, seen.search], [false, false, false]);
  const byId = JSON.stringify((await post(viewer, '/members/by-ids', { ids: [x.id] })).body ?? []) + JSON.stringify((await get(viewer, `/profiles/${x.id}`)).body ?? {});
  assert.ok(!byId.includes('Nora') && !byId.includes(x.handle) && !byId.includes(x.email), 'nothing identifying by id');
  // Credits on another member's project: the name, plain text, nothing pointing to the deleted account.
  const team = (await get(owner, `/projects/${othersProject}/team`)).body.team;
  const credit = team.find((t) => t.name === 'Nora Vance');
  assert.deepEqual(credit, { role: 'Editor', joined_at: credit.joined_at, member: null, name: 'Nora Vance' });
  assert.ok(!JSON.stringify(team).includes(x.id), 'no reference to the old profile id');
  assert.ok(!JSON.stringify(team).includes(x.handle), 'no link');
  const people = JSON.parse((await w.db.prepare('select film_people from films where id = ?1').bind(film).first()).film_people);
  assert.deepEqual(people[0], { role: 'Editor', name: 'Nora Vance', member_id: null });
  assert.equal(people[1].member_id, owner.id);
  const line = (await audits(ACTIVITY.removed, x.id))[0];
  assert.ok(!line.detail.includes('Nora'), 'ids and counts only');
  assert.equal(JSON.parse(line.detail).credits_kept, 1);
});
