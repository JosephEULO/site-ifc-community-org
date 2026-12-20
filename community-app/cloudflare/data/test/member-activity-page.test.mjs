// Member activity page (ACT-001; migrations/0068_member_activity_page.sql, src/modules/memberActivityPage.js). Switch
// member_activity_page, off to start. One read route over records that already exist: filters, paging, who may open it,
// the R-003 exclusions (no DM text, no blocks, no ballots, no audit before/after values) and the view audit line.
// Made-up people only.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { FILTERS, VIEW_ACTION, VIEW_DEDUP_MINUTES } from '../src/modules/memberActivityPage.js';

const SECRET = 'test-secret-that-is-long-enough-0123456789';
const AI_KEY = 'ai-moderator-key-for-tests-0123456789abcdef';
const DAY = 86400e3;
let w; let n = 0;

async function person(role = 'member', name = null) {
  const id = crypto.randomUUID();
  const handle = `actperson${++n}`;
  const token = 'tok-act' + String(n).padStart(4, '0') + 'a'.repeat(40);
  await w.db.batch([
    w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location, created_at) values (?1, ?2, ?3, ?4, ?5, '', ?6)")
      .bind(id, `${handle}@example.test`, name ?? `Person ${n}`, handle, role, new Date(Date.now() - 40 * DAY).toISOString()),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + DAY).toISOString()),
  ]);
  return { id, token, handle, name: name ?? `Person ${n}` };
}
const get = (who, path, headers = {}) => w.call(path, { token: who?.token, headers });
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const switchTo = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?2, ?1)').bind(on ? 1 : 0, id).run();
const ago = (days) => new Date(Date.now() - days * DAY).toISOString();
const views = async (target) => (await w.db.prepare('select * from audit_log where action = ?1 and target_id = ?2 order by id').bind(VIEW_ACTION, target).all()).results;
async function allPages(who, id, filter, limit = 3) {
  const out = []; let cursor = null; let pages = 0;
  do {
    const r = await get(who, `/admin/members/${id}/activity?filter=${filter}&limit=${limit}${cursor ? `&cursor=${cursor}` : ''}`);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    out.push(...r.body.entries); cursor = r.body.next; pages += 1;
    assert.ok(pages < 50, 'paging ends');
  } while (cursor);
  return { out, pages };
}

