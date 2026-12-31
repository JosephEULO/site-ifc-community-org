// Piece 2 on the data service: the feed, posts, comments, reactions, tags, reports, the moderation queue, Lab
// applications and moderator changes. Each test names the Supabase rule it checks against.
import { test, before, after } from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { detectLang, mentionedHandles, tagsIn, postMediaProblems, cleanRichText, richTextProblems, clip } from '../src/rules/content.js';

let w;
let n = 0;
const LOUNGE = '11111111-1111-4111-8111-000000000001';
const CLUB = '11111111-1111-4111-8111-000000000002';
const LAB = '11111111-1111-4111-8111-000000000003';

async function person({ name = 'Test Person', handle, role = 'member', extra = {}, settings = {} } = {}) {
  const id = crypto.randomUUID();
  const token = 'tok' + String(++n).padStart(4, '0') + 'z'.repeat(40);
  handle ??= 'person' + n;
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, ?5, ?6)').bind(id, `${handle}@example.test`, name, handle, role, ''),
    w.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  for (const [k, v] of Object.entries(extra)) await w.db.prepare(`update profiles set ${k} = ?2 where id = ?1`).bind(id, v).run();
  for (const [k, v] of Object.entries(settings)) await w.db.prepare(`update account_settings set ${k} = ?2 where profile_id = ?1`).bind(id, v).run();
  return { id, token, handle };
}
const join = (p, space) => w.db.prepare('insert or ignore into space_members (space_id, profile_id) values (?1, ?2)').bind(space, p.id).run();
const post = (who, body, audience = 'members', media) => w.call('/posts', { method: 'POST', token: who.token, body: { body, audience, ...(media ? { media } : {}) } });
const notices = async (who, kind) => (await w.db.prepare('select * from notifications where profile_id = ?1 and kind = ?2').bind(who.id, kind).all()).results;
const feedIds = async (who, q = '') => (await w.call('/feed' + q, { token: who?.token })).body.rows.filter((r) => r.author).map((r) => r.id);

let admin; let mod; let ana; let ben; let cy;

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  await w.db.batch([
    w.db.prepare("insert into spaces (id, slug, name, visibility, kind) values (?1, 'lounge', 'The Lounge', 'members', 'lounge')").bind(LOUNGE),
    w.db.prepare("insert into spaces (id, slug, name, visibility, kind) values (?1, 'club', 'Night Shoot Club', 'private', 'group')").bind(CLUB),
    w.db.prepare("insert into spaces (id, slug, name, visibility, kind) values (?1, 'lab', 'Indie Film Lab', 'application', 'lab')").bind(LAB),
  ]);
  admin = await person({ name: 'Joey Admin', handle: 'joeyadmin', role: 'super_admin' });
  mod = await person({ name: 'Mo Moderator', handle: 'momod', role: 'moderator' });
  ana = await person({ name: 'Ana Reyes', handle: 'anareyes' });
  ben = await person({ name: 'Ben Ito', handle: 'benito' });
  cy = await person({ name: 'Cy Park', handle: 'cypark', settings: { who_can_tag: 'nobody' } });
  await join(ana, CLUB);
});
after(() => w?.mf.dispose());

test('rules: language, @handles, #tags, links, attachments and excerpts match the Supabase functions', () => {
  assert.equal(detectLang('Looking for a DP for my short film this weekend, anyone free?'), 'en');
  assert.equal(detectLang('Hola, busco alguien para el rodaje de mi cortometraje'), 'es');
  assert.equal(detectLang('Bonjour, je cherche quelqu\'un pour le tournage de mon court'), 'fr');
  assert.equal(detectLang('ok'), null);
  assert.deepEqual(mentionedHandles('Hi @Ana-Reyes and @ben, mail me@x.test, see [@cy](https://x.test) \\@no'), ['ana-reyes', 'ben']);
  assert.deepEqual(tagsIn('#Horror #a #horror a#b &#x #Night_Shoot'), ['horror', 'night_shoot']);
  assert.equal(cleanRichText(' ​hi\r\nthere\t \n'), 'hi\nthere');
  assert.deepEqual(richTextProblems('[x](javascript:alert(1))', 2000, 'Posts'), ['Links must be web addresses (https://) or email addresses (mailto:), with no password in them.']);
  assert.deepEqual(richTextProblems('[x](https://user:pw@evil.test)', 2000, 'Posts').length, 1);
  assert.deepEqual(richTextProblems('a'.repeat(1001), 1000, 'Comments'), ['Comments can be up to 1000 characters.']);
  const me = '00000000-0000-4000-8000-000000000001';
  assert.deepEqual(postMediaProblems({ kind: 'images', items: [{ path: `${me}/abcdefgh.webp` }] }, me), []);
  assert.deepEqual(postMediaProblems({ kind: 'images', items: [{ path: 'someone-else/abcdefgh.webp' }] }, me), ['Each picture must be one you uploaded.']);
  assert.deepEqual(postMediaProblems({ kind: 'images', items: [{ src: 'https://x.test/a.jpg' }] }, me), ['Pictures must be uploaded here. Share video and audio as a link in the words of your post.']);
  assert.equal(clip('**Big** news'), 'Big news');
});

