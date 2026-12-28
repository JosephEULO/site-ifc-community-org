// The member support chat, the support team's inbox and settings, the Help page text and bug reports
// (data-worker/src/modules/support.js). Each test names the Supabase rule or function it checks against
// (20261113110000_admin_operations.sql unless it says otherwise).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';

let w;
let n = 0;

async function person({ name = 'Test Person', handle, role = 'member', extra = {} } = {}) {
  const id = crypto.randomUUID();
  const token = 'sup' + String(++n).padStart(4, '0') + 'q'.repeat(40);
  handle ??= 'su' + n;
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, ?5, ?6)').bind(id, `${handle}@example.test`, name, handle, role, ''),
    w.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  for (const [k, v] of Object.entries(extra)) await w.db.prepare(`update profiles set ${k} = ?2 where id = ?1`).bind(id, v).run();
  return { id, token, handle };
}
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const get = (who, path) => w.call(path, { token: who?.token });
const errors = (r) => r.body?.errors;
const start = async (who, text = 'My upload is stuck') => {
  const r = await post(who, '/support/chats', { first_message: text, subject: '' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
};

let admin; let mod; let ana; let ben; let gone; let bot;

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  admin = await person({ name: 'Joey Admin', handle: 'joeyadmin', role: 'super_admin' });
  mod = await person({ name: 'Mo Moderator', handle: 'momod', role: 'moderator' });
  ana = await person({ name: 'Ana Reyes', handle: 'anareyes' });
  ben = await person({ name: 'Ben Ito', handle: 'benito' });
  gone = await person({ name: 'Old Mod', handle: 'oldmod', role: 'moderator', extra: { trashed_at: '2026-01-01T00:00:00.000Z' } });
  bot = await person({ name: 'Guide Bot', handle: 'guidebot', role: 'moderator', extra: { is_ai: 1 } });
});
after(() => w?.mf.dispose());

test('the Help page text is for anyone, the default row until the Super Admin saves (help_page)', async () => {
  const r = await get(null, '/support/help-page');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { helpText: '', helperName: 'Support helper', helperOn: false });
});

test('starting a chat: signed in, not deleted, a message, ten a day, subject from the message (start_support_conversation)', async () => {
  assert.deepEqual(errors(await post(null, '/support/chats', { first_message: 'Hi' })), ['Sign in to chat with support.']);
  const trashed = await person({ name: 'Tess Trashed', extra: { trashed_at: '2026-02-01T00:00:00.000Z' } });
  assert.deepEqual(errors(await post(trashed, '/support/chats', { first_message: 'Hi' })), ['This account was deleted.']);
  const deleted = await person({ name: 'Del Eted', extra: { deleted_at: '2026-02-01T00:00:00.000Z' } });
  assert.deepEqual(errors(await post(deleted, '/support/chats', { first_message: 'Hi' })), ['This account was deleted.']);
  assert.deepEqual(errors(await post(ana, '/support/chats', { first_message: '  \u0001  ' })), ['Write a message first.'], 'private.support_text strips control characters and spaces');

  const long = 'x'.repeat(130);
  const id = await start(ana, ` \u0007${long} `);
  const row = await w.db.prepare('select * from support_conversations where id = ?1').bind(id).first();
  assert.equal(row.member_id, ana.id);
  assert.equal(row.subject, 'x'.repeat(120), 'subject: left(btrim(body), 120)');
  assert.equal(row.status, 'open');
  const msg = await w.db.prepare('select * from support_messages where conversation_id = ?1').bind(id).first();
  assert.equal(msg.author_kind, 'member');
  assert.equal(msg.body, long);
  const named = await post(ana, '/support/chats', { first_message: 'Body text', subject: 'Billing' });
  assert.equal((await w.db.prepare('select subject from support_conversations where id = ?1').bind(named.body).first()).subject, 'Billing');

  const busy = await person({ name: 'Busy Bee' });
  for (let i = 0; i < 10; i++) await start(busy, `Question ${i}`);
  assert.deepEqual(errors(await post(busy, '/support/chats', { first_message: 'One more' })), ['You\'ve started a lot of chats today. Carry on in one of them.']);
});

