// Send Feedback card (FEEDBACK-001, migrations/0066_feedback_card.sql, src/modules/feedbackCard.js). One card for a bug, an
// idea or a question, filed into the stores the team already reads: bug_reports, feature_suggestions and a support chat.
// Starts off (404 module_off). The sign-in email is read from the member's session, never from the request; the page and
// browser errors are trimmed and redacted; one PNG, JPEG or WebP screenshot of the member's own, up to 3 MB.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { cleanErrors, cleanPage, redact } from '../src/modules/feedbackCard.js';

let w;
let n = 0;
async function person(role = 'member', worker = w) {
  const id = crypto.randomUUID();
  const token = 'tok-fc' + String(++n).padStart(4, '0') + 'e'.repeat(40);
  await worker.db.batch([
    worker.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, ?5, '')")
      .bind(id, `fc${n}@example.test`, `Card Person ${n}`, `fcperson${n}`, role),
    worker.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return { id, token, email: `fc${n}@example.test` };
}
const send = (who, body, worker = w) => worker.call('/feedback/send', { method: 'POST', token: who?.token, body });
const switchTo = (on, worker = w) => worker.db.prepare("update community_modules set enabled = ?1 where id = 'feedback_card'").bind(on ? 1 : 0).run();
const shot = (who, extra = {}) => ({ path: `${who.id}/cardshot0001.webp`, mime: 'image/png', size: 200_000, name: 'screen.png', ...extra });
const teamSize = async () => (await w.db.prepare("select count(*) as n from profiles where platform_role in ('moderator', 'super_admin') and deleted_at is null and trashed_at is null and is_ai = 0").first()).n;
const context = async (kind, id) => w.db.prepare('select * from feedback_card_context where kind = ?1 and item_id = ?2').bind(kind, id).first();

let ann; let ben; let mod; let boss;
before(async () => {
  w = await startWorker();
  ann = await person();
  ben = await person();
  mod = await person('moderator');
  boss = await person('super_admin');
});
after(async () => { await w?.mf.dispose(); });

test('the switch starts off: sending is 404 module_off, for the team too', async () => {
  assert.equal((await w.db.prepare("select enabled from community_modules where id = 'feedback_card'").first()).enabled, 0);
  for (const who of [ann, mod]) {
    const r = await send(who, { type: 'bug', message: 'Broken' });
    assert.deepEqual([r.status, r.body.error], [404, 'module_off']);
  }
  const c = await w.call(`/feedback/context/bug/${crypto.randomUUID()}`, { token: mod.token });
  assert.deepEqual([c.status, c.body.error], [404, 'module_off']);
});

test('on: signed out is refused', async () => {
  await switchTo(true);
  assert.equal((await send(null, { type: 'bug', message: 'Broken' })).status, 401);
});

test('validation: a type, a message of 1 to 2,000 characters', async () => {
  assert.equal((await send(ann, { type: 'rant', message: 'x' })).status, 400);
  assert.equal((await send(ann, { message: 'x' })).status, 400);
  assert.equal((await send(ann, { type: 'bug', message: '   ' })).status, 400);
  assert.equal((await send(ann, { type: 'bug', message: 'é'.repeat(2001) })).status, 400);
  assert.equal((await send(ann, { type: 'idea', message: 'é'.repeat(2000) })).status, 200, 'exactly 2,000 is fine');
});

test('a bug goes to bug_reports with the page, the screenshot and the team email; the email comes from the session', async () => {
  const before = (await w.db.prepare("select count(*) as n from email_outbox where template = 'bug_report'").first()).n;
  const r = await send(ann, {
    type: 'bug', message: 'The Save button does nothing.', page: '/settings?token=abc#x',
    errors: ['TypeError: x is undefined at https://ifc.example/app.js?v=1', 'Bearer abc.def.ghi failed'],
    screenshot: shot(ann), email: 'someone-else@example.test',
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.kind, 'bug');
  const row = await w.db.prepare('select reporter_id, what_happened, where_seen, status from bug_reports where id = ?1').bind(r.body.id).first();
  assert.deepEqual({ ...row }, { reporter_id: ann.id, what_happened: 'The Save button does nothing.', where_seen: '/settings', status: 'new' });
  assert.equal((await w.db.prepare('select count(*) as n from bug_report_screenshots where bug_id = ?1').bind(r.body.id).first()).n, 1);
  assert.equal((await w.db.prepare("select count(*) as n from feedback_files where item_kind = 'bug' and item_id = ?1").bind(r.body.id).first()).n, 1);
  assert.equal((await w.db.prepare("select count(*) as n from email_outbox where template = 'bug_report'").first()).n, before + (await teamSize()), 'one email to each of the team');
  const ctx = await context('bug', r.body.id);
  assert.equal(ctx.email, ann.email, 'the sign-in email, read on the server');
  assert.equal(ctx.page, '/settings', 'no query string or fragment');
  const errors = JSON.parse(ctx.errors);
  assert.equal(errors.length, 2);
  assert.ok(!errors.join(' ').includes('?v=1'));
  assert.ok(!errors.join(' ').includes('abc.def.ghi'));
  assert.equal(ctx.screenshot_path, shot(ann).path);
});

test('an idea goes to feature_suggestions (area other, the first line as its title)', async () => {
  const r = await send(ben, { type: 'idea', message: 'Dark mode for the feed\nIt would be easier at night.', page: '/feed' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const row = await w.db.prepare('select author_id, area, title, body, status from feature_suggestions where id = ?1').bind(r.body.id).first();
  assert.deepEqual({ ...row }, { author_id: ben.id, area: 'other', title: 'Dark mode for the feed', body: 'Dark mode for the feed\nIt would be easier at night.', status: 'new' });
  assert.equal((await context('idea', r.body.id)).email, ben.email);
});

test('a question opens a support chat that asks for a person, in the Support inbox, and emails the team', async () => {
  const before = (await w.db.prepare("select count(*) as n from email_outbox where template = 'support_person'").first()).n;
  const r = await send(ben, { type: 'question', message: 'How do I change my handle?', page: '/settings', screenshot: shot(ben, { mime: 'image/jpeg', path: `${ben.id}/cardshot0002.jpg` }) });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const chat = await w.db.prepare('select member_id, subject, wants_person, helper_paused, status from support_conversations where id = ?1').bind(r.body.id).first();
  assert.deepEqual({ ...chat }, { member_id: ben.id, subject: 'How do I change my handle?', wants_person: 1, helper_paused: 1, status: 'open' });
  const msg = await w.db.prepare('select author_kind, body from support_messages where conversation_id = ?1').bind(r.body.id).first();
  assert.deepEqual({ ...msg }, { author_kind: 'member', body: 'How do I change my handle?' });
  assert.equal((await w.db.prepare("select count(*) as n from email_outbox where template = 'support_person'").first()).n, before + (await teamSize()), 'one email to each of the team');
  // The member sees it among their own chats.
  const mine = await w.call('/support/chats', { token: ben.token });
  assert.equal(mine.status, 200);
  assert.ok(JSON.stringify(mine.body).includes(r.body.id));
});

test('a screenshot that is not a PNG, JPEG or WebP, over 3 MB, or not the member’s own is refused', async () => {
  assert.equal((await send(ann, { type: 'bug', message: 'x', screenshot: shot(ann, { mime: 'image/gif' }) })).status, 400, 'gif');
  assert.equal((await send(ann, { type: 'bug', message: 'x', screenshot: shot(ann, { mime: 'application/pdf', path: `${ann.id}/cardshot0003.pdf` }) })).status, 400, 'pdf');
  assert.equal((await send(ann, { type: 'bug', message: 'x', screenshot: shot(ann, { size: 3 * 1024 * 1024 + 1 }) })).status, 400, 'oversize');
  assert.equal((await send(ann, { type: 'bug', message: 'x', screenshot: shot(ann, { size: 0 }) })).status, 400, 'empty');
  assert.equal((await send(ann, { type: 'bug', message: 'x', screenshot: shot(ben) })).status, 400, 'someone else’s');
  assert.equal((await send(ann, { type: 'bug', message: 'x', screenshot: shot(ann, { path: `${ann.id}/../x/cardshot0001.webp` }) })).status, 400, 'a path trick');
  assert.equal((await send(ann, { type: 'bug', message: 'x', screenshot: 'nope' })).status, 400);
  assert.equal((await send(ann, { type: 'bug', message: 'x', screenshot: shot(ann) })).status, 400, 'already attached to another item');
  assert.equal((await send(ann, { type: 'bug', message: 'x', screenshot: shot(ann, { size: 3 * 1024 * 1024, path: `${ann.id}/cardshot0009.png` }) })).status, 200, 'exactly 3 MB is fine');
});

test('what was sent with it: the team reads it, members do not; the email is for the Super Admin only', async () => {
  const r = await send(ann, { type: 'question', message: 'Where are my drafts?', page: '/posts', errors: ['TypeError: x is undefined'] });
  // A member, even the sender, gets 403.
  assert.equal((await w.call(`/feedback/context/question/${r.body.id}`, { token: ann.token })).status, 403);
  assert.equal((await w.call(`/feedback/context/question/${r.body.id}`, { token: ben.token })).status, 403);
  // A moderator sees the page and the redacted errors, but not the email.
  const c = await w.call(`/feedback/context/question/${r.body.id}`, { token: mod.token });
  assert.equal(c.status, 200);
  assert.equal(c.body.page, '/posts');
  assert.equal(c.body.email, null);
  assert.ok(!JSON.stringify(c.body).includes(ann.email), 'the email appears nowhere in a moderator’s answer');
  assert.deepEqual(c.body.errors, ['TypeError: x is undefined']);
  assert.equal(c.body.screenshot, null);
  // The Super Admin sees the sign-in email too.
  const s = await w.call(`/feedback/context/question/${r.body.id}`, { token: boss.token });
  assert.equal(s.status, 200);
  assert.equal(s.body.email, ann.email);
  // Something filed another way: null.
  assert.equal((await w.call(`/feedback/context/bug/${crypto.randomUUID()}`, { token: mod.token })).body, null);
});

test('the team may read a question’s screenshot (media rules), another member may not', async () => {
  const path = `${ben.id}/cardshot0002.jpg`;
  const canRead = async (who) => (await w.call('/media/can-read', { method: 'POST', token: who.token, body: { bucket: 'post-images', path } })).body.allowed;
  assert.equal(await canRead(mod), true, 'the team');
  assert.equal(await canRead(ben), true, 'its owner');
  assert.equal(await canRead(ann), false, 'another member');
});

test('switched back off: 404 module_off again', async () => {
  await switchTo(false);
  assert.equal((await send(ann, { type: 'idea', message: 'x' })).status, 404);
  await switchTo(true);
});

test('redaction keeps tokens, emails and query strings out', () => {
  const line = redact('fail https://a.example/p?access_token=zzz Bearer qqq me@example.test eyJabc.eyJdef.sig password=hunter2 ' + 'k'.repeat(30));
  for (const bad of ['zzz', 'qqq', 'me@example.test', 'eyJabc', 'hunter2', 'k'.repeat(30)]) assert.ok(!line.includes(bad), bad);
  assert.equal(cleanPage('https://evil.example/x'), '');
  assert.equal(cleanPage('//evil.example/x'), '');
  assert.equal(cleanPage('/people/someone?x=1'), '/people/someone');
  assert.deepEqual(cleanErrors(['1', '2', '3', '4', '5', '6', 7, { a: 1 }]), ['2', '3', '4', '5', '6']);
  assert.equal(cleanErrors(['x'.repeat(1000)])[0].length <= 300, true);
});

test('with the media bucket bound, the stored screenshot must be there and within 3 MB', async () => {
  const w2 = await startWorker({ r2: ['MEDIA'] });
  try {
    await w2.db.prepare("update community_modules set enabled = 1 where id = 'feedback_card'").run();
    const cat = await person('member', w2);
    const media = await w2.mf.getR2Bucket('MEDIA');
    assert.equal((await send(cat, { type: 'bug', message: 'x', screenshot: shot(cat) }, w2)).status, 400, 'not uploaded');
    await media.put(`post-images/${shot(cat).path}`, new Uint8Array(1000));
    assert.equal((await send(cat, { type: 'bug', message: 'x', screenshot: shot(cat) }, w2)).status, 200);
    const big = shot(cat, { path: `${cat.id}/cardshotbig1.webp` });
    await media.put(`post-images/${big.path}`, new Uint8Array(3 * 1024 * 1024 + 10));
    assert.equal((await send(cat, { type: 'bug', message: 'x', screenshot: big }, w2)).status, 400, 'stored file too big');
  } finally { await w2.mf.dispose(); }
});