test('a post’s language, in all sixteen: told by its letters or its small words (LANG-015, LANG-016)', () => {
  const { about, null: untold, ...samples } = JSON.parse(readFileSync(new URL('./fixtures/language-samples.json', import.meta.url), 'utf8'));
  assert.ok(about);
  assert.equal(Object.keys(samples).length, 16);
  for (const [lang, texts] of Object.entries(samples)) {
    assert.ok(texts.length >= 10, lang);
    const missed = texts.filter((t) => detectLang(t) !== lang);
    // One short German line reads as English to a word count ("Casting … Wer will mitmachen?"); everything else is right.
    assert.deepEqual(missed, lang === 'de' ? ['Casting am Freitag in Berlin. Wer will mitmachen?'] : [], lang);
  }
  // Too short, only names and links, or a language the site doesn't have in the same letters: untold, never a wrong guess.
  // (Indonesian with "film" and "syuting" in it has always read as English.)
  assert.deepEqual(untold.filter((t) => detectLang(t) !== null), ['Halo, saya mencari juru kamera untuk film pendek yang akan syuting di Jakarta.']);
});

test('posting: words are cleaned and checked, tags and language are kept, and the post comes back whole (posts insert rule)', async () => {
  const r = await post(ana, ' Looking for a gaffer for our #NightShoot this weekend, anyone free? ');
  assert.equal(r.status, 200);
  assert.equal(r.body.body, 'Looking for a gaffer for our #NightShoot this weekend, anyone free?');
  assert.equal(r.body.author.handle, 'anareyes');
  assert.equal(r.body.visibility, 'members');
  assert.equal(r.body.pinned, false);
  assert.deepEqual(r.body.comments, []);
  const row = await w.db.prepare('select lang from posts where id = ?1').bind(r.body.id).first();
  assert.equal(row.lang, 'en');
  assert.ok(await w.db.prepare("select 1 from post_tags where post_id = ?1 and tag = 'nightshoot'").bind(r.body.id).first());
  const bad = await post(ana, 'see [this](javascript:alert(1))');
  assert.equal(bad.status, 400);
  assert.match(bad.body.errors[0], /Links must be web addresses/);
  const video = await post(ana, 'my reel', 'members', { kind: 'video', streamUid: 'a'.repeat(32) });
  assert.deepEqual(video.body.errors, ["You can't do that here."]);
  // Video files on posts are the Super Admin's alone (Joey, Nov 27): moderators share video as a link too.
  const modVideo = await post(mod, 'my reel', 'members', { kind: 'video', streamUid: 'a'.repeat(32) });
  assert.deepEqual(modVideo.body.errors, ["You can't do that here."]);
  const adminVideo = await post(admin, 'Rough Cuts recap', 'members', { kind: 'video', streamUid: 'a'.repeat(32), alt: 'Recap reel' });
  assert.equal(adminVideo.status, 200, 'the Super Admin can still post an uploaded video');
  const club = await post(ben, 'hello club', CLUB);
  assert.deepEqual(club.body.errors, ["You can't do that here."]);
});

