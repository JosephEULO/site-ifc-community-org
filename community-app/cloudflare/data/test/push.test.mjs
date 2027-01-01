// Piece 11: src/push.js, the queue_push and push_in_member_language triggers (20261117510000_push_notifications.sql and
// 20261117600000_languages.sql) as a statement in the same batch as the notification. Each test names the rule it checks.
// The statements run on the local D1 the Worker uses; nothing here reaches the internet.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { pushForNotificationStatements, pushText, PUSH_TEXT, NO_PUSH_KINDS } from '../src/push.js';
import { notifyStatement, notifyStatements } from '../src/notify.js';
import { SITE_LANGS, NEW_LANGS } from '../src/words/index.js';

let w;
let env;
const KEYS = { ONESIGNAL_APP_ID: 'app-1', ONESIGNAL_API_KEY: 'os_v2_app_key' };
let n = 0;

async function person({ name = 'Test Person', optIn = true, language = null, extra = {} } = {}) {
  const id = crypto.randomUUID();
  n += 1;
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle) values (?1, ?2, ?3, ?4)').bind(id, `p${n}@example.test`, name, 'push' + n),
    w.db.prepare('insert into account_settings (profile_id, push_opt_in, language) values (?1, ?2, ?3)').bind(id, optIn ? 1 : 0, language),
  ]);
  for (const [k, v] of Object.entries(extra)) await w.db.prepare(`update profiles set ${k} = ?2 where id = ?1`).bind(id, v).run();
  return id;
}
const setModule = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?1, ?2)').bind(id, on ? 1 : 0).run();
const pushesTo = async (id) => (await w.db.prepare('select * from push_outbox where profile_id = ?1 order by id').bind(id).all()).results;
/** A notification through notify.js, then the push statement right after it, in one batch. */
const notify = (to, kind, actor, opts = {}, e = env) => w.db.batch([notifyStatement(e, to, kind, actor, opts), ...pushForNotificationStatements(e)]);

before(async () => {
  w = await startWorker();
  env = { DB: w.db, ...KEYS };
  await setModule('push_notifications', true);
});
after(async () => { await w.mf.dispose(); });

test('nothing is queued while the push keys aren’t set, or for a reaction or report outcome (queue_push, service_module_on)', async () => {
  assert.deepEqual(pushForNotificationStatements({ DB: w.db }), []);
  assert.deepEqual(pushForNotificationStatements({ DB: w.db, ONESIGNAL_APP_ID: 'x' }), [], 'both keys are needed');
  assert.equal(pushForNotificationStatements(env).length, 1);
  for (const kind of NO_PUSH_KINDS) assert.deepEqual(pushForNotificationStatements(env, { id: 1, kind }), []);
  const to = await person();
  const from = await person({ name: 'Ana Reyes' });
  await notify(to, 'reaction', from, { link: '/posts' });
  await notify(to, 'report_outcome', null, { link: '/posts' });
  assert.deepEqual(await pushesTo(to), [], 'the statement itself leaves those kinds out too');
});

test('a push for each new notification, with push_text’s words and the notification’s link (queue_push)', async () => {
  const to = await person();
  const from = await person({ name: 'Ana Reyes' });
  await notify(to, 'mention', from, { link: '/spaces/lounge?tab=chat' });
  const [p] = await pushesTo(to);
  const note = await w.db.prepare('select id from notifications where profile_id = ?1').bind(to).first();
  assert.equal(p.notification_id, note.id);
  assert.equal(p.heading, 'Indie Film Collective');
  assert.equal(p.body, 'Ana Reyes mentioned you');
  assert.equal(p.link, '/spaces/lounge?tab=chat');
  assert.equal(p.status, 'queued');
  assert.equal(p.attempts, 0);
});

test('the link: the notification’s own, else the post’s page, else Notifications; anything else becomes Notifications (queue_push)', async () => {
  const from = await person({ name: 'Bo' });
  const post = crypto.randomUUID();
  await w.db.prepare("insert into posts (id, author_id, visibility, body) values (?1, ?2, 'public', 'Hello')").bind(post, from).run();
  const cases = [
    [{ post }, `/posts/${post}`],
    [{}, '/notifications'],
    [{ link: '/events/1#top' }, '/notifications'],
    [{ link: 'https://evil.example/x' }, '/notifications'],
    [{ link: '//evil.example' }, '/notifications'],
    // queue_push's pattern lets this one through; the sender (pushUrl) sends it to Notifications.
    [{ link: '//evil' }, '//evil'],
    [{ link: '/' + 'a'.repeat(200) }, '/notifications'],
    [{ link: '/' + 'a'.repeat(199) }, '/' + 'a'.repeat(199)],
    [{ link: '/messages/abc-123_x?y=1&z=2' }, '/messages/abc-123_x?y=1&z=2'],
  ];
  for (const [opts, want] of cases) {
    const to = await person();
    await notify(to, 'reply', from, opts);
    assert.equal((await pushesTo(to))[0]?.link, want, JSON.stringify(opts));
  }
});