test('reading chats: your own, with your messages and names; others see nothing ("your own support chats, or all for the support team")', async () => {
  const id = await start(ben, 'Where is my receipt?');
  assert.equal((await get(null, '/support/chats')).status, 401, 'the support tables were for signed-in people only');
  const mine = (await get(ben, '/support/chats')).body;
  assert.equal(mine.length, 1);
  assert.deepEqual(mine[0], {
    ...mine[0], id, member_id: ben.id, subject: 'Where is my receipt?', status: 'open', helper_paused: false, wants_person: false, member: { display_name: 'Ben Ito' },
  });
  assert.ok(!(await get(ana, '/support/chats')).body.some((c) => c.id === id));

  const one = (await get(ben, `/support/chats/${id}`)).body;
  assert.equal(one.chat.id, id);
  assert.equal(one.messages.length, 1);
  assert.deepEqual(Object.keys(one.messages[0]).sort(), ['author', 'author_kind', 'body', 'created_at', 'id']);
  assert.deepEqual(one.messages[0].author, { display_name: 'Ben Ito' });
  assert.deepEqual((await get(ana, `/support/chats/${id}`)).body, { chat: null, messages: [] }, 'messages in support chats you can see');
  assert.equal((await get(mod, `/support/chats/${id}`)).body.chat.id, id, 'the support team sees every chat');
  assert.deepEqual((await get(ben, '/support/chats/not-an-id')).body, { chat: null, messages: [] });
});

test('sending: the member keeps the helper on, the team pauses it, sixty an hour (send_support_message)', async () => {
  const id = await start(ana, 'Can I change my handle?');
  assert.deepEqual(errors(await post(null, `/support/chats/${id}/messages`, { body: 'hi' })), ['Sign in to chat with support.']);
  assert.deepEqual(errors(await post(ben, `/support/chats/${id}/messages`, { body: 'hi' })), ['Chat not found.']);
  assert.deepEqual(errors(await post(ana, `/support/chats/${crypto.randomUUID()}/messages`, { body: 'hi' })), ['Chat not found.']);
  assert.deepEqual(errors(await post(ana, `/support/chats/${id}/messages`, { body: '   ' })), ['Write a message first.']);

  await w.db.prepare("update support_conversations set status = 'closed', closed_at = '2026-01-01' where id = ?1").bind(id).run();
  assert.deepEqual((await post(ana, `/support/chats/${id}/messages`, { body: 'Still there?' })).body, { helperMayReply: true });
  let c = await w.db.prepare('select * from support_conversations where id = ?1').bind(id).first();
  assert.equal(c.status, 'open', 'a member writing reopens the chat');
  assert.equal(c.closed_at, null);

  assert.deepEqual((await post(mod, `/support/chats/${id}/messages`, { body: 'Yes, in Settings.' })).body, { helperMayReply: false });
  c = await w.db.prepare('select * from support_conversations where id = ?1').bind(id).first();
  assert.equal(c.helper_paused, 1, 'staff writing pauses the helper');
  const last = await w.db.prepare('select author_kind, author_id from support_messages where conversation_id = ?1 order by id desc').bind(id).first();
  assert.deepEqual(last, { author_kind: 'staff', author_id: mod.id });
  assert.deepEqual((await post(ana, `/support/chats/${id}/messages`, { body: 'Thanks' })).body, { helperMayReply: false });
  const msgs = (await get(ana, `/support/chats/${id}`)).body.messages;
  assert.deepEqual(msgs.map((m) => [m.author_kind, m.author?.display_name]), [['member', 'Ana Reyes'], ['member', 'Ana Reyes'], ['staff', 'Mo Moderator'], ['member', 'Ana Reyes']]);

  const chatty = await person({ name: 'Chatty Cat' });
  const cid = await start(chatty, 'First');
  const now = new Date().toISOString();
  await w.db.batch(Array.from({ length: 59 }, (_, i) => w.db.prepare("insert into support_messages (conversation_id, author_kind, author_id, body, created_at) values (?1, 'member', ?2, ?3, ?4)").bind(cid, chatty.id, `m${i}`, now)));
  assert.deepEqual(errors(await post(chatty, `/support/chats/${cid}/messages`, { body: 'again' })), ['That\'s a lot of messages in an hour. Please wait a little.']);
});

