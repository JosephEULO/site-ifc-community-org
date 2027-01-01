// Piece 4 on the data service: direct messages, blocking, the Lounge chat and chat reports. Each test names the
// Supabase function or row rule it checks against.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';

let w;
let n = 0;
const LOUNGE = '33333333-3333-4333-8333-000000000001';
const CREW = '33333333-3333-4333-8333-000000000002';

async function person({ name = 'Test Person', handle, role = 'member', extra = {}, settings = {} } = {}) {
  const id = crypto.randomUUID();
  const token = 'tok' + String(++n).padStart(4, '0') + 'c'.repeat(40);
  handle ??= 'ch' + n;
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, ?5, ?6)').bind(id, `${handle}@example.test`, name, handle, role, ''),
    w.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  for (const [k, v] of Object.entries(extra)) await w.db.prepare(`update profiles set ${k} = ?2 where id = ?1`).bind(id, v).run();
  for (const [k, v] of Object.entries(settings)) await w.db.prepare(`update account_settings set ${k} = ?2 where profile_id = ?1`).bind(id, v).run();
  return { id, token, handle };
}
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who.token, body });
const get = (who, path) => w.call(path, { token: who?.token });
const join = (space, ...people) => w.db.batch(people.map((p) => w.db.prepare('insert into space_members (space_id, profile_id) values (?1, ?2)').bind(space, p.id)));
const setModule = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?1, ?2)').bind(id, on ? 1 : 0).run();

let mod; let ana; let ben; let cy;

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  await w.db.batch([
    w.db.prepare("insert into spaces (id, slug, name, visibility, kind, created_at) values (?1, 'lounge', 'The Lounge', 'members', 'lounge', '2026-01-01')").bind(LOUNGE),
    w.db.prepare("insert into spaces (id, slug, name, visibility, kind, created_at) values (?1, 'crew', 'Crew Room', 'members', 'group', '2026-01-02')").bind(CREW),
  ]);
  mod = await person({ name: 'Mo Moderator', handle: 'momod', role: 'moderator' });
  ana = await person({ name: 'Ana Reyes', handle: 'anareyes' });
  ben = await person({ name: 'Ben Ito', handle: 'benito' });
  cy = await person({ name: 'Cy Ward', handle: 'cyward' });
  await join(LOUNGE, ana, ben, cy);
  await join(CREW, ana, ben);
});
after(() => w?.mf.dispose());

test('who can message whom (can_message, can_message_member)', async () => {
  assert.equal((await get(ana, `/messages/can/${ben.id}`)).body, true, 'they share a Space that is not the Lounge');
  assert.equal((await get(ana, `/messages/can/${cy.id}`)).body, false, 'the Lounge alone doesn’t count');
  assert.equal((await get(ana, `/messages/can/${ana.id}`)).body, false, 'not yourself');
  await w.db.prepare("update account_settings set who_can_message = 'everyone' where profile_id = ?1").bind(cy.id).run();
  assert.equal((await get(ana, `/messages/can/${cy.id}`)).body, true);
  await w.db.prepare("update account_settings set who_can_message = 'nobody' where profile_id = ?1").bind(ben.id).run();
  assert.equal((await get(ana, `/messages/can/${ben.id}`)).body, false);
  await w.db.prepare("update account_settings set who_can_message = 'shared' where profile_id = ?1").bind(ben.id).run();
  const guide = await person({ name: 'Guide', handle: 'guidebot', extra: { is_ai: 1 }, settings: { who_can_message: 'everyone' } });
  assert.equal((await get(ana, `/messages/can/${guide.id}`)).body, false, 'never an AI account');
});