let boss; let mod; let plain; let ana; let other;
const DM_TEXT = 'DM-SECRET-TEXT-should-never-show';
const OLD_BIO = 'OLD-BIO-VALUE-never-returned';
before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: SECRET, AI_MODERATOR_KEY: AI_KEY } });
  boss = await person('super_admin', 'Rae Okafor');
  mod = await person('moderator', 'Theo Grant');
  plain = await person('member', 'Ivy Chen');
  ana = await person('member', 'Ana Reyes');
  other = await person('member', 'Milo Brandt');
  await switchTo('members', 1);
  await switchTo('member_actions', 1);

  // Ana's own records, spread over time.
  const post1 = crypto.randomUUID(); const post2 = crypto.randomUUID(); const otherPost = crypto.randomUUID(); const project = crypto.randomUUID();
  const conv = crypto.randomUUID(); const opening = crypto.randomUUID();
  await w.db.batch([
    w.db.prepare("insert into posts (id, author_id, visibility, body, created_at) values (?1, ?2, 'members', 'First post body', ?3)").bind(post1, ana.id, ago(30)),
    w.db.prepare("insert into posts (id, author_id, visibility, body, created_at, kind, title) values (?1, ?2, 'members', 'Question body', ?3, 'question', 'Best lens for night shoots?')").bind(post2, ana.id, ago(20)),
    w.db.prepare("insert into posts (id, author_id, visibility, body, created_at) values (?1, ?2, 'members', 'Milo post', ?3)").bind(otherPost, other.id, ago(25)),
    w.db.prepare('insert into comments (id, post_id, author_id, body, created_at) values (?1, ?2, ?3, ?4, ?5)').bind(crypto.randomUUID(), otherPost, ana.id, 'Nice one', ago(24)),
    w.db.prepare("insert into projects (id, title, kind, stage, summary, owner_id, created_at) values (?1, 'Harbor Lights', 'project', 'development', 'A short', ?2, ?3)").bind(project, ana.id, ago(18)),
    w.db.prepare('insert into conduct_agreements (profile_id, version, agreed_at) values (?1, ?2, ?3)').bind(ana.id, '2026-12', ago(39)),
    w.db.prepare("insert into policy_acceptances (profile_id, policy, policy_version, accepted_at, source) values (?1, 'terms', 'v1', ?2, 'join')").bind(ana.id, ago(39)),
    w.db.prepare('insert into member_tour (profile_id, step, finished_at, updated_at) values (?1, 5, ?2, ?2)').bind(ana.id, ago(38)),
    w.db.prepare('insert into member_invites (profile_id, invited_by, created_at, accepted_at) values (?1, ?2, ?3, ?4)').bind(ana.id, boss.id, ago(41), ago(40)),
    // Milo reports Ana's post; the report is resolved by the moderator. Ana reports Milo's post.
    w.db.prepare("insert into reports (id, post_id, reporter_id, reason, created_at, status, resolved_at, resolved_by) values (?1, ?2, ?3, 'harassment', ?4, 'resolved', ?5, ?6)")
      .bind(crypto.randomUUID(), post1, other.id, ago(15), ago(14), mod.id),
    w.db.prepare("insert into reports (id, post_id, reporter_id, reason, created_at) values (?1, ?2, ?3, 'spam', ?4)").bind(crypto.randomUUID(), otherPost, ana.id, ago(16)),
    // R-003: a DM Ana sent, a block she made, an election ballot she cast, and the audit line about the ballot (subject: chapter).
    w.db.prepare("insert into conversations (id, pair_key) values (?1, 'act-pair')").bind(conv),
    w.db.prepare('insert into direct_messages (conversation_id, sender_id, body, created_at) values (?1, ?2, ?3, ?4)').bind(conv, ana.id, DM_TEXT, ago(10)),
    w.db.prepare('insert into member_blocks (blocker_id, blocked_id, created_at) values (?1, ?2, ?3)').bind(ana.id, other.id, ago(9)),
    w.db.prepare("insert into audit_log (actor_id, area, action, detail, created_at, at, summary, target_kind, target_id) values (?1, 'site', 'edit', '{}', ?2, ?2, 'Voted in the Chair election of the Riverside chapter', 'chapter', ?3)")
      .bind(ana.id, ago(8), opening),
    // A staff profile edit with before/after values: the page shows that it happened, never the values.
    w.db.prepare("insert into audit_log (actor_id, area, action, detail, created_at, at, summary, target_kind, target_id, before, after) values (?1, 'member', 'profile_edit', '\"Changed the bio\"', ?2, ?2, 'Edited Ana Reyes''s profile', 'member', ?3, ?4, ?5)")
      .bind(boss.id, ago(7), ana.id, JSON.stringify({ bio: OLD_BIO }), JSON.stringify({ bio: 'new' })),
  ]);
  // MEM-001's own writes, through its routes: a staff warning and an AI reminder.
  assert.equal((await post(boss, `/admin/members/${ana.id}/suspend`, { level: 2, reason: 'kindness_code' })).status, 200);
  assert.equal((await w.call('/moderation/ai/actions', { method: 'POST', body: { member_id: ana.id, level: 1, reason: 'kindness_code' }, headers: { 'X-AI-Moderator-Key': AI_KEY } })).status, 200);
});
after(async () => { await w?.mf.dispose(); });

test('seeded off: the route answers 404 module_off for the Super Admin and moderators, and writes no audit line', async () => {
  assert.equal((await w.db.prepare("select enabled from community_modules where id = 'member_activity_page'").first()).enabled, 0);
  for (const who of [boss, mod]) {
    const r = await get(who, `/admin/members/${ana.id}/activity`);
    assert.deepEqual([r.status, r.body.error], [404, 'module_off']);
  }
  assert.equal((await views(ana.id)).length, 0);
});

test('switch on for the rest', async () => { await switchTo('member_activity_page', 1); });