test('asking for a person: the helper says so once, the team is emailed, the AI log notes it (ask_for_person, log_support_reply)', async () => {
  const id = await start(ben, 'I was charged twice');
  assert.deepEqual(errors(await post(ana, `/support/chats/${id}/ask-for-person`)), ['Chat not found.']);
  assert.deepEqual(errors(await post(mod, `/support/chats/${id}/ask-for-person`)), ['Chat not found.'], 'only the member asks');
  const before = (await w.db.prepare('select count(*) as n from email_outbox').first()).n;
  assert.equal((await post(ben, `/support/chats/${id}/ask-for-person`)).status, 200);
  const c = await w.db.prepare('select * from support_conversations where id = ?1').bind(id).first();
  assert.equal(c.wants_person, 1);
  assert.equal(c.helper_paused, 1);
  const line = await w.db.prepare('select author_kind, author_id, body from support_messages where conversation_id = ?1 order by id desc').bind(id).first();
  assert.deepEqual(line, { author_kind: 'helper', author_id: null, body: 'I\'ve asked a person from the team to reply here. You\'ll see their answer in this chat.' });
  const mails = (await w.db.prepare("select profile_id, data from email_outbox where template = 'support_person' order by id").all()).results;
  assert.deepEqual(mails.map((m) => m.profile_id).sort(), [admin.id, mod.id].sort(), 'moderators and the Super Admin, not trashed or AI accounts');
  assert.deepEqual(JSON.parse(mails.find((m) => m.profile_id === mod.id).data), { firstName: 'Mo', memberName: 'Ben Ito', subject: 'I was charged twice' });
  const log = await w.db.prepare("select feature, action, trigger_kind, target_profile_id, summary from guide_log where target_profile_id = ?1").bind(ben.id).first();
  assert.deepEqual(log, { feature: 'support', action: 'support_reply', trigger_kind: 'support_chat', target_profile_id: ben.id, summary: line.body });
  assert.equal((await post(ben, `/support/chats/${id}/ask-for-person`)).status, 200, 'asking twice is fine');
  assert.equal((await w.db.prepare('select count(*) as n from email_outbox').first()).n, before + 2, 'and doesn\'t email again');
  assert.equal((await w.db.prepare('select count(*) as n from support_messages where conversation_id = ?1').bind(id).first()).n, 2);
});

test('handing back to the helper is for the team only (hand_back_to_helper)', async () => {
  const id = await start(ana, 'Help please');
  await post(ana, `/support/chats/${id}/ask-for-person`);
  assert.deepEqual(errors(await post(ana, `/support/chats/${id}/hand-back`)), ['Only the support team can do that.']);
  assert.deepEqual(errors(await post(mod, `/support/chats/${crypto.randomUUID()}/hand-back`)), ['Chat not found.']);
  assert.equal((await post(mod, `/support/chats/${id}/hand-back`)).status, 200);
  const c = await w.db.prepare('select helper_paused, wants_person from support_conversations where id = ?1').bind(id).first();
  assert.deepEqual(c, { helper_paused: 0, wants_person: 0 });
});

test('closing: the member or the team (close_support_conversation)', async () => {
  const id = await start(ana, 'All sorted?');
  assert.deepEqual(errors(await post(ben, `/support/chats/${id}/close`)), ['Chat not found.']);
  assert.deepEqual(errors(await post(null, `/support/chats/${id}/close`)), ['Chat not found.']);
  assert.equal((await post(ana, `/support/chats/${id}/close`)).status, 200);
  const c = await w.db.prepare('select status, closed_at from support_conversations where id = ?1').bind(id).first();
  assert.equal(c.status, 'closed');
  assert.ok(c.closed_at);
  const other = await start(ben, 'Another');
  assert.equal((await post(mod, `/support/chats/${other}/close`)).status, 200);
});

