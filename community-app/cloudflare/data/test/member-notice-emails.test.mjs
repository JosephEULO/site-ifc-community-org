// member_notice_emails (NOTICE-001, migrations/0079_member_notice_emails.sql): one email to a member who is away when
// someone reaches out. Off to start; grouped and spaced out; never across a block, never about an AI guide, never a
// message's words; the member can stop it. Made-up people only, and Brevo is a fake answered inside the test.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { newAccountStatements } from '../src/auth/accounts.js';
import { noticeRoom, runEmailOutbox, runScheduled } from '../src/modules/senders.js';
import { nyDay } from '../src/email.js';
import { isDue, runNoticeEmails, renderNoticeEmail, NOTICE_TEMPLATE, ROOM_KEPT, WAIT_MS, HELD_MS, GAP_MS } from '../src/modules/noticeEmails.js';
import { NOTICE_WORDS } from '../src/modules/noticeEmailWords.js';
import { SITE_LANGS } from '../src/words/index.js';

const SITE = 'https://ifc-staging.pages.dev';
const API = 'https://api-staging.example.test';
const KEYS = { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789', APP_ORIGIN: SITE, PUBLIC_URL: API,
  BREVO_API_KEY: 'xkeysib-test', BREVO_SENDER_EMAIL: 'support@example.test', UPDATES_SENDER_EMAIL: 'hello@example.test' };
const MIN = 60e3; const HOUR = 60 * MIN; const DAY = 24 * HOUR;

let w; let mails = []; let realFetch;
const env = (more = {}) => ({ DB: w.db, ...KEYS, ...more });
/** A presence that says these members have the site open. */
const here = (...ids) => ({ PRESENCE: { idFromName: () => 'x', get: () => ({ fetch: async () => Response.json(ids) }) } });

before(async () => {
  w = await startWorker({ bindings: KEYS, durableObjects: { PRESENCE: 'PresenceRoom' }, outbound: async () => new Response('{}', { status: 404 }) });
  // The senders run in this process: their call to Brevo is caught here.
  realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const u = String(url?.url ?? url);
    if (!u.startsWith('https://api.brevo.com/')) return realFetch(url, init);
    mails.push(JSON.parse(init.body));
    return Response.json({ messageId: `<m-${mails.length}@brevo>` }, { status: 201 });
  };
});
after(async () => { globalThis.fetch = realFetch; await w?.mf.dispose(); });

const turn = (id, on, at = new Date(Date.now() - 30 * DAY).toISOString()) => w.db.prepare('insert or replace into community_modules (id, enabled, updated_at) values (?1, ?2, ?3)').bind(id, on ? 1 : 0, at).run();
const set = (m, col, v) => w.db.prepare(`update account_settings set ${col} = ?2 where profile_id = ?1`).bind(m.id, v).run();
const mark = (m, col, v) => w.db.prepare(`update profiles set ${col} = ?2 where id = ?1`).bind(m.id, v).run();
let n = 0;
async function join(name) {
  n += 1;
  const id = crypto.randomUUID(); const token = `notice${n}` + 'n'.repeat(40);
  await w.db.batch([...(await newAccountStatements({ DB: w.db }, id, `notice${n}@example.test`, name)),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + DAY).toISOString())]);
  return { id, token, email: `notice${n}@example.test` };
}
const post = (who, path, body) => w.call(path, { method: 'POST', token: who.token, body });
const say = async (from, to, body = 'SECRET-WORDS come see the dailies') => { const r = await post(from, '/messages/send', { member: to.id, body }); assert.equal(r.status, 200, r.text); return r.body; };
const write = async (who, body = 'My first short is finished') => { const r = await post(who, '/posts', { body, audience: 'members' }); assert.equal(r.status, 200, r.text); return r.body.id; };
const comment = async (who, id, body = 'SECRET-COMMENT so good') => { const r = await post(who, `/posts/${id}/comments`, { body }); assert.equal(r.status, 200, r.text); return r.body.id; };
const like = async (who, id) => { const r = await post(who, `/posts/${id}/react`, { kind: 'heart' }); assert.equal(r.status, 200, r.text); };
const at = (ms) => new Date(Date.now() + ms);
const queue = async (when = at(20 * MIN), more = {}, opts) => (await runNoticeEmails(env(more), when, opts)).body;
const waiting = async (m) => (await w.db.prepare("select * from email_outbox where template = ?1 and profile_id = ?2 order by id").bind(NOTICE_TEMPLATE, m.id).all()).results;
/** Everything so far moves ten seconds back, in the same order: news younger than five seconds waits for the next look. */
const settle = () => w.db.batch([['direct_messages', 'created_at'], ['conversations', 'last_message_at'], ['conversation_members', 'last_read_at'], ['notifications', 'created_at'], ['notifications', 'read_at'],
  ['comment_reactions', 'created_at'], ['member_notice_emails', 'created_at'], ['member_notice_emails', 'through_at']]
  .map(([t, c]) => w.db.prepare(`update ${t} set ${c} = strftime('%Y-%m-%dT%H:%M:%fZ', ${c}, '-10 seconds') where ${c} is not null`)));