test('All: newest first, the member\'s own records and the audit lines about them, with filter buttons only where there is data', async () => {
  const r = await get(boss, `/admin/members/${ana.id}/activity?limit=50`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const { entries, filters, total, scope, member } = r.body;
  assert.deepEqual([scope, member.id, member.name], ['all', ana.id, 'Ana Reyes']);
  assert.equal(entries.length, total);
  const times = entries.map((e) => e.at);
  assert.deepEqual(times, [...times].sort().reverse(), 'newest first');
  const kinds = new Set(entries.map((e) => e.kind));
  for (const k of ['audit', 'sign_in', 'joined', 'post', 'comment', 'project_created', 'invite_added', 'invite_accepted', 'kindness_code_agreed',
    'policy_accepted', 'tour_finished', 'report_filed', 'reported_about', 'report_resolved']) assert.ok(kinds.has(k), k);
  const actions = entries.filter((e) => e.kind === 'audit').map((e) => e.details.action);
  assert.ok(actions.includes('member_warning') && actions.includes('member_reminder') && actions.includes('profile_edit'), actions.join());
  // Buttons: every filter with data, in order; Ana has no hibernation-free account gap, but no profile-own records besides the staff edit.
  assert.deepEqual(filters.map((f) => f.id), ['moderation', 'account', 'profile', 'posts', 'projects', 'invites', 'staff']);
  assert.ok(filters.every((f) => f.count > 0));
});

test('Plain-language parts: actor (AI Moderator, staff name, Member, someone unnamed) and the reason where there is one', async () => {
  const { entries } = (await get(boss, `/admin/members/${ana.id}/activity?filter=moderation`)).body;
  const warning = entries.find((e) => e.details.action === 'member_warning');
  assert.deepEqual([warning.actor, warning.reason, warning.staff], [{ type: 'staff', name: 'Rae Okafor' }, 'kindness_code', true]);
  const reminder = entries.find((e) => e.details.action === 'member_reminder');
  assert.deepEqual([reminder.actor.type, reminder.reason, reminder.staff], ['ai', 'kindness_code', true]);
  const filed = entries.find((e) => e.kind === 'report_filed');
  assert.deepEqual([filed.actor, filed.reason], [{ type: 'member' }, 'spam']);
  const about = entries.find((e) => e.kind === 'reported_about');
  assert.deepEqual([about.actor, about.reason], [{ type: 'someone' }, 'harassment']);
  const resolved = entries.find((e) => e.kind === 'report_resolved');
  assert.deepEqual(resolved.actor, { type: 'staff', name: 'Theo Grant' });
  // The reporter is never named anywhere in the page.
  assert.ok(!JSON.stringify(entries).includes('Milo Brandt'));
});

test('each filter returns only its own entries; Staff actions is every entry a moderator, Super Admin or the AI did', async () => {
  const all = (await allPages(boss, ana.id, 'all', 50)).out;
  for (const f of FILTERS) {
    const { out } = await allPages(boss, ana.id, f, 50);
    const want = all.filter((e) => (f === 'staff' ? e.staff : e.category === f)).map((e) => e.id);
    assert.deepEqual(out.map((e) => e.id), want, f);
    assert.ok(out.length > 0, f);
  }
  const posts = (await allPages(boss, ana.id, 'posts', 50)).out;
  assert.deepEqual(posts.map((e) => e.kind).sort(), ['comment', 'post', 'post']);
  assert.equal(posts.find((e) => e.details.postKind === 'question').details.title, 'Best lens for night shoots?');
  assert.equal((await get(boss, `/admin/members/${ana.id}/activity?filter=nope`)).status, 400);
});

test('paging: "load more" walks every entry once, in order, and a bad cursor is refused', async () => {
  const full = (await get(boss, `/admin/members/${ana.id}/activity?limit=50`)).body.entries;
  const { out, pages } = await allPages(boss, ana.id, 'all', 3);
  assert.ok(pages > 3, `${pages} pages`);
  assert.deepEqual(out.map((e) => e.id), full.map((e) => e.id));
  assert.equal(new Set(out.map((e) => e.id)).size, out.length, 'no repeats');
  assert.equal((await get(boss, `/admin/members/${ana.id}/activity?cursor=not-a-cursor`)).status, 400);
});

const b64url = (v) => btoa(JSON.stringify(v)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
test('cursor: a valid signed cursor works; made-up, unsigned, edited or borrowed cursors are refused with 400 and return nothing', async () => {
  const first = await get(boss, `/admin/members/${ana.id}/activity?filter=moderation&limit=1`);
  assert.equal(first.status, 200);
  const good = first.body.next;
  assert.match(good, /^[A-Za-z0-9_-]+\.[0-9a-f]{64}$/, 'payload.signature');
  const second = await get(boss, `/admin/members/${ana.id}/activity?filter=moderation&limit=1&cursor=${good}`);
  assert.equal(second.status, 200, 'a valid cursor works');
  assert.equal(second.body.entries.length, 1);
  assert.notEqual(second.body.entries[0].id, first.body.entries[0].id);
  // The review's proof: a made-up far-future [time, ref] pair, unsigned, used to answer 200 with entries.
  const farFuture = b64url(['9999-12-31T23:59:59.999Z', 'zzzzzzzz']);
  const [payload, sig] = good.split('.');
  const forged = [
    farFuture,
    `${farFuture}.${sig}`,
    `${farFuture}.${'0'.repeat(64)}`,
    `${payload}.${sig.slice(0, -1)}${sig.endsWith('0') ? '1' : '0'}`,
    `${payload}x.${sig}`,
    `.${sig}`,
  ];
  for (const c of forged) {
    const r = await get(boss, `/admin/members/${ana.id}/activity?filter=moderation&cursor=${encodeURIComponent(c)}`);
    assert.equal(r.status, 400, c);
    assert.equal(r.body.entries, undefined, 'no entries');
  }
  // Signed for one viewer, member and filter only.
  assert.equal((await get(boss, `/admin/members/${ana.id}/activity?filter=all&cursor=${good}`)).status, 400, 'another filter');
  assert.equal((await get(boss, `/admin/members/${other.id}/activity?filter=moderation&cursor=${good}`)).status, 400, 'another member');
  assert.equal((await get(mod, `/admin/members/${ana.id}/activity?filter=moderation&cursor=${good}`)).status, 400, 'another viewer');
});

test('R-003: no DM text or DM entries, no blocks, no ballots, no audit before/after values', async () => {
  const r = await get(boss, `/admin/members/${ana.id}/activity?limit=50`);
  const text = JSON.stringify(r.body);
  assert.ok(!text.includes(DM_TEXT), 'DM text');
  assert.ok(!text.includes(OLD_BIO), 'audit before value');
  assert.ok(!/Voted in/.test(text), 'ballot line');
  assert.ok(!r.body.entries.some((e) => /message|block|vote|ballot|election/i.test(e.kind)), 'no DM, block or vote entries');
  assert.ok(!text.includes('First post body') && !text.includes('Nice one'), 'post and comment bodies are not sent');
});

test('who: a member is refused, a moderator gets the Moderation filter only, a visitor must sign in, View as is refused', async () => {
  assert.equal((await get(plain, `/admin/members/${ana.id}/activity`)).status, 403);
  assert.equal((await get(ana, `/admin/members/${ana.id}/activity`)).status, 403, 'not even their own');
  assert.equal((await get(null, `/admin/members/${ana.id}/activity`)).status, 401);
  const m = await get(mod, `/admin/members/${ana.id}/activity`);
  assert.equal(m.status, 200);
  assert.deepEqual([m.body.scope, m.body.filter, m.body.filters.map((f) => f.id)], ['moderation', 'moderation', ['moderation']]);
  assert.ok(m.body.entries.length > 0 && m.body.entries.every((e) => e.category === 'moderation'));
  for (const f of ['all', 'account', 'staff', 'posts']) assert.equal((await get(mod, `/admin/members/${ana.id}/activity?filter=${f}`)).status, 403, f);
  await switchTo('view_as', 1);
  assert.equal((await get(boss, `/admin/members/${ana.id}/activity`, { 'X-View-As': 'community' })).status, 403);
  await switchTo('view_as', 0);
  assert.equal((await get(boss, `/admin/members/${crypto.randomUUID()}/activity`)).status, 404);
  assert.equal((await get(boss, '/admin/members/not-an-id/activity')).status, 404);
});

test('owner decision: a moderator may not open a moderator\'s or the Super Admin\'s record; the Super Admin may, except their own', async () => {
  const mod2 = await person('moderator', 'Lena Ortiz');
  const before = (await w.db.prepare('select count(*) as n from audit_log where action = ?1').bind(VIEW_ACTION).first()).n;
  for (const target of [boss, mod2]) {
    for (const f of ['', '?filter=moderation']) {
      const r = await get(mod, `/admin/members/${target.id}/activity${f}`);
      assert.equal(r.status, 403, `${target.name} ${f}`);
      assert.equal(r.body.entries, undefined);
    }
  }
  assert.equal((await get(mod, `/admin/members/${mod.id}/activity`)).status, 403, 'a moderator, their own');
  assert.equal((await get(boss, `/admin/members/${boss.id}/activity`)).status, 403, 'the Super Admin, their own');
  assert.equal((await w.db.prepare('select count(*) as n from audit_log where action = ?1').bind(VIEW_ACTION).first()).n, before, 'refusals list nothing');
  for (const target of [mod, mod2]) assert.equal((await get(boss, `/admin/members/${target.id}/activity`)).status, 200, `Super Admin opens ${target.name}`);
  assert.equal((await get(mod, `/admin/members/${ana.id}/activity`)).status, 200, 'a moderator still opens a member');
});

test('every distinct view is audited (ids only): one line per viewer, member and filter per 10 minutes, "load more" included', async () => {
  assert.equal(VIEW_DEDUP_MINUTES, 10);
  const x = await person('member', 'Noor Haddad');
  const first = await get(boss, `/admin/members/${x.id}/activity?limit=1`);
  assert.equal(first.status, 200);
  assert.deepEqual(first.body.filters.map((f) => f.id), ['account'], 'only buttons with data behind them');
  let lines = await views(x.id);
  assert.equal(lines.length, 1);
  assert.deepEqual([lines[0].actor_id, lines[0].area, lines[0].target_kind, JSON.parse(lines[0].detail).filter], [boss.id, 'access', 'member', 'all']);
  assert.ok(!lines[0].summary.includes('Noor'), 'no names in the line');
  assert.ok(first.body.next, 'Noor has a sign-in and joining, so there is a second page');
  // Within 10 minutes, the same viewer, member and filter (a reload, or "load more") adds no line.
  assert.equal((await get(boss, `/admin/members/${x.id}/activity?limit=1&cursor=${first.body.next}`)).status, 200);
  assert.equal((await get(boss, `/admin/members/${x.id}/activity?limit=1`)).status, 200);
  assert.equal((await views(x.id)).length, 1, 'same view within 10 minutes: one line');
  // Another filter is another view.
  assert.equal((await get(boss, `/admin/members/${x.id}/activity?filter=account`)).status, 200);
  lines = await views(x.id);
  assert.deepEqual(lines.map((l) => JSON.parse(l.detail).filter), ['all', 'account']);
  // Another viewer is another view.
  await get(mod, `/admin/members/${x.id}/activity`);
  lines = await views(x.id);
  assert.equal(lines.length, 3, 'a moderator opening is audited too');
  assert.deepEqual([lines[2].actor_id, JSON.parse(lines[2].detail).filter], [mod.id, 'moderation']);
  // Once the window has passed, "load more" alone (a cursor, no first page) writes a new line.
  const old = new Date(Date.now() - (VIEW_DEDUP_MINUTES + 1) * 60e3).toISOString();
  await w.db.prepare('update audit_log set created_at = ?1, at = ?1 where action = ?2 and target_id = ?3').bind(old, VIEW_ACTION, x.id).run();
  assert.equal((await get(boss, `/admin/members/${x.id}/activity?limit=1&cursor=${first.body.next}`)).status, 200);
  lines = await views(x.id);
  assert.equal(lines.length, 4, 'load more after 10 minutes is audited');
  assert.deepEqual([lines[3].actor_id, JSON.parse(lines[3].detail).filter], [boss.id, 'all']);
  // The review's case: a moderator's Moderation view with a cursor is audited too, never skipped.
  const m1 = await get(mod, `/admin/members/${ana.id}/activity?filter=moderation&limit=1`);
  await w.db.prepare('update audit_log set created_at = ?1, at = ?1 where action = ?2 and target_id = ?3').bind(old, VIEW_ACTION, ana.id).run();
  const beforeMore = (await views(ana.id)).length;
  assert.equal((await get(mod, `/admin/members/${ana.id}/activity?filter=moderation&limit=1&cursor=${m1.body.next}`)).status, 200);
  assert.equal((await views(ana.id)).length, beforeMore + 1, 'cursor request audited');
  const again = (await get(boss, `/admin/members/${x.id}/activity?limit=50`)).body.entries;
  assert.ok(!again.some((e) => e.details.action === VIEW_ACTION));
  assert.deepEqual(again.map((e) => e.kind).sort(), ['joined', 'sign_in']);
});

test('switched back off: 404 module_off again', async () => {
  await switchTo('member_activity_page', 0);
  assert.equal((await get(boss, `/admin/members/${ana.id}/activity`)).status, 404);
});