test('the inbox: everything for the team, only your own for a member, hidden names stay hidden (support_conversations and profiles rules)', async () => {
  const visitorInbox = await get(null, '/support/inbox');
  assert.equal(visitorInbox.status, 401);
  const team = (await get(mod, '/support/inbox')).body;
  assert.ok(team.some((c) => c.member_id === ana.id) && team.some((c) => c.member_id === ben.id));
  const sorted = [...team].sort((a, b) => (a.last_message_at < b.last_message_at ? 1 : -1));
  assert.deepEqual(team.map((c) => c.id), sorted.map((c) => c.id), 'newest message first');
  const anas = (await get(ana, '/support/inbox')).body;
  assert.ok(anas.length > 0 && anas.every((c) => c.member_id === ana.id));

  const tess = await person({ name: 'Tess Later' });
  const id = await start(tess, 'Before I go');
  await w.db.prepare("update profiles set trashed_at = '2026-03-01T00:00:00.000Z' where id = ?1").bind(tess.id).run();
  assert.equal((await get(mod, '/support/inbox')).body.find((c) => c.id === id).member, null, 'trashed members are hidden');
  assert.deepEqual((await get(tess, '/support/chats')).body[0].member, { display_name: 'Tess Later' }, '...from everyone but themselves');
});

test('filing a bug report: signed in, your own chat, ten a day, the team is emailed (file_bug_report)', async () => {
  const input = { what_happened: '  The upload spinner never stops  ', where_seen: 'New post', device: 'iPhone', steps: 'Add a video', conversation: null, screenshot: null };
  assert.deepEqual(errors(await post(null, '/bug-reports', input)), ['Sign in to report a bug.']);
  const benChat = await start(ben, 'Bug chat');
  assert.deepEqual(errors(await post(ana, '/bug-reports', { ...input, conversation: benChat })), ['Chat not found.']);
  assert.deepEqual(errors(await post(ana, '/bug-reports', { ...input, screenshot: `bug/${ben.id}/${crypto.randomUUID()}.png` })), ['That screenshot isn\'t yours.']);
  assert.deepEqual(errors(await post(ana, '/bug-reports', { ...input, what_happened: '   ' })), ['Say what happened.']);

  const r = await post(ana, '/bug-reports', input);
  assert.equal(r.status, 200);
  const row = (await get(ana, `/bug-reports/${r.body}`)).body;
  assert.equal(row.what_happened, 'The upload spinner never stops');
  assert.equal(row.filed_by_helper, false);
  assert.equal(row.status, 'new');
  assert.equal(row.staff_note, '');
  assert.deepEqual(row.reporter, { display_name: 'Ana Reyes' });
  assert.equal((await get(ben, `/bug-reports/${r.body}`)).body, null, 'your own bug reports, or all for the support team');
  assert.equal((await get(mod, `/bug-reports/${r.body}`)).body.id, r.body);
  const mail = await w.db.prepare("select data from email_outbox where template = 'bug_report' and profile_id = ?1").bind(admin.id).first();
  assert.deepEqual(JSON.parse(mail.data), { firstName: 'Joey', reporterName: 'Ana Reyes', what: 'The upload spinner never stops', whereSeen: 'New post' });

  const anaChat = await start(ana, 'Bug in chat');
  assert.equal((await post(ana, '/bug-reports', { ...input, conversation: anaChat })).status, 200);
  const lists = { ana: (await get(ana, '/bug-reports')).body, ben: (await get(ben, '/bug-reports')).body, mod: (await get(mod, '/bug-reports')).body };
  assert.equal(lists.ana.length, 2);
  assert.equal(lists.ben.length, 0);
  assert.equal(lists.mod.length, 2);
  assert.equal(lists.ana[0].conversation_id, anaChat, 'newest first');
  assert.equal((await get(null, '/bug-reports')).status, 401);

  const lots = await person({ name: 'Lots Ofbugs' });
  for (let i = 0; i < 10; i++) assert.equal((await post(lots, '/bug-reports', { what_happened: `Bug ${i}` })).status, 200);
  assert.deepEqual(errors(await post(lots, '/bug-reports', { what_happened: 'Bug 11' })), ['You\'ve sent a lot of bug reports today. Thank you! Please add to one of them in a support chat.']);
});

