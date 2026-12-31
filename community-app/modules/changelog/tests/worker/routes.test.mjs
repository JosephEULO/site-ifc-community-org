// The /changelog (changelog) in the real Worker (Miniflare) with every migration applied: off until switched on; anyone
// reads published items; the Super Admin's audited drafts, links, publishing and retiring; credit only from confirmed
// bug reports and accepted ideas, by display name only, and never for members who turned it off.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';
import { cleanLinks, isDay } from '../../worker/routes.js';

let w;
let n = 0;
async function person(name, role = 'member') {
  const id = crypto.randomUUID();
  n += 1;
  await w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, ?5, '')")
    .bind(id, `cl${n}@example.test`, name, `clhandle${n}`, role).run();
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();
  return { id, token };
}
const bug = async (who, triage) => {
  const id = crypto.randomUUID();
  n += 1;
  await w.db.prepare("insert into bug_reports (id, reporter_id, what_happened, triage, created_at) values (?1, ?2, 'It broke', ?3, ?4)").bind(id, who.id, triage, new Date(Date.now() + n).toISOString()).run();
  return id;
};
const idea = async (who, status, triage = null) => {
  const id = crypto.randomUUID();
  n += 1;
  await w.db.prepare("insert into feature_suggestions (id, author_id, area, title, body, status, triage, created_at) values (?1, ?2, 'other', 'An idea', 'Why', ?3, ?4, ?5)")
    .bind(id, who.id, status, triage, new Date(Date.now() + n).toISOString()).run();
  return id;
};
const switchTo = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?2, ?1)').bind(on ? 1 : 0, id).run();
const list = (who) => w.call('/m/changelog/items', { token: who?.token });
const post = (who, path, body) => w.call(path, { method: 'POST', token: who?.token, body });
const put = (who, path, body) => w.call(path, { method: 'PUT', token: who?.token, body });

let boss; let ann; let ben; let dan;
before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  boss = await person('Boss', 'super_admin');
  ann = await person('Ann');
  ben = await person('Ben');
  dan = await person('Dan');
});
after(() => w?.mf.dispose());

test('the rules on their own: links and days', () => {
  const id = crypto.randomUUID();
  assert.deepEqual(cleanLinks([{ kind: 'bug', id }, { kind: 'bug', id: id.toUpperCase() }]), [{ kind: 'bug', id }], 'repeats are dropped');
  assert.deepEqual(cleanLinks(undefined), []);
  assert.equal(cleanLinks([{ kind: 'post', id }]), undefined);
  assert.equal(cleanLinks([{ kind: 'bug', id: '1; drop table x' }]), undefined);
  assert.equal(cleanLinks(Array.from({ length: 21 }, () => ({ kind: 'bug', id: crypto.randomUUID() }))), undefined);
  assert.equal(isDay('2027-01-15'), true);
  assert.equal(isDay('2027-02-30'), false);
  assert.equal(isDay('soon'), false);
});

test('off until switched on; then anyone can read it, signed in or not', async () => {
  assert.equal((await list(null)).status, 404);
  await switchTo('changelog', true);
  const r = await list(null);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.items, []);
  assert.equal(r.body.can_edit, false);
  assert.equal(r.body.comments_on, false);
  assert.equal((await list(boss)).body.can_edit, true);
});

let itemId;
test('the Super Admin adds a draft with links; members and guests can’t, and bad input is refused', async () => {
  const confirmed = await bug(ann, 'confirmed');
  const spam = await bug(dan, 'spam');
  const planned = await idea(ben, 'planned');
  const dup = await idea(dan, 'planned', 'duplicate');
  const body = { kind: 'fix', title: 'Sign-in codes arrive faster', body: 'Codes now come in seconds.', shipped_on: '2027-01-10',
    links: [{ kind: 'bug', id: confirmed }, { kind: 'bug', id: spam }, { kind: 'idea', id: planned }, { kind: 'idea', id: dup }] };
  assert.equal((await post(ann, '/m/changelog/items', body)).status, 403);
  assert.equal((await post(null, '/m/changelog/items', body)).status, 401);
  assert.equal((await post(boss, '/m/changelog/items', { ...body, kind: 'rumour' })).status, 400);
  assert.equal((await post(boss, '/m/changelog/items', { ...body, title: '  ' })).status, 400);
  assert.equal((await post(boss, '/m/changelog/items', { ...body, shipped_on: 'yesterday' })).status, 400);
  assert.equal((await post(boss, '/m/changelog/items', { ...body, links: [{ kind: 'bug', id: crypto.randomUUID() }] })).status, 400, 'a link must name a real report');
  const r = await post(boss, '/m/changelog/items', body);
  assert.equal(r.status, 200);
  assert.equal(r.body.published, false);
  itemId = r.body.id;
  assert.deepEqual((await list(null)).body.items, [], 'drafts are the Super Admin’s only');
  const mine = (await list(boss)).body.items[0];
  assert.equal(mine.published, false);
  assert.equal(mine.links.length, 4);
  const audit = await w.db.prepare("select count(*) as n from audit_log where target_id = ?1 and action = 'changelog_add'").bind(itemId).first();
  assert.equal(audit.n, 1);
});

