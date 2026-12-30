// Comments, 👏 and ✓ Works for me on the /changelog (changelog_comments) in the real Worker (Miniflare) with every
// migration applied: off until it and the changelog are on; members only, guests see counts; team replies marked; who
// may delete; 👏 once per member; ✓ Works for me on fixes only, with "Fix checked" points through the ledger while Pilot
// points are on and taken back with the tap; and a member's own comment turned into a bug report, once.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';

let w;
let n = 0;
async function person(name, role = 'member') {
  const id = crypto.randomUUID();
  n += 1;
  await w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, ?5, '')")
    .bind(id, `cc${n}@example.test`, name, `cchandle${n}`, role).run();
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();
  return { id, token };
}
const switchTo = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?2, ?1)').bind(on ? 1 : 0, id).run();
const call = (who, path, method = 'GET', body) => w.call(path, { method, token: who?.token, ...(body === undefined ? {} : { body }) });
const item = async (who, kind) => {
  const r = await call(who, '/m/changelog/items', 'POST', { kind, title: `A ${kind}`, shipped_on: '2027-01-08' });
  await call(who, `/m/changelog/items/${r.body.id}/publish`, 'POST', { published: true });
  return r.body.id;
};
const fixPoints = async (who) => (await w.db.prepare("select coalesce(sum(points), 0) as n from builder_points where profile_id = ?1 and reason = 'fix_checked' and reversed_at is null").bind(who.id).first()).n;

let boss; let mod; let ann; let ben; let fix; let feature; let draft;
before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  boss = await person('Boss', 'super_admin');
  mod = await person('Mo', 'moderator');
  ann = await person('Ann');
  ben = await person('Ben');
  await switchTo('changelog', true);
  fix = await item(boss, 'fix');
  feature = await item(boss, 'feature');
  draft = (await call(boss, '/m/changelog/items', 'POST', { kind: 'fix', title: 'Not yet', shipped_on: '2027-01-09' })).body.id;
});
after(() => w?.mf.dispose());

test('off until it and the changelog are on; then members only, and the changelog shows counts', async () => {
  assert.equal((await call(ann, `/m/changelog-comments/items/${fix}/comments`)).status, 404);
  await switchTo('changelog_comments', true);
  assert.equal((await call(ann, `/m/changelog-comments/items/${fix}/comments`)).status, 200);
  assert.equal((await call(null, `/m/changelog-comments/items/${fix}/comments`)).status, 401);
  assert.equal((await call(null, `/m/changelog-comments/items/${fix}/comments`, 'POST', { body: 'Hi' })).status, 401);
  const page = (await call(null, '/m/changelog/items')).body;
  assert.equal(page.comments_on, true);
  assert.deepEqual(page.items.find((i) => i.id === fix).counts, { comments: 0, claps: 0, works: 0 });
  assert.equal(page.items[0].mine, undefined, 'guests have no own reactions');
  assert.equal((await call(ann, `/m/changelog-comments/items/${draft}/comments`)).status, 404, 'drafts can’t be talked about');
});