test('sending, the conversation list, unread counts and one notice per unread stretch (send_direct_message, my_conversations)', async () => {
  for (const [body, words] of [['', 'Write a message first.'], ['x'.repeat(2001), 'Keep a message to 2,000 characters.']]) {
    assert.deepEqual((await post(ana, '/messages/send', { member: ben.id, body })).body.errors, [words]);
  }
  assert.deepEqual((await post(ana, '/messages/send', { member: ana.id, body: 'hi' })).body.errors, ["You can't message yourself."]);
  const outsider = await person({ name: 'Out Sider', handle: 'outsider' });
  assert.deepEqual((await post(ana, '/messages/send', { member: outsider.id, body: 'hi' })).body.errors, ["This member isn't taking messages from you."]);

  const first = await post(ana, '/messages/send', { member: ben.id, body: '  Coffee before the shoot?  ' });
  assert.equal(first.status, 200);
  const conv = first.body;
  await post(ana, '/messages/send', { member: ben.id, body: 'I can bring the slate.' });
  const notices = (await w.db.prepare("select link from notifications where profile_id = ?1 and kind = 'message'").bind(ben.id).all()).results;
  assert.deepEqual(notices.map((x) => x.link), [`/messages/${conv}`], 'one notice for the unread stretch');

  const bens = (await get(ben, '/conversations')).body;
  assert.equal(bens.length, 1);
  assert.equal(bens[0].conversation_id, conv);
  assert.equal(bens[0].member.handle, 'anareyes');
  assert.equal(bens[0].unread, 2);
  assert.equal((await get(ben, '/conversations/unread-count')).body, 2);
  assert.equal((await get(ana, '/conversations/unread-count')).body, 0);
  assert.equal((await get(cy, '/conversations/unread-count')).body, 0);
  assert.equal(bens[0].last_body, 'I can bring the slate.');
  assert.equal(bens[0].can_reply, true);
  assert.equal((await get(ana, '/conversations')).body[0].unread, 0, 'your own messages are never unread');
  const msgs = (await get(ben, `/conversations/${conv}/messages`)).body;
  assert.deepEqual(msgs.map((m) => m.body), ['Coffee before the shoot?', 'I can bring the slate.']);
  assert.deepEqual((await get(cy, `/conversations/${conv}/messages`)).body, [], 'only the two people in it read it');

  await post(ben, `/conversations/${conv}/read`);
  assert.equal((await get(ben, '/conversations')).body[0].unread, 0);
  assert.equal((await get(ben, '/conversations/unread-count')).body, 0);
  assert.equal((await w.db.prepare("select count(*) as n from notifications where profile_id = ?1 and kind = 'message' and read_at is null").bind(ben.id).first()).n, 0);
  await post(ana, '/messages/send', { member: ben.id, body: 'See you at 7.' });
  assert.equal((await w.db.prepare("select count(*) as n from notifications where profile_id = ?1 and kind = 'message'").bind(ben.id).all()).results[0].n, 2, 'a new stretch, a new notice');

  // Once Ben has written back, Ana's reply stays open even if he later limits who can message him.
  await post(ben, '/messages/send', { member: ana.id, body: 'Deal.' });
  await w.db.prepare("update account_settings set who_can_message = 'nobody' where profile_id = ?1").bind(ben.id).run();
  assert.equal((await get(ana, `/messages/can/${ben.id}`)).body, true);
  await w.db.prepare("update account_settings set who_can_message = 'shared' where profile_id = ?1").bind(ben.id).run();
});

test('archiving, and a new message bringing a conversation back (archive_conversation)', async () => {
  const conv = (await get(ana, '/conversations')).body[0].conversation_id;
  assert.deepEqual((await post(cy, `/conversations/${conv}/archive`, { archived: true })).body.errors, ["That conversation isn't yours."]);
  await post(ana, `/conversations/${conv}/archive`, { archived: true });
  assert.equal((await get(ana, '/conversations')).body.length, 0);
  assert.equal((await get(ana, '/conversations?archived=1')).body[0].archived, true);
  assert.equal((await get(ana, '/conversations/unread-count')).body, 0);
  await post(ben, '/messages/send', { member: ana.id, body: 'Still on?' });
  assert.equal((await get(ana, '/conversations')).body[0].archived, false);
});

test('blocking hides the conversation and stops messages both ways (block_member, blocked_between)', async () => {
  assert.deepEqual((await post(ana, '/blocks', { member: ana.id, blocked: true })).body.errors, ["You can't block yourself."]);
  assert.deepEqual((await post(ana, '/blocks', { member: crypto.randomUUID(), blocked: true })).body.errors, ["That member isn't here."]);
  await post(ben, '/blocks', { member: ana.id, blocked: true });
  assert.deepEqual((await get(ben, '/blocks')).body.map((b) => b.handle), ['anareyes']);
  assert.deepEqual((await get(ana, '/blocks')).body, [], 'you only see who you blocked');
  assert.equal((await get(ana, '/conversations/unread-count')).body, 0);
  assert.equal((await get(ana, '/conversations')).body.length, 0);
  assert.deepEqual((await post(ana, '/messages/send', { member: ben.id, body: 'hello?' })).body.errors, ["This member isn't taking messages from you."]);
  await post(ben, '/blocks', { member: ana.id, blocked: false });
  assert.equal((await get(ana, '/conversations')).body.length, 1);
});