const send = async (more = {}) => { mails = []; await settle(); await runEmailOutbox(env(more)); return mails; };
/** Moves what was already sent into the past, so the next email is free to go. */
const later = (ms) => w.db.prepare("update member_notice_emails set created_at = strftime('%Y-%m-%dT%H:%M:%fZ', created_at, ?1)").bind(`-${ms / 1000} seconds`).run();

let maya; let sam; let lee;
beforeEach(async () => {
  mails = [];
  for (const t of ['email_outbox', 'member_notice_emails', 'member_notice_unsubscribes', 'notifications', 'direct_messages', 'conversations', 'comment_reactions', 'reactions', 'comments', 'posts', 'connections', 'member_blocks', 'newsletter_daily']) await w.db.prepare(`delete from ${t}`).run();
  await Promise.all(['member_notice_emails', 'messages', 'connections', 'comment_reactions', 'email_template_v2'].map((id) => turn(id, true)));
  maya = await join('Maya Lopez'); sam = await join('Sam Ortiz'); lee = await join('Lee Park');
  for (const m of [maya, sam, lee]) await set(m, 'who_can_message', 'everyone');
});

test('the migration seeds the switch off, and off or missing means nothing is queued', async () => {
  const fresh = await startWorker({ bindings: KEYS });
  try { assert.equal((await fresh.db.prepare("select enabled from community_modules where id = 'member_notice_emails'").first()).enabled, 0); } finally { await fresh.mf.dispose(); }
  await say(sam, maya);
  await turn('member_notice_emails', false);
  assert.match((await queue()).skipped, /switched off/);
  await w.db.prepare("delete from community_modules where id = 'member_notice_emails'").run();
  assert.match((await queue()).skipped, /switched off/);
  assert.equal((await waiting(maya)).length, 0);
});