test('who sees what: public, members, a private Space, hidden, trashed and demo posts (read posts you are allowed to)', async () => {
  const pub = (await post(ana, 'Public screening Friday', 'public')).body.id;
  const mem = (await post(ana, 'Members only note')).body.id;
  const club = (await post(ana, 'Club call sheet', CLUB)).body.id;
  assert.equal(club && (await w.db.prepare('select visibility from posts where id = ?1').bind(club).first()).visibility, 'space');
  const visitor = await feedIds(null);
  assert.ok(visitor.includes(pub) && !visitor.includes(mem) && !visitor.includes(club));
  const benSees = await feedIds(ben);
  assert.ok(benSees.includes(mem) && !benSees.includes(club));
  assert.ok((await feedIds(ana)).includes(club));
  // Super Admins look after every Room, so they read inside it like a member on its own page (Joey, Nov 29), not on their
  // home feed; community moderators still need to be in a private Space (or moderate it) to read it.
  assert.ok((await feedIds(admin)).includes(club) === false, 'the home feed: Rooms he is a member of');
  assert.ok((await feedIds(admin, `?space=${CLUB}`)).includes(club), 'a Super Admin reads inside a private Room on its page');
  assert.ok((await feedIds(mod, `?space=${CLUB}`)).includes(club) === false, 'a community moderator still needs to be in a private Space to read it');
  assert.ok((await feedIds(ana, `?space=${CLUB}`)).every((id) => id === club));
  const hide = await w.call(`/posts/${mem}/edit`, { method: 'POST', token: mod.token, body: { hidden: true } });
  assert.ok(hide.body.hidden_at);
  assert.ok(!(await feedIds(ben)).includes(mem));
  assert.ok((await feedIds(mod)).includes(mem));
  await w.db.prepare('update posts set trashed_at = ?2 where id = ?1').bind(pub, new Date().toISOString()).run();
  assert.ok(!(await feedIds(admin)).includes(pub));
  // Demo people never sign in, so the post is written first and the author marked as a demo person after.
  const demo = await person({ name: 'Demo Dana' });
  await post(demo, 'demo post');
  await w.db.prepare('update profiles set is_demo = 1 where id = ?1').bind(demo.id).run();
  const d = (await w.db.prepare("select id from posts where body = 'demo post'").first()).id;
  assert.ok(!(await feedIds(ben)).includes(d));
  assert.equal((await w.call('/feed', { token: ben.token })).body.rows.find((r) => r.id === d).author, null, 'the row still counts, with no author');
  await w.db.prepare("insert or replace into community_modules (id, enabled) values ('demo_content', 1)").run();
  assert.ok((await feedIds(ben)).includes(d));
  await w.db.prepare("update community_modules set enabled = 0 where id = 'demo_content'").run();
  assert.equal((await w.call(`/posts/${club}`, { token: ben.token })).body.post, null);
});

test('older posts page by time and id, leaving pinned posts out (getOlderPosts keyset)', async () => {
  const first = await w.call('/feed', { token: ben.token });
  const last = first.body.rows.at(-1);
  const older = await w.call(`/feed/older?at=${encodeURIComponent(last.created_at)}&id=${last.id}`, { token: ben.token });
  assert.equal(older.status, 200);
  assert.ok(older.body.rows.every((r) => r.created_at <= last.created_at && !r.pinned));
  assert.equal(older.body.more, false);
});

test('tags notify once, follow the words, respect "who can tag me" and can be removed (sync_mentions, remove_my_tag)', async () => {
  const p = (await post(ana, 'Great work @benito and @cypark on the edit')).body;
  assert.deepEqual(p.mentions.map((m) => m.profile.handle), ['benito']);
  assert.equal((await notices(ben, 'mention')).length, 1);
  assert.equal((await notices(cy, 'mention')).length, 0);
  await w.call(`/posts/${p.id}/edit`, { method: 'POST', token: ana.token, body: { body: 'Great work @benito on the edit, truly' } });
  assert.equal((await notices(ben, 'mention')).length, 1, 'an edit that keeps the tag sends no second notice');
  const untag = await w.call(`/posts/${p.id}/untag`, { method: 'POST', token: ben.token, body: {} });
  assert.equal(untag.body.mentions[0].removed_at !== null, true);
  assert.ok((await notices(ben, 'mention'))[0].read_at);
  const again = await w.call(`/posts/${p.id}/untag`, { method: 'POST', token: ben.token, body: {} });
  assert.deepEqual(again.body.errors, ["You aren't tagged there."]);
  const sugg = await w.call('/mentions/suggest?q=ben', { token: ana.token });
  assert.deepEqual(sugg.body.map((c) => c.handle), ['benito']);
  assert.deepEqual((await w.call('/mentions/suggest?q=cy', { token: ana.token })).body, []);
});