test('published: guests see the item and who it credits, by name only; spam and duplicates credit nobody', async () => {
  assert.equal((await post(boss, `/m/changelog/items/${itemId}/publish`, { published: true })).status, 200);
  const item = (await list(null)).body.items[0];
  assert.equal(item.title, 'Sign-in codes arrive faster');
  assert.deepEqual(item.credits, [{ name: 'Ann' }, { name: 'Ben' }], 'the confirmed bug and the planned idea, in the order reported');
  assert.equal(item.links, undefined, 'guests never see the links');
  assert.equal(item.credits_hidden, undefined);
  assert.equal(JSON.stringify((await list(ann)).body).includes(ann.id), false, 'no member ids for members either');
  assert.deepEqual((await list(boss)).body.items[0].credits.map((c) => c.name), ['Ann', 'Ben']);
});

test('credit is opt-out: a member who turns it off is not named, and the Super Admin sees how many asked', async () => {
  assert.deepEqual((await w.call('/m/changelog/me', { token: ann.token })).body, { hide_credit: false });
  assert.equal((await put(ann, '/m/changelog/me/credit', { hide: 'yes' })).status, 400);
  assert.equal((await put(ann, '/m/changelog/me/credit', { hide: true })).body.hide_credit, true);
  assert.equal((await w.call('/m/changelog/me', { token: ann.token })).body.hide_credit, true);
  assert.deepEqual((await list(null)).body.items[0].credits, [{ name: 'Ben' }]);
  assert.equal((await list(boss)).body.items[0].credits_hidden, 1);
  assert.equal((await w.call('/m/changelog/me', {})).status, 401);
  await put(ann, '/m/changelog/me/credit', { hide: false });
  assert.deepEqual((await list(null)).body.items[0].credits, [{ name: 'Ann' }, { name: 'Ben' }]);
});

test('edits, unpublishing and retiring are audited; a retired item leaves the page and comes back as a draft', async () => {
  assert.equal((await put(boss, `/m/changelog/items/${itemId}`, {})).status, 400, 'nothing to change');
  assert.equal((await put(boss, `/m/changelog/items/${itemId}`, { title: 'Sign-in codes come in seconds', links: [] })).status, 200);
  const edited = (await list(null)).body.items[0];
  assert.equal(edited.title, 'Sign-in codes come in seconds');
  assert.deepEqual(edited.credits, [], 'no links, no credit');
  assert.equal((await put(ann, `/m/changelog/items/${itemId}`, { title: 'Mine now' })).status, 403);
  assert.equal((await post(boss, `/m/changelog/items/${itemId}/retire`, { retired: true })).status, 200);
  assert.deepEqual((await list(null)).body.items, []);
  assert.equal((await post(boss, `/m/changelog/items/${itemId}/publish`, { published: true })).status, 409, 'put it back first');
  await post(boss, `/m/changelog/items/${itemId}/retire`, { retired: false });
  const back = (await list(boss)).body.items[0];
  assert.equal(back.retired, false);
  assert.equal(back.published, false, 'back as a draft');
  const { results } = await w.db.prepare('select action from audit_log where target_id = ?1 order by created_at, rowid').bind(itemId).all();
  assert.deepEqual(results.map((r) => r.action), ['changelog_add', 'changelog_publish', 'changelog_edit', 'changelog_retire', 'changelog_restore']);
  assert.equal((await post(boss, '/m/changelog/items/cl-nothere000/retire', { retired: true })).status, 404);
});

test('deleted accounts are never credited', async () => {
  const gone = await person('Gone');
  const b = await bug(gone, 'confirmed');
  await w.db.prepare("update profiles set deleted_at = '2027-01-01T00:00:00Z' where id = ?1").bind(gone.id).run();
  const r = await post(boss, '/m/changelog/items', { kind: 'feature', title: 'Dark mode', shipped_on: '2027-01-12', links: [{ kind: 'bug', id: b }] });
  await post(boss, `/m/changelog/items/${r.body.id}/publish`, { published: true });
  const item = (await list(null)).body.items.find((i) => i.id === r.body.id);
  assert.deepEqual(item.credits, []);
});

test('hibernating and suspended members are never named to guests or members; the Super Admin still sees them (review #195)', async () => {
  const sleepy = await person('Sleepy');
  const held = await person('Held');
  const b1 = await bug(sleepy, 'confirmed');
  const b2 = await bug(held, 'confirmed');
  const r = await post(boss, '/m/changelog/items', { kind: 'fix', title: 'Quiet fix', shipped_on: '2027-01-13', links: [{ kind: 'bug', id: b1 }, { kind: 'bug', id: b2 }] });
  await post(boss, `/m/changelog/items/${r.body.id}/publish`, { published: true });
  const names = async (who) => (await list(who)).body.items.find((i) => i.id === r.body.id).credits.map((c) => c.name);
  assert.deepEqual(await names(null), ['Sleepy', 'Held']);
  await switchTo('account_hibernation', true);
  const at = new Date().toISOString();
  await w.db.prepare('insert into member_activity (profile_id, last_active_at, hibernated_at, updated_at) values (?1, ?2, ?2, ?2)').bind(sleepy.id, at).run();
  await w.db.prepare("insert into member_status (profile_id, state, acted_at) values (?1, 'suspended', ?2)").bind(held.id, at).run();
  assert.deepEqual(await names(null), [], 'guests');
  assert.deepEqual(await names(ann), [], 'members');
  assert.deepEqual(await names(boss), ['Sleepy', 'Held'], 'the editor');
  await w.db.prepare('delete from member_status where profile_id = ?1').bind(held.id).run();
  assert.deepEqual(await names(null), ['Held']);
  await switchTo('account_hibernation', false);
});