let annComment;
test('comments: added, team replies marked, empty ones refused, and who may delete', async () => {
  assert.equal((await call(ann, `/m/changelog-comments/items/${fix}/comments`, 'POST', { body: '   ' })).status, 400);
  const a = await call(ann, `/m/changelog-comments/items/${fix}/comments`, 'POST', { body: 'Still slow on my phone.' });
  assert.equal(a.status, 200);
  annComment = a.body.id;
  await call(boss, `/m/changelog-comments/items/${fix}/comments`, 'POST', { body: 'Thanks, looking at it.' });
  const list = (await call(ben, `/m/changelog-comments/items/${fix}/comments`)).body;
  assert.deepEqual(list.map((c) => [c.name, c.team, c.mine, c.can_delete, c.can_report]), [['Ann', false, false, false, false], ['Boss', true, false, false, false]]);
  for (const c of list) assert.equal(c.author_id, undefined, 'no member ids');
  assert.equal((await call(ben, `/m/changelog-comments/comments/${annComment}`, 'DELETE')).status, 403);
  const mine = (await call(ann, `/m/changelog-comments/items/${fix}/comments`)).body[0];
  assert.equal(mine.can_delete, true);
  assert.equal(mine.can_report, true);
  assert.equal((await call(null, '/m/changelog/items')).body.items.find((i) => i.id === fix).counts.comments, 2);
  const extra = await call(ben, `/m/changelog-comments/items/${fix}/comments`, 'POST', { body: 'Me too' });
  assert.equal((await call(mod, `/m/changelog-comments/comments/${extra.body.id}`, 'DELETE')).status, 200, 'the team can delete any comment');
  assert.equal((await call(ben, `/m/changelog-comments/items/${fix}/comments`)).body.length, 2);
});

test('blocks, suspension and hibernation hide a member’s comments from others, and from the counts; the team sees all (review #195)', async () => {
  const cara = await person('Cara');
  const dee = await person('Dee');
  const said = await call(cara, `/m/changelog-comments/items/${feature}/comments`, 'POST', { body: 'Love it.' });
  assert.equal(said.status, 200);
  await call(dee, `/m/changelog-comments/items/${feature}/comments`, 'POST', { body: 'Me too.' });
  const names = async (who) => (await call(who, `/m/changelog-comments/items/${feature}/comments`)).body.map((c) => c.name);
  const count = async () => (await call(null, '/m/changelog/items')).body.items.find((i) => i.id === feature).counts.comments;
  assert.deepEqual(await names(ben), ['Cara', 'Dee']);
  await w.db.prepare('insert into member_blocks (blocker_id, blocked_id) values (?1, ?2)').bind(ben.id, cara.id).run();
  assert.deepEqual(await names(ben), ['Dee'], 'Ben blocked Cara');
  assert.deepEqual(await names(cara), ['Cara', 'Dee']);
  await w.db.prepare('delete from member_blocks where blocker_id = ?1').bind(ben.id).run();
  await w.db.prepare('insert into member_blocks (blocker_id, blocked_id) values (?1, ?2)').bind(cara.id, ben.id).run();
  assert.deepEqual(await names(ben), ['Dee'], 'Cara blocked Ben');
  await w.db.prepare('delete from member_blocks where blocker_id = ?1').bind(cara.id).run();
  const at = new Date().toISOString();
  await w.db.prepare("insert into member_status (profile_id, state, acted_at) values (?1, 'suspended', ?2)").bind(dee.id, at).run();
  await switchTo('account_hibernation', true);
  await w.db.prepare('insert into member_activity (profile_id, last_active_at, hibernated_at, updated_at) values (?1, ?2, ?2, ?2)').bind(cara.id, at).run();
  assert.deepEqual(await names(ben), [], 'Cara hibernating, Dee suspended');
  assert.equal(await count(), 0);
  assert.deepEqual(await names(mod), ['Cara', 'Dee'], 'the team still sees them');
  await w.db.prepare('delete from member_status where profile_id = ?1').bind(dee.id).run();
  await w.db.prepare('delete from member_activity where profile_id = ?1').bind(cara.id).run();
  await switchTo('account_hibernation', false);
  assert.equal(await count(), 2);
  for (const c of await call(boss, `/m/changelog-comments/items/${feature}/comments`).then((r) => r.body)) await call(boss, `/m/changelog-comments/comments/${c.id}`, 'DELETE');
});