test('a message: one email after 15 minutes, who and where, never the words', async () => {
  const conv = await say(sam, maya);
  await say(sam, maya, 'SECRET-WORDS again');
  assert.equal((await queue(at(10 * MIN))).queued, 0, 'too soon');
  assert.equal((await queue()).queued, 1);
  assert.equal((await queue()).queued, 0, 'one is already waiting');
  const [mail, ...rest] = await send();
  assert.equal(rest.length, 0);
  assert.equal(mail.subject, 'Sam Ortiz sent you a message');
  assert.equal(mail.to[0].email, maya.email);
  assert.equal(mail.sender.email, 'hello@example.test');
  for (const part of [mail.htmlContent, mail.textContent]) {
    assert.ok(part.includes(`${SITE}/messages/${conv}`)); assert.ok(part.includes('Maya'));
    assert.ok(!JSON.stringify(part).includes('SECRET-WORDS'));
    assert.ok(part.includes('/unsubscribe/notices?token=')); assert.ok(part.includes('/settings#notifications'));
  }
  assert.match(mail.headers['List-Unsubscribe'], new RegExp(`^<${API}/notices/one-click\\?token=[a-f0-9]{64}>, <${SITE}/unsubscribe/notices\\?token=`));
  assert.equal(mail.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
  assert.ok(!JSON.stringify((await waiting(maya))[0]).includes('SECRET'), 'nor in the outbox');
  assert.equal((await waiting(sam)).length, 0, 'the sender gets none');
});

test('a burst is one email: people grouped, a person waiting first, likes last', async () => {
  const id = await write(maya);
  await like(lee, id); await like(sam, id);
  await comment(sam, id); await comment(lee, id);
  assert.equal((await post(lee, '/connections/request', { member: maya.id })).status, 200);
  await say(sam, maya);
  assert.equal((await queue()).queued, 1);
  const [mail, ...rest] = await send();
  assert.equal(rest.length, 0);
  assert.equal(mail.subject, 'Sam Ortiz and Lee Park reached out to you');
  const lines = mail.textContent.split('\n').filter((l) => l.startsWith('• '));
  assert.deepEqual(lines, ['• Sam Ortiz sent you a message', '• Lee Park would like to connect with you', '• Sam Ortiz and Lee Park commented on your post', '• Lee Park and Sam Ortiz liked your post']);
  assert.ok(!mail.htmlContent.includes('SECRET-COMMENT'));
  assert.ok(mail.htmlContent.includes(`${SITE}/notifications`));
});

test('four hours apart, three a day, and nothing told twice', async () => {
  await say(sam, maya);
  await queue(); await send();
  await later(GAP_MS + MIN);
  assert.equal((await queue()).queued, 0, 'Sam’s message was told already, though it is still unread');
  await say(lee, maya);
  assert.equal((await queue()).queued, 1);
  assert.equal((await send())[0].subject, 'Lee Park sent you a message', 'only what is new');
  await comment(sam, await write(maya));
  assert.equal((await queue()).queued, 0, 'less than four hours since the last');
  await later(GAP_MS + MIN);
  assert.equal((await queue()).queued, 1); await send();
  await later(GAP_MS + MIN);
  await comment(lee, await write(maya, 'Another one'));
  assert.equal((await queue()).queued, 0, 'three in a day is the most');
  await later(DAY);
  assert.equal((await queue()).queued, 1);
});

test('never while they have the site open, unless it has sat unseen for three hours', async () => {
  await say(sam, maya);
  assert.equal((await queue(at(20 * MIN), here(maya.id))).queued, 0);
  assert.equal((await queue(at(HELD_MS + MIN), here(maya.id))).queued, 1);
  await w.db.prepare('delete from email_outbox').run(); await w.db.prepare('delete from member_notice_emails').run();
  assert.equal((await queue(at(20 * MIN), here(sam.id))).queued, 1, 'somebody else being here changes nothing');
  await w.db.prepare('delete from email_outbox').run(); await w.db.prepare('delete from member_notice_emails').run();
  const down = { PRESENCE: { idFromName: () => 'x', get: () => ({ fetch: async () => { throw new Error('down'); } }) } };
  assert.equal((await queue(at(20 * MIN), down)).queued, 1, 'presence down: unseen for 15 minutes is away');
});

test('somebody who opens the site while the email waits gets none, and gets the news once they have left', async () => {
  await say(sam, maya);
  assert.equal((await queue()).queued, 1);
  assert.equal((await send(here(maya.id))).length, 0, 'they are here now');
  assert.equal((await waiting(maya))[0].status, 'cancelled');
  assert.equal((await queue(at(30 * MIN), here(maya.id))).queued, 0, 'still here');
  assert.equal((await queue(at(40 * MIN))).queued, 1, 'left without reading it: no four hours’ wait for an email never sent');
  assert.equal((await send(here(sam.id))).length, 1, 'somebody else being here changes nothing');
  // A tab left open all day: unseen for three hours is told, as when it is queued.
  await say(maya, lee);
  await w.db.prepare('update direct_messages set created_at = ?2 where sender_id = ?1').bind(maya.id, at(-HELD_MS - MIN).toISOString()).run();
  assert.equal((await queue(at(0), here(lee.id))).queued, 1);
  assert.equal((await send(here(lee.id))).length, 1);
});

test('the presence object says who is here to this Worker only', async () => {
  const open = await w.mf.dispatchFetch('https://data.local/presence', { headers: { Upgrade: 'websocket', Origin: SITE, 'Sec-WebSocket-Protocol': `ifc-presence, ${maya.token}` } });
  assert.equal(open.status, 101); open.webSocket.accept();
  const ns = await w.mf.getDurableObjectNamespace('PRESENCE');
  const res = await ns.get(ns.idFromName('online')).fetch('https://presence/here', { method: 'POST' });
  assert.deepEqual(await res.json(), [maya.id], 'even though the page never asked to be shown');
  assert.notEqual((await w.call('/presence/here', { method: 'POST' })).status, 200, 'nobody outside can ask');
  open.webSocket.close(1000, 'bye');
});

test('who never gets one, and who one is never about', async () => {
  const cases = {
    'the member turned them off': () => set(maya, 'email_notices', 'off'),
    'message notifications off': () => set(maya, 'notify_messages', 0),
    'the member is an AI account': () => mark(maya, 'is_ai', 1),
    'the member is a demo account': () => mark(maya, 'is_demo', 1),
    'the member is hibernated or suspended': () => mark(maya, 'trashed_at', new Date().toISOString()),
    'the sender is an AI guide': () => mark(sam, 'is_ai', 1),
    'the sender was suspended': () => mark(sam, 'trashed_at', new Date().toISOString()),
    'the sender is gone': () => mark(sam, 'deleted_at', new Date().toISOString()),
    'the member blocked the sender': () => w.db.prepare('insert into member_blocks (blocker_id, blocked_id) values (?1, ?2)').bind(maya.id, sam.id).run(),
    'the sender blocked the member': () => w.db.prepare('insert into member_blocks (blocker_id, blocked_id) values (?1, ?2)').bind(sam.id, maya.id).run(),
    'the message was taken back': () => w.db.prepare('update direct_messages set hidden_at = ?1').bind(new Date().toISOString()).run(),
    'Messages is off': () => turn('messages', false),
  };
  await say(sam, maya);
  for (const [why, change] of Object.entries(cases)) {
    await change();
    assert.equal((await queue()).queued, 0, why);
    for (const m of [maya, sam]) for (const c of ['is_ai', 'is_demo']) await mark(m, c, 0);
    for (const m of [maya, sam]) for (const c of ['trashed_at', 'deleted_at']) await mark(m, c, null);
    await w.db.batch([w.db.prepare('delete from member_blocks'), w.db.prepare('update direct_messages set hidden_at = null'), w.db.prepare("update account_settings set email_notices = 'all', notify_messages = 1")]);
    await turn('messages', true);
  }
  assert.equal((await queue()).queued, 1, 'and with nothing in the way it goes');
});

test('comments: only on a post and a comment still there; a withdrawn request says nothing', async () => {
  const id = await write(maya); const c = await comment(sam, id);
  for (const [table, row] of [['comments', c], ['posts', id]]) {
    for (const col of ['hidden_at', 'trashed_at']) {
      await w.db.prepare(`update ${table} set ${col} = ?2 where id = ?1`).bind(row, new Date().toISOString()).run();
      assert.equal((await queue()).queued, 0, `${table} ${col}`);
      await w.db.prepare(`update ${table} set ${col} = null where id = ?1`).bind(row).run();
    }
  }
  await w.db.prepare('delete from notifications').run();
  await post(lee, '/connections/request', { member: maya.id });
  await w.db.prepare("update connections set status = 'declined'").run();
  assert.equal((await queue()).queued, 0);
});

test('checked again in the minute it is sent: read since, blocked since or switched off since cancels it', async () => {
  const changes = {
    read: async (conv) => post(maya, `/conversations/${conv}/read`, {}),
    blocked: async () => w.db.prepare('insert into member_blocks (blocker_id, blocked_id) values (?1, ?2)').bind(maya.id, sam.id).run(),
    off: async () => set(maya, 'email_notices', 'off'),
    switch: async () => turn('member_notice_emails', false),
  };
  for (const [name, change] of Object.entries(changes)) {
    const conv = await say(sam, maya);
    assert.equal((await queue()).queued, 1, name);
    await change(conv);
    assert.equal((await send()).length, 0, name);
    assert.equal((await waiting(maya)).at(-1).status, 'cancelled', name);
    assert.equal(await w.db.prepare('select 1 from member_notice_emails').first(), null, `${name}: the next news doesn’t wait four hours for it`);
    await w.db.batch(['member_blocks', 'email_outbox', 'notifications', 'direct_messages'].map((t) => w.db.prepare(`delete from ${t}`)));
    await set(maya, 'email_notices', 'all'); await turn('member_notice_emails', true);
  }
});

test('likes alone: once a day at most, on posts and on comments, and not for those who want none', async () => {
  const id = await write(maya, 'A still from the shoot'); await like(sam, id);
  assert.equal((await queue(at(20 * MIN))).queued, 0, 'a like can wait');
  await set(maya, 'email_notices', 'no_likes');
  assert.equal((await queue(at(3 * HOUR))).queued, 0);
  await set(maya, 'email_notices', 'all');
  assert.equal((await queue(at(3 * HOUR))).queued, 1);
  const [mail] = await send();
  assert.equal(mail.subject, 'Sam Ortiz liked your post');
  assert.ok(mail.textContent.includes('Your post: “A still from the shoot”'), 'their own words may be there');
  await later(GAP_MS + MIN);
  const c = await comment(maya, await write(sam));
  await w.db.prepare('delete from notifications').run(); // Sam's own news, not under test here
  await w.db.prepare("update community_modules set enabled = 1 where id = 'comment_reactions'").run();
  assert.equal((await post(lee, `/comments/${c}/react`, { kind: 'heart' })).status, 200);
  assert.equal((await queue(at(3 * HOUR))).queued, 0, 'an email went today');
  await later(DAY);
  await w.db.prepare("update member_notice_emails set through_at = ?1").bind(new Date(Date.now() - DAY).toISOString()).run();
  assert.equal((await queue(at(3 * HOUR))).queued, 1);
  assert.equal((await send())[0].subject, 'Lee Park liked your comment');
});

test('nothing from before the switch was turned on, or older than three days', async () => {
  await say(sam, maya);
  await turn('member_notice_emails', true, at(MIN).toISOString());
  assert.equal((await queue()).queued, 0);
  await turn('member_notice_emails', true);
  assert.equal((await queue(at(4 * DAY))).queued, 0);
});

test('somebody writing again: told though an old message was never opened, and at most once a day', async () => {
  // Never opened, from long before: chat.js makes no notification for the next one.
  await say(sam, maya);
  await w.db.batch([w.db.prepare('update direct_messages set created_at = ?1').bind(at(-10 * DAY).toISOString()), w.db.prepare('delete from notifications')]);
  await say(sam, maya, 'SECRET-WORDS are you around?');
  assert.equal((await w.db.prepare("select count(*) as n from notifications where kind = 'message'").first()).n, 0, 'the site itself made none');
  assert.equal((await queue()).queued, 1);
  assert.equal((await send())[0].subject, 'Sam Ortiz sent you a message');
  // Told and still unread: the next words ride along or wait a day.
  await later(GAP_MS + MIN);
  await say(sam, maya, 'SECRET-WORDS hello?');
  assert.equal((await queue(at(3 * HOUR))).queued, 0, 'the same person again, the same day');
  await say(lee, maya);
  assert.equal((await queue()).queued, 1);
  assert.equal((await send())[0].subject, 'Sam Ortiz and Lee Park reached out to you', 'rides along');
  await say(sam, maya, 'SECRET-WORDS last try');
  await later(DAY);
  assert.equal((await queue(at(3 * HOUR))).queued, 1, 'a day later it is news again');
});

test('a first message is not a repeat because of older ones never told, and what they put away is not news', async () => {
  await say(sam, maya);
  await turn('member_notice_emails', true, at(MIN).toISOString()); // Sam wrote before the switch was on
  await w.db.prepare("insert into member_notice_emails (id, profile_id, through_id, through_at, created_at) values ('lee', ?1, 0, ?2, ?3)").bind(maya.id, at(2 * MIN).toISOString(), at(-5 * HOUR).toISOString()).run();
  const conv = await say(sam, maya, 'SECRET-WORDS again');
  await w.db.batch([w.db.prepare("update direct_messages set created_at = ?1 where body like '%again'").bind(at(5 * MIN).toISOString()), w.db.prepare('update conversations set last_message_at = ?1').bind(at(5 * MIN).toISOString())]);
  assert.equal((await queue(at(30 * MIN))).queued, 1);

  await w.db.batch(['email_outbox', 'member_notice_emails', 'direct_messages', 'notifications'].map((t) => w.db.prepare(`delete from ${t}`)));
  await turn('member_notice_emails', true);
  await say(sam, maya);
  const quiet = async (why, on, undo) => { await on(); assert.equal((await queue()).queued, 0, why); await undo(); };
  const sql = (q, ...b) => () => w.db.prepare(q).bind(...b).run();
  await quiet('marked read in the bell', sql('update notifications set read_at = ?1', at(MIN).toISOString()), sql('update notifications set read_at = null'));
  await quiet('conversation archived', sql('update conversation_members set hidden_at = ?1 where profile_id = ?2', at(0).toISOString(), maya.id), sql('update conversation_members set hidden_at = null'));
  const id = (await w.db.prepare('select id from direct_messages where conversation_id = ?1').bind(conv).first()).id;
  await quiet('deleted for them', sql('insert into direct_message_hides (message_id, profile_id) values (?1, ?2)', id, maya.id), sql('delete from direct_message_hides'));
  assert.equal((await queue()).queued, 1);
});

test('the room left today counts sign-in codes, the newsletter and what is waiting', async () => {
  const day = nyDay();
  await w.db.prepare('delete from email_send_counts').run();
  await w.db.batch([w.db.prepare("insert into email_send_counts (day, provider, outcome, n) values (?1, 'brevo', 'sent', 100)").bind(day),
    w.db.prepare('insert into newsletter_daily (day, sent) values (?1, 100)').bind(day)]);
  assert.equal(await noticeRoom(env()), 100);
  await say(sam, maya); await queue();
  assert.equal(await noticeRoom(env()), 99);
  await w.db.prepare('delete from email_send_counts').run();
});

test('a like taken back gives its number to the next notification, which is still told', async () => {
  const id = await write(maya); await comment(sam, id);
  await queue(); await send();
  const top = (await w.db.prepare('select max(id) as id from notifications').first()).id;
  await w.db.prepare('delete from notifications where id = ?1').bind(top).run();
  await later(GAP_MS + MIN);
  await comment(lee, id);
  assert.equal((await w.db.prepare('select max(id) as id from notifications').first()).id, top, 'the same number again');
  assert.equal((await queue()).queued, 1);
  assert.equal((await send())[0].subject, 'Lee Park commented on your post');
});

test('the hours to the next one count from the sending, and one that can’t be made holds nothing up', async () => {
  await say(sam, maya); await queue();
  await w.db.prepare('update member_notice_emails set created_at = ?1').bind(at(-5 * HOUR).toISOString()).run(); // it waited five hours
  await send();
  await comment(lee, await write(maya));
  assert.equal((await queue()).queued, 0);
  await w.db.batch(['email_outbox', 'member_notice_emails'].map((t) => w.db.prepare(`delete from ${t}`)));
  await queue();
  await w.db.prepare("insert into email_outbox (template, profile_id, data, created_at) values ('lab_received', ?1, '{}', ?2)").bind(lee.id, new Date().toISOString()).run();
  await w.db.prepare('alter table member_notice_unsubscribes rename to gone').run();
  try { assert.equal((await send()).filter((m) => m.to[0].email === lee.email).length, 1, 'the next email still goes'); }
  finally { await w.db.prepare('alter table gone rename to member_notice_unsubscribes').run(); }
  assert.equal((await waiting(maya)).at(-1).status, 'failed');
  assert.equal((await queue()).queued, 0, 'not again every ten minutes');
  await later(GAP_MS + MIN);
  assert.equal((await queue()).queued, 1, 'its news is still news');
});

test('film feedback taken down since says nothing', async () => {
  const film = crypto.randomUUID();
  const cols = (await w.db.prepare('pragma table_info(films)').all()).results.filter((c) => c.notnull && c.dflt_value === null && !['id', 'owner_id'].includes(c.name));
  await w.db.prepare(`insert into films (id, owner_id${cols.map((c) => `, ${c.name}`).join('')}) values (?1, ?2${cols.map((c) => (/int/i.test(c.type) ? ', 1' : c.name === 'kind' ? ", 'film'" : ", 'x'")).join('')})`).bind(film, maya.id).run();
  await w.db.batch([
    w.db.prepare("insert into film_feedback (id, film_id, author_id, body, created_at) values ('f1', ?1, ?2, 'SECRET-COMMENT', ?3)").bind(film, sam.id, new Date().toISOString()),
    w.db.prepare("insert into notifications (profile_id, kind, actor_id, link, created_at) values (?1, 'film_feedback', ?2, ?3, ?4)").bind(maya.id, sam.id, `/screening/${film}`, new Date().toISOString())]);
  await w.db.prepare("update film_feedback set hidden_at = 'x'").run();
  assert.equal((await queue()).queued, 0);
  await w.db.prepare('update film_feedback set hidden_at = null').run();
  assert.equal((await queue()).queued, 1);
  // A private note on a rough cut makes the same notification and is kept in insight_notes.
  await w.db.batch(['email_outbox', 'member_notice_emails', 'film_feedback'].map((t) => w.db.prepare(`delete from ${t}`)));
  assert.equal((await queue()).queued, 0);
  await w.db.batch([w.db.prepare("insert into film_versions (id, film_id, label, video_url) values ('v1', ?1, 'Cut 1', 'x')").bind(film),
    w.db.prepare("insert into insight_configs (id, film_id, revision, categories) values ('c1', ?1, 1, '[]')").bind(film),
    w.db.prepare("insert into insight_notes (film_id, version_id, config_id, viewer_id, category_key, sentiment, body) values (?1, 'v1', 'c1', ?2, 'x', 'x', 'SECRET-COMMENT')").bind(film, sam.id)]);
  assert.equal((await queue()).queued, 1);
});

test('room is kept for sign-in codes', async () => {
  await say(sam, maya);
  assert.match((await queue(at(20 * MIN), {}, { room: ROOM_KEPT })).waiting, /sign-in codes/);
  assert.equal((await queue(at(20 * MIN), {}, { room: ROOM_KEPT + 1 })).queued, 1);
});

test('the link in the email: opening it changes nothing, the button stops them, in both forms', async () => {
  const tokenOf = async () => { await say(sam, maya); await queue(); const [m] = await send(); return /token=([a-f0-9]{64})/.exec(m.headers['List-Unsubscribe'])[1]; };
  const choice = async () => (await w.db.prepare('select email_notices as v from account_settings where profile_id = ?1').bind(maya.id).first()).v;
  const first = await tokenOf();
  assert.equal(await w.db.prepare('select 1 from member_notice_unsubscribes where token_hash = ?1').bind(first).first(), null, 'only its hash is kept');
  const visit = await w.call(`/notices/one-click?token=${first}`);
  assert.equal(visit.status, 303); assert.equal(visit.headers.get('location'), `${SITE}/unsubscribe/notices?token=${first}`);
  assert.equal(await choice(), 'all');
  assert.equal((await w.call('/notices/unsubscribe', { method: 'POST', body: { token: 'f'.repeat(64) } })).body, false);
  await turn('member_notice_emails', false); // a link already sent works whatever the switch says
  assert.equal((await w.call('/notices/unsubscribe', { method: 'POST', body: { token: first } })).body, true);
  assert.equal(await choice(), 'off');
  await turn('member_notice_emails', true); await set(maya, 'email_notices', 'all');
  assert.equal((await w.call(`/notices/one-click?token=${first}`, { method: 'POST' })).status, 200);
  assert.equal(await choice(), 'off');
  assert.equal((await w.call('/notices/one-click?token=nope', { method: 'POST' })).status, 400);
});

test('Settings: the choice is saved only while the switch is on, and only a real one', async () => {
  const save = (v) => w.call('/settings', { method: 'PUT', token: maya.token, body: { theme: 'dark', email_notices: v } });
  assert.equal((await save('no_likes')).body.email_notices, 'no_likes');
  assert.equal((await save('sometimes')).status, 400);
  await turn('member_notice_emails', false);
  assert.equal((await save('off')).body.email_notices, 'no_likes');
});

test('the ten-minute job runs it', async () => {
  await say(sam, maya);
  await w.db.prepare('update direct_messages set created_at = ?1').bind(at(-HOUR).toISOString()).run();
  await w.db.prepare('update conversations set last_message_at = ?1').bind(at(-HOUR).toISOString()).run();
  assert.equal((await runScheduled(env(), '*/10 * * * *')).find((j) => j.job === 'notice-emails').status, 200);
  assert.equal((await waiting(maya)).length, 1);
});

test('isDue: the timing on its own', () => {
  const now = new Date('2027-01-10T12:00:00.000Z');
  const row = (kind, ms) => ({ kind, created_at: new Date(now - ms).toISOString() });
  const sent = (ms) => new Date(now - ms).toISOString();
  assert.equal(isDue([], { at: now }), false);
  assert.equal(isDue([row('message', WAIT_MS - 1)], { at: now }), false);
  assert.equal(isDue([row('message', WAIT_MS)], { at: now }), true);
  assert.equal(isDue([row('message', WAIT_MS)], { at: now, sentAt: [sent(GAP_MS - 1)] }), false);
  assert.equal(isDue([row('message', WAIT_MS)], { at: now, sentAt: [sent(GAP_MS)] }), true);
  assert.equal(isDue([row('reaction', 3 * HOUR)], { at: now, sentAt: [sent(GAP_MS)] }), false);
  assert.equal(isDue([row('reaction', 3 * HOUR)], { at: now }), true);
});

test('the words: every kind in every language, both looks, and a name can’t break the email', () => {
  const kinds = Object.keys(NOTICE_WORDS.en.line);
  const shape = (o) => Object.entries(o).map(([k, v]) => (v && typeof v === 'object' ? [k, shape(v)] : [k, typeof v]));
  for (const lang of SITE_LANGS) {
    assert.deepEqual(shape(NOTICE_WORDS[lang]), shape(NOTICE_WORDS.en), lang);
    for (const v2 of [true, false]) {
      for (const kind of kinds) {
        const mail = renderNoticeEmail({ lang, firstName: 'Maya', groups: [{ kind, path: '/posts/p1', excerpt: 'My cut', people: [{ id: 'a', name: 'Sam' }, { id: 'b', name: 'Lee' }] }], unsubscribeUrl: `${SITE}/unsubscribe/notices?token=t` }, { siteUrl: SITE, v2 });
        assert.ok(mail.subject.includes('Sam') && !/undefined|\[object|\*/.test(mail.subject + mail.text), `${lang} ${kind}`);
        assert.ok(mail.html.includes(`${SITE}/posts/p1`) && mail.html.includes('/unsubscribe/notices?token=t'));
        assert.equal(/\b(price|plan|\$\d)/i.test(mail.text), false);
      }
    }
  }
});

test('a member’s name is only ever text', async () => {
  await mark(sam, 'display_name', '*Sam* <b>x</b> https://bad.example/a\r\nBcc: z');
  await say(sam, maya); await queue();
  const [mail] = await send();
  assert.ok(!/bad\.example|[\r\n<*]/.test(mail.subject), mail.subject);
  assert.ok(!mail.htmlContent.includes('<b>x</b>') && !mail.htmlContent.includes('bad.example'));
  // Marks inside an address, a hidden character, a bare address and one with full-width letters: none may become a link.
  for (const name of ['ht*tps://evil.example/login', 'ht\u200btps://evil.example/login', 'htt\u00adps://evil.example', 'evil.example/login', 'Win at evil.example', 'www.e*vil.example', 'a@evil.example', 'ｈｔｔｐｓ://evil.example/a', 'evil。example', 'evil.[[e](x)](y)xample', 'evil.\ufe0fexample', 'evil.\u0301example']) {
    await w.db.batch(['email_outbox', 'member_notice_emails'].map((t) => w.db.prepare(`delete from ${t}`)));
    await mark(sam, 'display_name', name); await queue();
    const [m] = await send();
    for (const part of [m.subject, m.htmlContent, m.textContent]) assert.ok(!/evil[.。]example|\/\/evil/.test(part), `${name}: ${m.subject}`);
  }
  await w.db.batch(['email_outbox', 'member_notice_emails'].map((t) => w.db.prepare(`delete from ${t}`)));
  await mark(sam, 'display_name', 'evil.भारत'); await queue();
  assert.ok(!(await send())[0].subject.includes('evil.भ'));
  await w.db.batch(['email_outbox', 'member_notice_emails'].map((t) => w.db.prepare(`delete from ${t}`)));
  await mark(sam, 'display_name', 'J.R. Ortiz-O’Neil Jr. (they/them)'); await queue();
  assert.equal((await send())[0].subject, 'J.R. Ortiz-O’Neil Jr. (they/them) sent you a message', 'a real name stays as it is');
});