test('marking a bug report: the team only, a known status, with an audit line (set_bug_report_status)', async () => {
  const id = (await post(ben, '/bug-reports', { what_happened: 'Menu overlaps the logo' })).body;
  assert.deepEqual(errors(await post(ben, `/bug-reports/${id}/status`, { status: 'fixed' })), ['Only the support team can do that.']);
  assert.deepEqual(errors(await post(mod, `/bug-reports/${id}/status`, { status: 'done' })), ['Choose new, looking, fixed or closed.']);
  assert.deepEqual(errors(await post(mod, `/bug-reports/${crypto.randomUUID()}/status`, { status: 'fixed' })), ['Bug report not found.']);
  assert.equal((await post(mod, `/bug-reports/${id}/status`, { status: 'looking', note: 'Reproduced on Safari' })).status, 200);
  assert.equal((await post(mod, `/bug-reports/${id}/status`, { status: 'fixed', note: null })).status, 200);
  const row = (await get(mod, `/bug-reports/${id}`)).body;
  assert.equal(row.status, 'fixed');
  assert.equal(row.staff_note, 'Reproduced on Safari', 'no note keeps the old one');
  const audit = (await w.db.prepare("select actor_id, area, summary, target_kind, target_id, before, after from audit_log where target_id = ?1 order by id").bind(id).all()).results;
  assert.deepEqual(audit.map((a) => [a.actor_id, a.area, a.summary, a.target_kind, JSON.parse(a.before), JSON.parse(a.after)]), [
    [mod.id, 'support', 'Bug report marked looking', 'bug_report', { status: 'new' }, { status: 'looking' }],
    [mod.id, 'support', 'Bug report marked fixed', 'bug_report', { status: 'looking' }, { status: 'fixed' }],
  ]);
});

test('support settings: the team reads them, only the Super Admin saves, within the limits (support_settings rules, save_support_settings)', async () => {
  assert.equal((await get(ana, '/support/settings')).body, null);
  assert.equal((await get(null, '/support/settings')).status, 401);
  const first = (await get(mod, '/support/settings')).body;
  assert.equal(first.helper_name, 'Support helper');
  assert.equal(first.helper_on, false);

  assert.deepEqual(errors(await post(mod, '/support/settings', { settings: { helpText: 'x' } })), ['Only the Super Admin changes support settings.']);
  assert.deepEqual(errors(await post(admin, '/support/settings', { settings: { memberDailyCap: 0 } })), ['One of those settings is outside what\'s allowed.']);
  assert.deepEqual(errors(await post(admin, '/support/settings', { settings: { model: 'gpt-4' } })), ['One of those settings is outside what\'s allowed.']);
  assert.deepEqual(errors(await post(admin, '/support/settings', { settings: { dailyReplyCap: 2.5 } })), ['invalid input syntax for type integer: "2.5"']);

  assert.equal((await post(admin, '/support/settings', { settings: { helpText: 'Billing lives in Settings.' } })).status, 200);
  assert.equal((await post(admin, '/support/settings', { settings: { helperName: '  ', helperOn: true, model: 'claude-sonnet-5-5', dailyReplyCap: 50 } })).status, 200);
  const s = (await get(mod, '/support/settings')).body;
  assert.deepEqual({ ...s, updated_at: null }, {
    id: true, help_text: 'Billing lives in Settings.', helper_name: 'Support helper', helper_on: true, model: 'claude-sonnet-5-5',
    daily_reply_cap: 50, monthly_reply_cap: 3000, member_daily_cap: 30, updated_at: null, updated_by: admin.id,
  });
  assert.deepEqual((await get(null, '/support/help-page')).body, { helpText: 'Billing lives in Settings.', helperName: 'Support helper', helperOn: true }, 'help_page reads the saved row');
  const audit = (await w.db.prepare("select summary, target_kind, target_id, before, after from audit_log where area = 'support' and target_kind = 'support' order by id").all()).results;
  assert.deepEqual(audit.map((a) => a.summary), ['Edited the help text', 'Changed the support settings']);
  assert.equal(audit[1].target_id, null);
  assert.deepEqual(JSON.parse(audit[1].before), { model: 'claude-haiku-5-5', helper_on: false, helper_name: 'Support helper', daily_reply_cap: 200, member_daily_cap: 30, monthly_reply_cap: 3000 });
  assert.deepEqual(JSON.parse(audit[1].after), { model: 'claude-sonnet-5-5', helper_on: true, helper_name: 'Support helper', daily_reply_cap: 50, member_daily_cap: 30, monthly_reply_cap: 3000 });
  assert.ok(!('help_text' in JSON.parse(audit[0].after)), 'the help text stays out of the audit log');
});