test('not for members who turned push off, are deleted or in the trash, nor when either person blocked the other (queue_push)', async () => {
  const from = await person({ name: 'Cy' });
  const off = await person({ optIn: false });
  const gone = await person({ extra: { deleted_at: '2026-01-01T00:00:00Z' } });
  const trashed = await person({ extra: { trashed_at: '2026-01-01T00:00:00Z' } });
  const blocked = await person();
  const blocker = await person();
  const noSettings = crypto.randomUUID();
  await w.db.prepare("insert into profiles (id, email, display_name, handle) values (?1, 'ns@example.test', 'No Settings', 'nosettings')").bind(noSettings).run();
  await w.db.batch([
    w.db.prepare('insert into member_blocks (blocker_id, blocked_id) values (?1, ?2)').bind(from, blocked),
    w.db.prepare('insert into member_blocks (blocker_id, blocked_id) values (?1, ?2)').bind(blocker, from),
  ]);
  for (const to of [off, trashed, blocked, blocker, noSettings]) {
    await notify(to, 'message', from, { link: '/messages/1' });
    assert.ok(await w.db.prepare('select 1 from notifications where profile_id = ?1').bind(to).first(), 'the notification itself is still written');
    assert.deepEqual(await pushesTo(to), []);
  }
  // A notification to a deleted account isn't written at all, so nothing follows it.
  await notify(gone, 'message', from, { link: '/messages/1' });
  assert.deepEqual(await pushesTo(gone), []);
});

test('only while the push module’s switch is on (service_module_on: a missing row is off)', async () => {
  const to = await person();
  const from = await person({ name: 'Di' });
  await setModule('push_notifications', false);
  await notify(to, 'mention', from, { link: '/a' });
  await w.db.prepare("delete from community_modules where id = 'push_notifications'").run();
  await notify(to, 'reply', from, { link: '/a' });
  assert.deepEqual(await pushesTo(to), []);
  await setModule('push_notifications', true);
  await notify(to, 'answer', from, { link: '/a' });
  assert.equal((await pushesTo(to)).length, 1);
});

test('one push for a burst: the same kind from the same person within two minutes is left out (queue_push)', async () => {
  const to = await person();
  const ana = await person({ name: 'Ana' });
  const bo = await person({ name: 'Bo' });
  await notify(to, 'message', ana, { link: '/messages/1' });
  await notify(to, 'message', ana, { link: '/messages/1' });
  await notify(to, 'message', bo, { link: '/messages/2' });
  await notify(to, 'mention', ana, { link: '/posts' });
  await notify(to, 'event_update', null, { link: '/events' });
  await notify(to, 'event_update', null, { link: '/events' });
  assert.deepEqual((await pushesTo(to)).map((p) => p.body), ['New message from Ana', 'New message from Bo', 'Ana mentioned you', 'An event you\'re going to has changed']);
  // Two minutes later a new one goes out again.
  await w.db.prepare('update push_outbox set created_at = ?2 where profile_id = ?1').bind(to, new Date(Date.now() - 121e3).toISOString()).run();
  await notify(to, 'message', ana, { link: '/messages/1' });
  assert.equal((await pushesTo(to)).length, 5);
});

test('the words in the member’s language while Languages is on, the AI tag always, Someone for a deleted account (push_in_member_language, push_text_in)', async () => {
  const es = await person({ language: 'es' });
  const fr = await person({ language: 'fr' });
  const pt = await person({ language: 'pt' });
  const nl = await person({ language: 'nl' });
  const maya = await person({ name: 'Maya', extra: { is_ai: 1 } });
  const gone = await person({ name: 'Gone Person', extra: { deleted_at: '2026-01-01T00:00:00Z' } });
  for (const to of [es, fr, pt, nl]) await notify(to, 'mention', maya, { link: '/a' });
  for (const to of [es, fr, pt, nl]) await notify(to, 'reply', gone, { link: '/b' });
  const bodies = async (to) => (await pushesTo(to)).map((p) => p.body);
  assert.deepEqual(await bodies(es), ['Maya (IA) te mencionó', 'Alguien respondió a tu publicación']);
  assert.deepEqual(await bodies(fr), ['Maya (IA) vous a mentionné', 'Quelqu\'un a répondu à votre publication']);
  assert.deepEqual(await bodies(pt), ['Maya (IA) mencionou você', 'Alguém respondeu à sua publicação']);
  assert.deepEqual(await bodies(nl), ['Maya (AI) mentioned you', 'Someone replied to your post'], 'a language the site doesn’t speak: English');
  // Languages off: English for everyone.
  await setModule('languages', false);
  const es2 = await person({ language: 'es' });
  await notify(es2, 'mention', maya, { link: '/a' });
  assert.deepEqual(await bodies(es2), ['Maya (AI) mentioned you']);
  await w.db.prepare("delete from community_modules where id = 'languages'").run();
});