test('⚠ Report as bug: the author files it once, as the same bug report the form files', async () => {
  assert.equal((await call(ben, `/m/changelog-comments/comments/${annComment}/report-bug`, 'POST', {})).status, 403);
  const emails = async () => (await w.db.prepare("select count(*) as n from email_outbox where template = 'bug_report'").first()).n;
  const before = await emails();
  const r = await call(ann, `/m/changelog-comments/comments/${annComment}/report-bug`, 'POST', {});
  assert.equal(r.status, 200);
  const bug = await w.db.prepare('select reporter_id, what_happened, where_seen from bug_reports where id = ?1').bind(r.body.bug_report_id).first();
  assert.deepEqual(bug, { reporter_id: ann.id, what_happened: 'Still slow on my phone.', where_seen: 'Changelog: A fix' });
  assert.ok((await emails()) > before, 'the team is emailed, as for Report a bug');
  assert.equal((await call(ann, `/m/changelog-comments/comments/${annComment}/report-bug`, 'POST', {})).status, 409);
  const after = (await call(ann, `/m/changelog-comments/items/${fix}/comments`)).body[0];
  assert.equal(after.reported, true);
  assert.equal(after.can_report, false);
});

test('👏: once per member, taken back, counted on the page', async () => {
  assert.equal((await call(ann, `/m/changelog-comments/items/${feature}/clap`, 'PUT', { on: 'yes' })).status, 400);
  assert.equal((await call(ann, `/m/changelog-comments/items/${feature}/clap`, 'PUT', { on: true })).body.claps, 1);
  assert.equal((await call(ann, `/m/changelog-comments/items/${feature}/clap`, 'PUT', { on: true })).body.claps, 1);
  assert.equal((await call(ben, `/m/changelog-comments/items/${feature}/clap`, 'PUT', { on: true })).body.claps, 2);
  assert.equal((await call(ben, `/m/changelog-comments/items/${feature}/clap`, 'PUT', { on: false })).body.claps, 1);
  const page = (await call(ann, '/m/changelog/items')).body.items.find((i) => i.id === feature);
  assert.equal(page.counts.claps, 1);
  assert.deepEqual(page.mine, { clapped: true, works: false });
});

test('✓ Works for me: fixes only; no points while Pilot points are off; 2 points once while on; taken back with the tap', async () => {
  assert.equal((await call(ann, `/m/changelog-comments/items/${feature}/works`, 'PUT', { on: true })).status, 409);
  const off = await call(ann, `/m/changelog-comments/items/${fix}/works`, 'PUT', { on: true });
  assert.equal(off.body.count, 1);
  assert.equal(off.body.points, 0);
  assert.equal(await fixPoints(ann), 0);
  await call(ann, `/m/changelog-comments/items/${fix}/works`, 'PUT', { on: false });
  await switchTo('beta_builder_scorecard', true);
  await switchTo('beta_points', true);
  // No phase today, so no multiplier.
  await w.db.prepare("update beta_phases set starts_on = '2099-0' || position || '-01', ends_on = '2099-0' || position || '-20'").run();
  assert.equal((await call(ann, `/m/changelog-comments/items/${fix}/works`, 'PUT', { on: true })).body.points, 2);
  assert.equal((await call(ann, `/m/changelog-comments/items/${fix}/works`, 'PUT', { on: true })).body.points, 0, 'a second tap adds nothing');
  assert.equal(await fixPoints(ann), 2);
  assert.equal((await call(ann, `/m/changelog-comments/items/${fix}/works`, 'PUT', { on: false })).body.count, 0);
  assert.equal(await fixPoints(ann), 0, 'taking it back takes the points back');
  assert.equal((await call(ann, `/m/changelog-comments/items/${fix}/works`, 'PUT', { on: true })).body.points, 2, 'and tapping again earns them again');
});

test('switched off again: nothing answers, and the changelog shows no counts', async () => {
  await switchTo('changelog_comments', false);
  assert.equal((await call(ann, `/m/changelog-comments/items/${fix}/comments`)).status, 404);
  const page = (await call(null, '/m/changelog/items')).body;
  assert.equal(page.comments_on, false);
  assert.equal(page.items[0].counts, undefined);
});