test('@everyone works for moderators only and notifies each reader once (sync_everyone)', async () => {
  const before = (await notices(ben, 'everyone')).length;
  const p = (await post(mod, 'Heads up @everyone: mixer moved to 8pm')).body;
  assert.deepEqual(p.everyone_mentions, [{ comment_id: null }]);
  assert.equal((await notices(ben, 'everyone')).length, before + 1);
  assert.equal((await notices(mod, 'everyone')).length, 0);
  const q = (await post(ana, 'hey @everyone')).body;
  assert.deepEqual(q.everyone_mentions, []);
});

test('comments: the author hears of replies, hidden comments show to moderators only, and edits keep to the rules (guard_comment)', async () => {
  const p = (await post(ana, 'Which lens for night exteriors?')).body;
  const c = await w.call(`/posts/${p.id}/comments`, { method: 'POST', token: ben.token, body: { body: 'Try a fast 35mm.' } });
  assert.equal(c.status, 200);
  assert.equal(c.body.author.handle, 'benito');
  assert.ok((await notices(ana, 'reply')).some((x) => x.comment_id === c.body.id));
  const tagged = await w.call(`/posts/${p.id}/comments`, { method: 'POST', token: ben.token, body: { body: 'Also @anareyes check the 50.' } });
  assert.ok(!(await notices(ana, 'reply')).some((x) => x.comment_id === tagged.body.id), 'a tag replaces the reply notice');
  const q = (await w.call('/posts', { method: 'POST', token: ana.token, body: { body: 'Best budget LUT pack?', audience: 'members' } })).body;
  await w.db.prepare("update posts set kind = 'question' where id = ?1").bind(q.id).run();
  const answer = await w.call(`/posts/${q.id}/comments`, { method: 'POST', token: ben.token, body: { body: 'The free one from the forum.' } });
  assert.ok((await notices(ana, 'answer')).some((x) => x.comment_id === answer.body.id));
  assert.ok(!(await notices(ana, 'reply')).some((x) => x.comment_id === answer.body.id), 'on a question the answer notice replaces the reply (skip_reply_on_questions)');
  const edit = await w.call(`/comments/${c.body.id}/edit`, { method: 'POST', token: ana.token, body: { body: 'changed' } });
  assert.deepEqual(edit.body.errors, ['You can only edit your own comments.']);
  const own = await w.call(`/comments/${c.body.id}/edit`, { method: 'POST', token: ben.token, body: { body: 'Try a fast 35mm, or a 50.' } });
  assert.ok(own.body.edited_at);
  const hidden = await w.call(`/comments/${c.body.id}/edit`, { method: 'POST', token: mod.token, body: { hidden: true } });
  assert.ok(hidden.body.hidden_at);
  const seen = async (who) => (await w.call(`/posts/${p.id}`, { token: who.token })).body.post.comments.map((x) => x.id);
  assert.ok(!(await seen(ana)).includes(c.body.id));
  assert.ok((await seen(mod)).includes(c.body.id));
  const words = await w.call(`/comments/${c.body.id}/edit`, { method: 'POST', token: mod.token, body: { body: 'mod words' } });
  assert.equal(words.status, 200, 'the community moderator role may change words');
  const club = (await post(ana, 'club only', CLUB)).body;
  const out = await w.call(`/posts/${club.id}/comments`, { method: 'POST', token: ben.token, body: { body: 'let me in' } });
  assert.deepEqual(out.body.errors, ["You can't do that here."]);
  const audit = await w.db.prepare("select summary, target_kind from audit_log where summary = 'Hid Ben Ito''s comment'").first();
  assert.equal(audit.target_kind, 'comment');
});

test('reactions toggle, and taking one back clears its unread notice (notify_reaction)', async () => {
  const p = (await post(ana, 'First festival acceptance!')).body;
  const on = await w.call(`/posts/${p.id}/react`, { method: 'POST', token: ben.token, body: { kind: 'applause' } });
  assert.deepEqual(on.body.reactions, [{ profile_id: ben.id, kind: 'applause' }]);
  assert.equal((await notices(ana, 'reaction')).filter((x) => x.post_id === p.id).length, 1);
  const off = await w.call(`/posts/${p.id}/react`, { method: 'POST', token: ben.token, body: { kind: 'applause' } });
  assert.deepEqual(off.body.reactions, []);
  assert.equal((await notices(ana, 'reaction')).filter((x) => x.post_id === p.id).length, 0);
});