test('every kind’s words in every language, as the SQL writes them, match push_text (a long name is cut to 55 and the line to 120)', async () => {
  const long = 'L'.repeat(70);
  const actor = await person({ name: long });
  for (const lang of SITE_LANGS) {
    const to = await person({ language: lang === 'en' ? null : lang });
    // notify.js writes a space_post notification only to members who want Space activity.
    await w.db.prepare('update account_settings set notify_space_activity = 1 where profile_id = ?1').bind(to).run();
    const kinds = [...Object.keys(PUSH_TEXT.en).filter((k) => k !== 'other'), 'something_new'];
    for (const kind of kinds) await notify(to, kind, actor, { link: '/x' });
    const got = (await pushesTo(to)).map((p) => p.body);
    assert.deepEqual(got, kinds.map((k) => pushText(k, { display_name: long, is_ai: false }, lang)), lang);
    assert.ok(got.every((b) => [...b].length <= 120));
    // Not every language starts with the name (Tagalog: "Binanggit ka ni …").
    assert.equal(/L{2,}/.exec(pushText('mention', { display_name: long }, lang))?.[0].length, 55, 'the name is cut to 55 characters');
  }
});

test('LANG-015’s languages: the AI tag and Someone in their words too, a name with a quote or a $, and English when Languages is off', async () => {
  const name = "Zoë $& 'O''Neil'";
  const maya = await person({ name, extra: { is_ai: 1 } });
  const gone = await person({ name: 'Gone', extra: { deleted_at: '2026-01-01T00:00:00Z' } });
  const members = {};
  for (const lang of NEW_LANGS) {
    const to = await person({ language: lang });
    members[lang] = to;
    await notify(to, 'mention', maya, { link: '/a' });
    await notify(to, 'reply', gone, { link: '/b' });
    await notify(to, 'film_award', null, { link: '/c' });
    assert.deepEqual((await pushesTo(to)).map((p) => p.body), [pushText('mention', { display_name: name, is_ai: 1 }, lang), pushText('reply', null, lang), pushText('film_award', null, lang)], lang);
    assert.notEqual(pushText('film_award', null, lang), pushText('film_award', null, 'en'));
  }
  await setModule('languages', false);
  await notify(members.ja, 'answer', gone, { link: '/d' });
  assert.equal((await pushesTo(members.ja)).at(-1).body, 'Someone answered your question');
  await w.db.prepare("delete from community_modules where id = 'languages'").run();
});

test('right after an insert that wrote nothing, nothing is queued; after one that wrote several rows, each gets its push', async () => {
  const to = await person();
  const ana = await person({ name: 'Ana' });
  await notify(to, 'mention', ana, { link: '/one' });
  // A notification to yourself is never written; the push statement must not pick up the one before it.
  await notify(ana, 'mention', ana, { link: '/two' });
  assert.equal((await pushesTo(to)).length, 1);
  assert.deepEqual(await pushesTo(ana), []);
  // An insert ... select writing three notifications at once (as events.js and challenges.js do).
  const a = await person(); const b = await person({ optIn: false }); const c = await person();
  await w.db.batch([
    w.db.prepare(`insert into notifications (profile_id, kind, actor_id, link, created_at)
      select p.id, 'event_update', null, '/events/9', ?4 from profiles p where p.id in (?1, ?2, ?3)`).bind(a, b, c, new Date().toISOString()),
    ...pushForNotificationStatements(env),
  ]);
  assert.equal((await pushesTo(a)).length, 1);
  assert.equal((await pushesTo(b)).length, 0);
  assert.equal((await pushesTo(c)).length, 1);
  assert.equal((await pushesTo(a))[0].body, 'An event you\'re going to has changed');
});

test('for a notification already written, by its id', async () => {
  const to = await person();
  const ana = await person({ name: 'Ana' });
  await w.db.batch([notifyStatement(env, to, 'film_award', ana, { link: '/films/1' })]);
  assert.deepEqual(await pushesTo(to), []);
  const note = await w.db.prepare('select id, kind from notifications where profile_id = ?1').bind(to).first();
  await w.db.batch(pushForNotificationStatements(env, note));
  const [p] = await pushesTo(to);
  assert.equal(p.notification_id, note.id);
  assert.equal(p.body, 'Your film won an award');
  assert.equal(p.link, '/films/1');
});

test('notifyStatements keeps each push right after its own notification, so a batch of several notices pushes each one', async () => {
  const a = await person();
  const b = await person();
  const from = await person({ name: 'Ana Reyes' });
  assert.equal(notifyStatements({ DB: w.db }, a, 'mention', from).length, 1, 'no push statement without the keys');
  await w.db.batch([
    ...notifyStatements(env, a, 'mention', from, { link: '/posts' }),
    ...notifyStatements(env, from, 'mention', from, { link: '/posts' }),
    ...notifyStatements(env, b, 'join_request', from, { link: '/projects/x' }),
  ]);
  assert.equal((await pushesTo(a)).length, 1);
  assert.equal((await pushesTo(b)).length, 1);
  assert.equal((await pushesTo(from)).length, 0, 'never to yourself, and a skipped notice queues nothing');
  assert.equal((await pushesTo(b))[0].link, '/projects/x');
});