test('demo people are named only while demo content is on ("demo rows only while demo content is on")', async () => {
  // Demo people never sign in, so the chat is started first and the member marked as a demo person after.
  const demo = await person({ name: 'Demo Dana' });
  const id = await start(demo, 'A demo question');
  await w.db.prepare('update profiles set is_demo = 1 where id = ?1').bind(demo.id).run();
  assert.equal((await get(mod, '/support/inbox')).body.find((c) => c.id === id).member, null);
  await w.db.prepare("insert into community_modules (id, enabled) values ('demo_content', 1) on conflict (id) do update set enabled = 1").run();
  assert.deepEqual((await get(mod, '/support/inbox')).body.find((c) => c.id === id).member, { display_name: 'Demo Dana' });
});

test('screenshots on a bug report: off by default, up to 3 of your own images, seen by you and the support team (Joey, Nov 28)', async () => {
  const input = { what_happened: 'The menu covers the page', where_seen: 'Home', device: 'iPhone', steps: '', conversation: null, screenshot: null };
  const mine = (n) => `${ben.id}/shotfile0${n}.webp`;
  assert.deepEqual(errors(await post(ben, '/bug-reports', { ...input, screenshots: [mine(1)] })), ['Screenshots are switched off right now.']);
  await w.db.prepare("insert or replace into community_modules (id, enabled) values ('bug_screenshots', 1)").run();
  // Screenshots fold under Report a bug: with it off they count as off too (nested switches).
  await w.db.prepare("insert or replace into community_modules (id, enabled) values ('report_bug', 0)").run();
  assert.deepEqual(errors(await post(ben, '/bug-reports', { ...input, screenshots: [mine(1)] })), ['Screenshots are switched off right now.']);
  await w.db.prepare("insert or replace into community_modules (id, enabled) values ('report_bug', 1)").run();
  try {
    assert.deepEqual(errors(await post(ben, '/bug-reports', { ...input, screenshots: [mine(1), mine(2), mine(3), mine(4)] })), ['Add up to 3 screenshots.']);
    assert.deepEqual(errors(await post(ben, '/bug-reports', { ...input, screenshots: [`${ana.id}/shotfile01.webp`] })), ['That screenshot isn\'t yours.']);
    assert.deepEqual(errors(await post(ben, '/bug-reports', { ...input, screenshots: [`${ben.id}/../x/shotfile01.webp`] })), ['That screenshot isn\'t yours.']);
    assert.deepEqual(errors(await post(ben, '/bug-reports', { ...input, screenshots: [mine(1), mine(1)] })), ['That screenshot isn\'t yours.']);
    assert.deepEqual(errors(await post(ben, '/bug-reports', { ...input, screenshots: 'nope' })), ['Those screenshots can\'t be used.']);

    const r = await post(ben, '/bug-reports', { ...input, screenshots: [mine(1), mine(2)] });
    assert.equal(r.status, 200);
    assert.deepEqual((await get(ben, `/bug-reports/${r.body}`)).body.screenshots, [mine(1), mine(2)]);
    assert.deepEqual((await get(mod, `/bug-reports/${r.body}`)).body.screenshots, [mine(1), mine(2)], 'the support team sees them with the report');
    assert.deepEqual((await get(mod, '/bug-reports')).body.find((b) => b.id === r.body).screenshots, [mine(1), mine(2)]);

    const canRead = async (who) => (await post(who, '/media/can-read', { bucket: 'post-images', path: mine(1) })).body.allowed;
    assert.equal(await canRead(ben), true, 'the reporter');
    assert.equal(await canRead(mod), true, 'a moderator');
    assert.equal(await canRead(admin), true, 'the Super Admin');
    assert.equal(await canRead(ana), false, 'another member');
    assert.equal(await canRead(null), false, 'a visitor');
    assert.equal((await post(mod, '/media/can-read', { bucket: 'post-images', path: `${ben.id}/notashot01.webp` })).body.allowed, false, 'only files on a bug report');

    const plain = await post(ben, '/bug-reports', input);
    assert.deepEqual((await get(ben, `/bug-reports/${plain.body}`)).body.screenshots, [], 'no screenshots: an empty list');
  } finally {
    await w.db.prepare("update community_modules set enabled = 0 where id = 'bug_screenshots'").run();
  }
});
