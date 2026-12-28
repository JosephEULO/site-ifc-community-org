// Report a bug upgrade and Suggest a feature (migrations/0055_feedback_forms.sql, src/modules/feedback.js). Both switches
// start off. On: category, severity and up to five attachments of the member's own; the team triages (audited); the
// reporter hears when it's fixed. Ideas: post, upvote others' (never your own), the team sets the status (audited) and
// the author hears when it's planned and done; spam is hidden from members. Files: feedback-files is the uploader's and,
// once attached, the team's.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';

let w;
let n = 0;
async function person(role = 'member') {
  const id = crypto.randomUUID();
  const token = 'tok-fb' + String(++n).padStart(4, '0') + 'd'.repeat(40);
  await w.db.batch([
    w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, ?5, '')")
      .bind(id, `fb${n}@example.test`, `Person ${n}`, `fbperson${n}`, role),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return { id, token };
}
const get = (who, path) => w.call(path, { token: who?.token });
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const switchTo = (id, on) => w.db.prepare('update community_modules set enabled = ?1 where id = ?2').bind(on ? 1 : 0, id).run();
const img = (who, k = 'a') => ({ bucket: 'post-images', path: `${who.id}/shot${k}xxxxxxxx.webp`, name: 'shot.png', mime: 'image/png', size: 1000 });
const doc = (who, ext = 'pdf') => ({ bucket: 'feedback-files', path: `${who.id}/file${ext}xxxxxxxx.${ext}`, name: `notes.${ext}`, mime: 'application/pdf', size: 2000 });
const bug = (extra = {}) => ({ category: 'broken', severity: 'blocks_me', what_happened: 'The Save button does nothing.', where_seen: '/settings', device: 'Phone', steps: '1. Open settings', ...extra });
const auditCount = async (action) => (await w.db.prepare('select count(*) as n from audit_log where action = ?1').bind(action).first()).n;
const notes = async (who, detail) => (await w.db.prepare("select count(*) as n from notifications where profile_id = ?1 and kind = 'feedback_update' and detail = ?2").bind(who.id, detail).first()).n;

let boss; let mod; let ann; let ben;
before(async () => {
  w = await startWorker();
  boss = await person('super_admin');
  mod = await person('moderator');
  ann = await person();
  ben = await person();
  // The upgrade folds under Report a Bug: its routes close for members while that is off (moduleGate.js).
  await w.db.prepare("insert or replace into community_modules (id, enabled) values ('report_bug', 1)").run();
});
after(async () => { await w?.mf.dispose(); });

test('both switches start off: filing is refused', async () => {
  for (const id of ['bug_report_v2', 'feature_suggestions']) {
    assert.equal((await w.db.prepare('select enabled from community_modules where id = ?1').bind(id).first()).enabled, 0, id);
  }
  assert.equal((await post(ann, '/feedback/bugs', bug())).status, 400);
  assert.equal((await post(ann, '/suggestions', { area: 'feed', title: 'Dark mode', body: 'Easier at night.' })).status, 400);
});

let bugId;
test('on: a bug report with a category, severity, a screenshot and a file', async () => {
  await switchTo('bug_report_v2', true);
  const r = await post(ann, '/feedback/bugs', bug({ attachments: [img(ann), doc(ann)] }));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  bugId = r.body.id;
  const row = await w.db.prepare('select category, severity, status from bug_reports where id = ?1').bind(bugId).first();
  assert.deepEqual({ ...row }, { category: 'broken', severity: 'blocks_me', status: 'new' });
  assert.equal((await w.db.prepare("select count(*) as n from feedback_files where item_kind = 'bug' and item_id = ?1").bind(bugId).first()).n, 2);
  // The team is emailed, as for the old form.
  assert.ok((await w.db.prepare("select count(*) as n from email_outbox where template = 'bug_report'").first()).n >= 2);
});

test('on: dropdowns must be chosen; attachments must be the member’s own, of a known kind, five at most', async () => {
  assert.equal((await post(ann, '/feedback/bugs', bug({ category: 'nope' }))).status, 400);
  assert.equal((await post(ann, '/feedback/bugs', bug({ severity: 'huge' }))).status, 400);
  assert.equal((await post(ann, '/feedback/bugs', bug({ what_happened: '   ' }))).status, 400);
  assert.equal((await post(ann, '/feedback/bugs', bug({ attachments: [img(ben)] }))).status, 400, 'someone else’s screenshot');
  assert.equal((await post(ann, '/feedback/bugs', bug({ attachments: [{ ...doc(ann), path: `${ann.id}/filexxxxxxxxx.exe` }] }))).status, 400, 'an unknown kind');
  const six = ['a', 'b', 'c', 'd', 'e', 'f'].map((k) => img(ann, k));
  assert.equal((await post(ann, '/feedback/bugs', bug({ attachments: six }))).status, 400);
  assert.equal((await post(ann, '/feedback/bugs', bug({ attachments: [img(ann, 'z'), img(ann, 'z')] }))).status, 400, 'the same file twice');
});

test('triage: the team only; confirmed, duplicate (with the original), not a bug, spam; each audited', async () => {
  assert.equal((await post(ann, `/feedback/bugs/${bugId}/triage`, { triage: 'confirmed' })).status, 403);
  assert.equal((await get(ann, '/feedback/bugs')).status, 403);
  const c = await post(mod, `/feedback/bugs/${bugId}/triage`, { triage: 'confirmed' });
  assert.equal(c.status, 200);
  assert.equal(c.body.triage, 'confirmed');
  assert.equal(await auditCount('bug_triage_confirmed'), 1);
  const second = (await post(ben, '/feedback/bugs', bug({ category: 'looks_wrong', severity: 'minor' }))).body.id;
  assert.equal((await post(mod, `/feedback/bugs/${second}/triage`, { triage: 'duplicate' })).status, 400, 'needs the original');
  assert.equal((await post(mod, `/feedback/bugs/${second}/triage`, { triage: 'duplicate', duplicate_of: second })).status, 400, 'not itself');
  const d = await post(boss, `/feedback/bugs/${second}/triage`, { triage: 'duplicate', duplicate_of: bugId });
  assert.equal(d.body.duplicate_of, bugId);
  const audit = await w.db.prepare("select before, after from audit_log where action = 'bug_triage_duplicate'").first();
  assert.deepEqual(JSON.parse(audit.after), { triage: 'duplicate', duplicate_of: bugId });
  const list = await get(mod, '/feedback/bugs');
  const mine = list.body.find((b) => b.id === bugId);
  assert.equal(mine.attachments.length, 2);
  assert.equal(mine.severity, 'blocks_me');
});

test('fixed: the reporter hears about it once (switch on); not while the switch is off', async () => {
  assert.equal((await post(mod, `/bug-reports/${bugId}/status`, { status: 'fixed' })).status, 200);
  assert.equal(await notes(ann, 'bug_fixed'), 1);
  await post(mod, `/bug-reports/${bugId}/status`, { status: 'fixed' });
  assert.equal(await notes(ann, 'bug_fixed'), 1, 'not again');
  await switchTo('bug_report_v2', false);
  const other = (await w.db.prepare("insert into bug_reports (id, reporter_id, what_happened) values (?1, ?2, 'x') returning id").bind(crypto.randomUUID(), ben.id).first()).id;
  await post(mod, `/bug-reports/${other}/status`, { status: 'fixed' });
  assert.equal(await notes(ben, 'bug_fixed'), 0);
  await switchTo('bug_report_v2', true);
});

let ideaId;
test('ideas: post, list, upvote others’ but never your own, and take a vote back', async () => {
  await switchTo('feature_suggestions', true);
  assert.equal((await post(ann, '/suggestions', { area: 'nowhere', title: 'x', body: 'y' })).status, 400);
  const r = await post(ann, '/suggestions', { area: 'messages', title: 'Voice notes', body: 'Quicker than typing on set.', attachments: [img(ann, 'q')] });
  assert.equal(r.status, 200);
  ideaId = r.body.id;
  assert.equal((await post(ann, `/suggestions/${ideaId}/vote`, { on: true })).status, 400, 'own idea');
  const v = await post(ben, `/suggestions/${ideaId}/vote`, { on: true });
  assert.deepEqual(v.body, { votes: 1, voted: true });
  await post(ben, `/suggestions/${ideaId}/vote`, { on: true });
  assert.equal((await post(mod, `/suggestions/${ideaId}/vote`, { on: true })).body.votes, 2, 'one vote each');
  assert.equal((await post(mod, `/suggestions/${ideaId}/vote`, { on: false })).body.votes, 1);
  const benList = await get(ben, '/suggestions');
  const seen = benList.body.find((i) => i.id === ideaId);
  assert.equal(seen.votes, 1);
  assert.equal(seen.voted, true);
  assert.equal(seen.mine, false);
  assert.deepEqual(seen.attachments, [], 'attachments only for the author and the team');
  assert.equal((await get(ann, '/suggestions')).body.find((i) => i.id === ideaId).attachments.length, 1);
});

test('ideas: the team sets the status (audited); the author hears when it’s planned and when it ships', async () => {
  assert.equal((await post(ben, `/suggestions/${ideaId}/status`, { status: 'planned' })).status, 403);
  assert.equal((await post(mod, `/suggestions/${ideaId}/status`, { status: 'maybe' })).status, 400);
  await post(mod, `/suggestions/${ideaId}/status`, { status: 'under_review' });
  assert.equal(await notes(ann, 'idea_planned'), 0);
  await post(mod, `/suggestions/${ideaId}/status`, { status: 'planned' });
  await post(mod, `/suggestions/${ideaId}/status`, { status: 'building' });
  await post(boss, `/suggestions/${ideaId}/status`, { status: 'done' });
  assert.equal(await notes(ann, 'idea_planned'), 1);
  assert.equal(await notes(ann, 'idea_done'), 1);
  assert.equal(await auditCount('idea_status'), 4);
});

test('ideas: spam is hidden from members, not from the team; duplicate needs the original; audited', async () => {
  const spam = (await post(ben, '/suggestions', { area: 'other', title: 'Buy now', body: 'Cheap stuff.' })).body.id;
  assert.equal((await post(mod, `/suggestions/${spam}/triage`, { triage: 'duplicate' })).status, 400);
  assert.equal((await post(mod, `/suggestions/${spam}/triage`, { triage: 'spam' })).status, 200);
  assert.equal((await get(ann, '/suggestions')).body.some((i) => i.id === spam), false);
  assert.equal((await get(mod, '/suggestions')).body.some((i) => i.id === spam), true);
  assert.equal((await post(ann, `/suggestions/${spam}/vote`, { on: true })).status, 404);
  assert.equal(await auditCount('idea_triage_spam'), 1);
});

test('files: a member may upload only their own feedback file while a switch is on; the team reads it once attached', async () => {
  const up = (who, path) => w.call('/media/can-upload', { method: 'POST', token: who.token, body: { bucket: 'feedback-files', path } });
  const read = (who, path) => w.call('/media/can-read', { method: 'POST', token: who?.token, body: { bucket: 'feedback-files', path } });
  assert.equal((await up(ann, `${ann.id}/logfilexxxxxxx.log`)).body.allowed, true);
  assert.equal((await up(ann, `${ben.id}/logfilexxxxxxx.log`)).body.allowed, false, 'not someone else’s folder');
  assert.equal((await up(ann, `${ann.id}/logfilexxxxxxx.exe`)).body.allowed, false, 'not an unknown kind');
  const attached = doc(ann).path;
  assert.equal((await read(ann, attached)).body.allowed, true, 'the uploader');
  assert.equal((await read(mod, attached)).body.allowed, true, 'the team, once attached');
  assert.equal((await read(ben, attached)).body.allowed, false, 'not another member');
  assert.equal((await read(null, attached)).body.allowed, false, 'not a visitor');
  assert.equal((await read(mod, `${ann.id}/strayfilexxxxxx.pdf`)).body.allowed, false, 'not a file on nothing');
  await switchTo('bug_report_v2', false);
  await switchTo('feature_suggestions', false);
  assert.equal((await up(ann, `${ann.id}/logfilexxxxxxx.log`)).body.allowed, false, 'off: no uploads');
});