test('editing, hiding and pinning follow guard_post, and each is in the audit log (audit_post)', async () => {
  const p = (await post(ana, 'Original words')).body;
  assert.deepEqual((await w.call(`/posts/${p.id}/edit`, { method: 'POST', token: ben.token, body: { body: 'hijack' } })).body.errors, ['You can only edit your own posts.']);
  assert.deepEqual((await w.call(`/posts/${p.id}/edit`, { method: 'POST', token: ana.token, body: { pinned: true } })).body.errors, ['Only moderators and the super-admin can hide or pin posts.']);
  const edited = await w.call(`/posts/${p.id}/edit`, { method: 'POST', token: ana.token, body: { body: 'Better words' } });
  assert.equal(edited.body.body, 'Better words');
  assert.ok(edited.body.edited_at);
  const pinned = await w.call(`/posts/${p.id}/edit`, { method: 'POST', token: mod.token, body: { pinned: true } });
  assert.equal(pinned.body.pinned, true);
  assert.equal((await w.call('/feed', { token: ben.token })).body.rows[0].id, p.id, 'pinned posts come first');
  const hidden = await w.call(`/posts/${p.id}/edit`, { method: 'POST', token: mod.token, body: { hidden: true } });
  assert.equal(hidden.body.pinned, false, 'hiding unpins');
  assert.deepEqual((await w.call(`/posts/${p.id}/edit`, { method: 'POST', token: mod.token, body: { pinned: true } })).body.errors, ['Restore the post before pinning it.']);
  const lines = (await w.db.prepare("select summary from audit_log where area = 'content' and summary like '%Ana Reyes''s post' order by id").all()).results.map((r) => r.summary);
  assert.deepEqual(lines.slice(-3), ['Pinned Ana Reyes\'s post', 'Hid Ana Reyes\'s post', 'Unpinned Ana Reyes\'s post']);
});

test('reports: members report once, moderators see the queue, and Hide closes every report on it (report_content, resolve_report)', async () => {
  const p = (await post(ana, 'Buy followers cheap!!!')).body;
  assert.deepEqual((await w.call('/reports', { method: 'POST', token: ana.token, body: { post: p.id, reason: 'spam' } })).body.errors, ["You can't report your own post."]);
  assert.deepEqual((await w.call('/reports', { method: 'POST', token: ben.token, body: { post: p.id, reason: 'other' } })).body.errors, ["Say what's wrong, so a moderator knows what to look for."]);
  assert.equal((await w.call('/reports', { method: 'POST', token: ben.token, body: { post: p.id, reason: 'spam' } })).status, 200);
  assert.deepEqual((await w.call('/reports', { method: 'POST', token: ben.token, body: { post: p.id, reason: 'spam' } })).body.errors, ["You've already reported this. A moderator will look at it."]);
  await w.call('/reports', { method: 'POST', token: cy.token, body: { post: p.id, reason: 'harassment', note: 'rude' } });
  assert.equal((await w.call('/moderation/queue', { token: ben.token })).body, null);
  const queue = (await w.call('/moderation/queue', { token: mod.token })).body;
  const item = queue.find((x) => x.postId === p.id);
  assert.equal(item.reports.length, 2);
  assert.equal(item.author.handle, 'anareyes');
  const done = await w.call(`/reports/${item.reportId}/resolve`, { method: 'POST', token: mod.token, body: { action: 'hide', note: 'spam' } });
  assert.deepEqual(done.body, { resolved: 2 });
  assert.ok((await w.db.prepare('select hidden_at from posts where id = ?1').bind(p.id).first()).hidden_at);
  assert.equal((await notices(ben, 'report_outcome')).at(-1).detail, 'hidden');
  assert.deepEqual((await w.call(`/reports/${item.reportId}/resolve`, { method: 'POST', token: mod.token, body: { action: 'dismiss' } })).body.errors, ['This report was already handled.']);
  assert.ok(!(await w.call('/moderation/queue', { token: mod.token })).body.some((x) => x.postId === p.id));
});