test('membership rules and the Messages switch (module_access_for, module_insert_guard)', async () => {
  await setModule('messages', true);
  await w.db.prepare("insert into module_access (module_id, rule) values ('messages', ?1)").bind(JSON.stringify({ kind: 'min', tier: 'filmmaker' })).run();
  assert.deepEqual((await post(ana, '/messages/send', { member: ben.id, body: 'hi' })).body.errors, ["Messages aren't part of your membership."]);
  assert.equal((await get(ana, `/messages/can/${ben.id}`)).body, false);
  await w.db.prepare("insert into tier_grants (profile_id, tier) values (?1, 'filmmaker')").bind(ana.id).run();
  assert.equal((await post(ana, '/messages/send', { member: ben.id, body: 'hi again' })).status, 200);
  await w.db.prepare("delete from module_access where module_id = 'messages'").run();

  await setModule('messages', false);
  assert.deepEqual((await post(ana, '/messages/send', { member: ben.id, body: 'hi' })).body.errors, ['Messages are switched off right now.']);
  await join(CREW, mod);
  assert.equal((await post(mod, '/messages/send', { member: ben.id, body: 'Moderators can still write.' })).status, 200);
  await setModule('messages', true);
});

test('the Lounge chat: posting, limits, hiding and who sees what (post_lounge_message, hide_lounge_message, Lounge row rules)', async () => {
  assert.deepEqual((await post(ana, '/lounge', { body: '   ' })).body.errors, ['Write a message first.']);
  assert.deepEqual((await post(ana, '/lounge', { body: 'x'.repeat(1001) })).body.errors, ['Keep a Lounge message to 1,000 characters.']);
  const id = (await post(ana, '/lounge', { body: 'Anyone shooting this weekend?' })).body;
  const ben1 = (await post(ben, '/lounge', { body: 'Me, downtown.' })).body;
  assert.deepEqual((await get(cy, '/lounge')).body.map((m) => [m.body, m.author.handle]), [['Anyone shooting this weekend?', 'anareyes'], ['Me, downtown.', 'benito']]);
  assert.equal((await w.call('/lounge')).status, 401);

  assert.deepEqual((await post(ana, `/lounge/${ben1}/hide`, { hidden: true })).body.errors, ['Only community moderators can hide Lounge messages.']);
  await post(mod, `/lounge/${ben1}/hide`, { hidden: true });
  assert.deepEqual((await get(cy, '/lounge')).body.map((m) => m.id), [id]);
  assert.equal((await get(mod, '/lounge')).body.find((m) => m.id === ben1).hidden_at !== null, true, 'moderators still see it');
  assert.equal((await w.db.prepare("select count(*) as n from audit_log where summary = 'Hid a Lounge chat message'").first()).n, 1);

  await w.db.prepare('update profiles set trashed_at = ?2 where id = ?1').bind(cy.id, new Date().toISOString()).run();
  const cyMsg = crypto.randomUUID();
  await w.db.prepare('insert into lounge_messages (id, author_id, body) values (?1, ?2, ?3)').bind(cyMsg, cy.id, 'from the trash').run();
  assert.equal((await get(ana, '/lounge')).body.some((m) => m.id === cyMsg), false, 'trashed members’ messages are hidden');
  await w.db.prepare('update profiles set trashed_at = null where id = ?1').bind(cy.id).run();

  for (let i = 0; i < 9; i++) await post(cy, '/lounge', { body: `line ${i}` });
  assert.deepEqual((await post(cy, '/lounge', { body: 'one more' })).body.errors, ['Slow down a little: 10 Lounge messages a minute at most.']);

  await setModule('lounge_chat', false);
  assert.deepEqual((await post(ana, '/lounge', { body: 'hello' })).body.errors, ['Lounge chat is switched off right now.']);
  await setModule('lounge_chat', true);
});

test('chat reports: filing, the queue and resolving (report_message, chat_report_queue, resolve_chat_report)', async () => {
  const lounge = (await post(ana, '/lounge', { body: 'Buy followers here' })).body;
  assert.deepEqual((await post(ben, '/chat-reports', { lounge, direct: crypto.randomUUID(), reason: 'spam' })).body.errors, ['Report one message at a time.']);
  assert.deepEqual((await post(ana, '/chat-reports', { lounge, reason: 'spam' })).body.errors, ["That's your own message."]);
  assert.deepEqual((await post(ben, '/chat-reports', { lounge, reason: 'nope' })).body.errors, ['Choose a reason.']);
  assert.deepEqual((await post(ben, '/chat-reports', { lounge, reason: 'other', note: ' ' })).body.errors, ["Say a few words about what's wrong."]);
  assert.equal((await post(ben, '/chat-reports', { lounge, reason: 'spam' })).status, 200);
  assert.deepEqual((await post(ben, '/chat-reports', { lounge, reason: 'spam' })).body.errors, ['You already reported this message. Moderators will look at it.']);
  assert.equal((await post(cy, '/chat-reports', { lounge, reason: 'other', note: 'Scam link' })).status, 200);

  const conv = (await get(ben, '/conversations')).body.find((c) => c.member.handle === 'anareyes').conversation_id;
  const dm = (await get(ben, `/conversations/${conv}/messages`)).body.find((m) => m.sender_id === ana.id).id;
  assert.deepEqual((await post(cy, '/chat-reports', { direct: dm, reason: 'harassment' })).body.errors, ["That message isn't here."], 'only someone in the conversation');
  assert.equal((await post(ben, '/chat-reports', { direct: dm, reason: 'harassment' })).status, 200);

  assert.deepEqual((await get(ana, '/chat-reports')).body.errors, ['Only community moderators can see chat reports.']);
  const queue = (await get(mod, '/chat-reports')).body;
  assert.equal(queue.length, 2);
  assert.equal(queue[0].where, 'lounge');
  assert.equal(queue[0].author.handle, 'anareyes');
  assert.equal(queue[0].reports.length, 2);
  assert.equal(queue[1].where, 'direct');

  assert.deepEqual((await post(ana, '/chat-reports/resolve', { lounge, action: 'hide' })).body.errors, ['Only community moderators can resolve chat reports.']);
  assert.deepEqual((await post(mod, '/chat-reports/resolve', { lounge, action: 'zap' })).body.errors, ['Choose hide or leave up.']);
  assert.equal((await post(mod, '/chat-reports/resolve', { lounge, action: 'hide' })).body, 2);
  assert.equal((await get(ben, '/lounge')).body.some((m) => m.id === lounge), false);
  assert.equal((await post(mod, '/chat-reports/resolve', { direct: dm, action: 'dismiss' })).body, 1);
  assert.deepEqual((await get(mod, '/chat-reports')).body, []);
  assert.equal((await get(ben, `/conversations/${conv}/messages`)).body.some((m) => m.id === dm), true, 'left up');
});