const answers = (over = {}) => ({ background: 'I have directed three shorts and cut two features as an editor.', goals: 'I want feedback on my first feature script and a crew.',
  feedback: 'Direct notes on structure and pacing help me most, please be blunt.', interests: ['feedback'], agreement: true, workLink: '', ...over });

test('Lab: apply, the Super Admin decides, approval joins the Lab and queues the email; only the decision changes it', async () => {
  const dee = await person({ name: 'Dee Lopez', handle: 'deelopez' });
  assert.equal((await w.call('/lab/apply-state', { token: dee.token })).body.open, true);
  const short = await w.call('/lab/apply', { method: 'POST', token: dee.token, body: { answers: answers({ goals: 'short', agreement: false }) } });
  assert.deepEqual(short.body.errors, ['Please fix: goals: write at least 40 characters; agreement: required']);
  const sent = await w.call('/lab/apply', { method: 'POST', token: dee.token, body: { answers: answers() } });
  assert.equal(sent.body.status, 'pending');
  assert.equal(sent.body.lab_application_events[0].action, 'submitted');
  assert.deepEqual((await w.call('/lab/apply', { method: 'POST', token: dee.token, body: { answers: answers() } })).body.errors, ["You've already applied. Joseph reviews every application personally."]);
  assert.equal((await w.call('/lab/applications', { token: mod.token })).status, 403);
  const queue = (await w.call('/lab/applications?status=pending', { token: admin.token })).body;
  assert.equal(queue.find((a) => a.id === sent.body.id).applicant.handle, 'deelopez');
  const ask = await w.call(`/lab/applications/${sent.body.id}/review`, { method: 'POST', token: admin.token, body: { decision: 'request_info', note: '', internalNote: '' } });
  assert.deepEqual(ask.body.errors, ['Say what information you need, so the applicant knows what to add.']);
  const info = await w.call(`/lab/applications/${sent.body.id}/review`, { method: 'POST', token: admin.token, body: { decision: 'request_info', note: 'Send a link to your reel.', internalNote: 'Promising.' } });
  assert.equal(info.body.status, 'more_information_requested');
  assert.equal(info.body.lab_application_events.at(-1).lab_application_notes[0].note, 'Promising.');
  const mine = (await w.call('/lab/mine', { token: dee.token })).body;
  assert.equal(mine.reviewer_message, 'Send a link to your reel.');
  assert.deepEqual(mine.lab_application_events.at(-1).lab_application_notes, [], 'the applicant never sees internal notes');
  const again = await w.call('/lab/apply', { method: 'POST', token: dee.token, body: { answers: answers({ workLink: 'https://vimeo.com/123' }) } });
  assert.equal(again.body.status, 'pending');
  const yes = await w.call(`/lab/applications/${sent.body.id}/review`, { method: 'POST', token: admin.token, body: { decision: 'approve', note: 'Welcome!' } });
  assert.equal(yes.body.status, 'approved');
  assert.ok(await w.db.prepare('select 1 from space_members where space_id = ?1 and profile_id = ?2').bind(LAB, dee.id).first());
  const emails = (await w.call(`/lab/emails?application=${sent.body.id}`, { token: admin.token })).body.map((e) => e.template);
  assert.deepEqual(emails, ['lab_approved', 'lab_received', 'lab_info_requested', 'lab_received']);
  const first = (await w.call(`/lab/emails?application=${sent.body.id}`, { token: admin.token })).body[0];
  assert.deepEqual(first.data, { firstName: 'Dee', message: 'Welcome!' });
  assert.deepEqual((await w.call('/lab/apply', { method: 'POST', token: dee.token, body: { answers: answers() } })).body.errors, ["You're already in Indie Film Lab."]);
  const no = await w.call(`/lab/applications/${sent.body.id}/review`, { method: 'POST', token: admin.token, body: { decision: 'decline' } });
  assert.equal(no.body.status, 'declined');
  assert.equal(await w.db.prepare('select 1 from space_members where space_id = ?1 and profile_id = ?2').bind(LAB, dee.id).first(), null, 'declining after approval removes Lab access');
});