test('the New message search finds everyone by name or @handle, marked when they take no messages from you (message_member_search)', async () => {
  const find = async (who, q) => (await get(who, `/messages/recipients?q=${encodeURIComponent(q)}`)).body;
  const names = async (who, q) => (await find(who, q)).map((c) => c.handle);
  const open = async (who, q) => Object.fromEntries((await find(who, q)).map((c) => [c.handle, c.canMessage]));
  const dee = await person({ name: 'Dee Rivera', handle: 'deerivera', settings: { who_can_message: 'everyone' } });
  const eli = await person({ name: 'Eli Rivers', handle: 'elirivers' });
  const fay = await person({ name: 'Fay Riviera', handle: 'fayr', settings: { who_can_message: 'nobody' } });
  const bot = await person({ name: 'River Guide', handle: 'riverguide', extra: { is_ai: 1 }, settings: { who_can_message: 'everyone' } });
  await join(CREW, eli, fay);
  // Everyone in the community shows (Joey, 2026-11-28); "nobody" shows too, marked, people you can write to first. Not an AI.
  assert.deepEqual(await names(ana, 'riv'), ['deerivera', 'elirivers', 'fayr'], 'everyone-open, shared-Space and "nobody" people; not an AI');
  assert.deepEqual(await open(ana, 'riv'), { deerivera: true, elirivers: true, fayr: false });
  assert.deepEqual(await names(ana, '@deeriv'), ['deerivera'], 'a leading @ is ignored');
  assert.deepEqual(await names(ana, 'DEERIVERA'), ['deerivera'], 'any case');
  assert.deepEqual(await names(ana, ''), []);
  // An exact or starting match isn't cut by the 200-row limit, however many names match further in (code check L2).
  await w.db.batch(Array.from({ length: 210 }, (_, i) => w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, 'member', '')")
    .bind(crypto.randomUUID(), `aa${i}@example.test`, `Aa Lio ${String(i).padStart(3, '0')}`, `aalio${i}`)));
  await w.db.batch((await w.db.prepare("select id from profiles where handle like 'aalio%'").all()).results.map((r) => w.db.prepare("insert or replace into account_settings (profile_id, who_can_message) values (?1, 'everyone')").bind(r.id)));
  const lio = await person({ name: 'Zed Zander', handle: 'lio', settings: { who_can_message: 'everyone' } });
  assert.equal((await names(ana, '@lio'))[0], 'lio', 'the exact @handle comes first');
  await w.db.prepare("delete from profiles where handle like 'aalio%' or id = ?1").bind(lio.id).run();
  assert.deepEqual(await names(ana, '%'), [], 'wildcards are plain characters');
  const card = (await find(ana, 'dee'))[0];
  assert.deepEqual(Object.keys(card).sort(), ['avatar', 'canMessage', 'display_name', 'handle', 'id', 'isDemo']);
  assert.deepEqual(await open(cy, 'eli'), { elirivers: false }, 'Cy shares only the Lounge with Eli: shown, but marked');
  assert.deepEqual((await post(cy, '/messages/send', { member: eli.id, body: 'hi' })).body.errors, ["This member isn't taking messages from you."], 'and still can\'t write');
  // Someone who wrote to you first can always be found again, even after closing their messages.
  await w.db.prepare("update account_settings set who_can_message = 'everyone' where profile_id = ?1").bind(ana.id).run();
  assert.equal((await post(fay, '/messages/send', { member: ana.id, body: 'Hi from Fay' })).status, 200);
  await w.db.prepare("update account_settings set who_can_message = 'shared' where profile_id = ?1").bind(ana.id).run();
  assert.deepEqual(await open(ana, 'fay'), { fayr: true }, 'Fay wrote first');
  // Blocking either way hides them.
  await post(ana, '/blocks', { member: dee.id, blocked: true });
  assert.deepEqual(await names(ana, 'dee'), []);
  assert.deepEqual(await names(dee, 'ana'), []);
  await post(ana, '/blocks', { member: dee.id, blocked: false });
  assert.deepEqual(await names(ana, 'dee'), ['deerivera']);
  // Signed out, the Members switch off, or the Messages switch off: nothing.
  const out = await get(null, '/messages/recipients?q=dee');
  assert.ok(out.status !== 200 || out.body.length === 0, 'signed out');
  await w.db.prepare("insert into module_access (module_id, rule) values ('messages', ?1)").bind(JSON.stringify({ kind: 'min', tier: 'studio' })).run();
  assert.deepEqual(await names(ana, 'dee'), [], 'a membership without Messages');
  await w.db.prepare("delete from module_access where module_id = 'messages'").run();
  await setModule('members', false);
  assert.deepEqual(await names(ana, 'dee'), []);
  await setModule('members', true);
  await setModule('messages', false);
  assert.deepEqual(await names(ana, 'dee'), [], 'Messages switched off');
  assert.deepEqual(await names(mod, 'dee'), ['deerivera'], 'moderators can still start conversations');
  await setModule('messages', true);
  // staff_message_anyone (off unless its row says on): Super Admins and Moderators may write to anyone, blocks aside.
  assert.deepEqual(await open(mod, 'fay'), { fayr: false });
  await setModule('staff_message_anyone', true);
  assert.deepEqual(await open(mod, 'fay'), { fayr: true }, 'a moderator, with the switch on');
  assert.equal((await post(mod, '/messages/send', { member: fay.id, body: 'A note from the moderators.' })).status, 200);
  assert.deepEqual(await open(cy, 'fay'), { fayr: false }, 'members still go by Fay\'s setting');
  await setModule('staff_message_anyone', false);
  await setModule('messages', false);
  await setModule('messages', true);
  assert.ok(bot.id);
  // Demo people on the live data are AI demo guides (is_demo = 1, is_ai = 1). With Demo content on they are found, as
  // their Message button shows; with it off they are not. A real AI account still never is (Joey, 2026-11-28).
  const demoGuide = await person({ name: 'Jasmine Rivera', handle: 'jasmine-rivera', extra: { is_ai: 1, ai_tag: 1, is_demo: 1 }, settings: { who_can_message: 'nobody' } });
  await setModule('demo_content', true);
  assert.deepEqual(await names(ana, 'jasmine'), ['jasmine-rivera']);
  assert.equal((await find(ana, 'jasmine'))[0].isDemo, true, 'marked demo, so the app writes through the guide chat');
  assert.deepEqual([(await find(ana, 'jasmine'))[0].isAi, (await find(ana, 'jasmine'))[0].aiTag], [true, true], 'and marked AI, for the label (GUIDES-002)');
  assert.deepEqual(await names(ana, 'riverguide'), [], 'a real AI account still never');
  await setModule('demo_content', false);
  assert.deepEqual(await names(ana, 'jasmine'), [], 'Demo content off');
  await w.db.prepare('delete from profiles where id = ?1').bind(demoGuide.id).run();
});