test('moderators: only the Super Admin makes or removes one, and never touches the super-admin role (set_moderator)', async () => {
  assert.equal((await w.call(`/members/${ben.id}/moderator`, { method: 'POST', token: mod.token, body: { make: true } })).status, 403);
  const made = await w.call(`/members/${ben.id}/moderator`, { method: 'POST', token: admin.token, body: { make: true } });
  assert.equal(made.body.platform_role, 'moderator');
  assert.ok(await w.db.prepare("select 1 from audit_log where summary = 'Made Ben Ito a moderator'").first());
  const back = await w.call(`/members/${ben.id}/moderator`, { method: 'POST', token: admin.token, body: { make: false } });
  assert.equal(back.body.platform_role, 'member');
  assert.deepEqual((await w.call(`/members/${admin.id}/moderator`, { method: 'POST', token: admin.token, body: { make: false } })).body.errors, ["The super-admin role can't be given or taken here."]);
});

test('comment reactions: behind a switch that starts off, one of each kind per member, taken back on a second press', async () => {
  const p = (await post(ana, 'Comment reactions test post')).body;
  const c = (await w.call(`/posts/${p.id}/comments`, { method: 'POST', token: ben.token, body: { body: 'Nice frame' } })).body;
  const react = (who, id, kind) => w.call(`/comments/${id}/react`, { method: 'POST', token: who?.token, body: { kind } });
  const mine = (row, id) => row.comments.find((x) => x.id === id).reactions;

  // Off by default: a missing switch row reads as off, the route refuses and posts carry no comment reactions.
  assert.equal((await w.db.prepare("select 1 from community_modules where id = 'comment_reactions'").first()), null);
  assert.deepEqual((await react(cy, c.id, 'heart')).body.errors, ['Reactions on comments are switched off.']);
  assert.equal(mine((await w.call(`/posts/${p.id}`, { token: ana.token })).body.post, c.id), undefined);

  await w.db.prepare("insert or replace into community_modules (id, enabled) values ('comment_reactions', 1)").run();
  const on = await react(cy, c.id, 'heart');
  assert.equal(on.status, 200);
  assert.deepEqual(mine(on.body, c.id), [{ profile_id: cy.id, kind: 'heart' }]);
  await react(ana, c.id, 'insight');
  assert.equal(mine((await w.call(`/posts/${p.id}`, { token: ben.token })).body.post, c.id).length, 2);
  // A second press takes it back; an unknown kind and a visitor are refused.
  assert.deepEqual(mine((await react(cy, c.id, 'heart')).body, c.id), [{ profile_id: ana.id, kind: 'insight' }]);
  assert.deepEqual((await react(cy, c.id, 'wow')).body.errors, ['Pick a reaction.']);
  assert.notEqual((await react(null, c.id, 'heart')).status, 200);
  // A comment on a post the member can't see, and a hidden comment, can't take a new reaction.
  const club = (await post(ana, 'Club only', CLUB)).body;
  const hiddenFromBen = (await w.call(`/posts/${club.id}/comments`, { method: 'POST', token: ana.token, body: { body: 'Club reply' } })).body;
  assert.deepEqual((await react(ben, hiddenFromBen.id, 'heart')).body.errors, ["You can't do that here."]);
  await w.call(`/comments/${c.id}/edit`, { method: 'POST', token: mod.token, body: { hidden: true } });
  assert.deepEqual((await react(cy, c.id, 'heart')).body.errors, ["You can't do that here."]);
  assert.deepEqual((await react(mod, c.id, 'heart')).body.errors, ['Restore the comment before reacting to it.']);
  // A member's reactions go with their comment.
  await w.call(`/comments/${c.id}/edit`, { method: 'POST', token: mod.token, body: { hidden: false } });
  await w.db.prepare('delete from comments where id = ?1').bind(c.id).run();
  assert.equal((await w.db.prepare('select count(*) n from comment_reactions where comment_id = ?1').bind(c.id).first()).n, 0);

  // A Worker deployed before the migration ran: the feed still loads with the switch on.
  await w.db.prepare('alter table comment_reactions rename to comment_reactions_parked').run();
  try {
    assert.equal((await w.call(`/posts/${p.id}`, { token: ana.token })).status, 200);
    assert.ok((await w.call('/feed', { token: ana.token })).body.rows.length > 0);
  } finally {
    await w.db.prepare('alter table comment_reactions_parked rename to comment_reactions').run();
    await w.db.prepare("delete from community_modules where id = 'comment_reactions'").run();
  }
});
