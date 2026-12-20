// Piece 5 on the data service: the trash, member invites, page error reports, site health, how long data is kept and
// the upkeep (data-worker/src/modules/operations.js). Each test names the Supabase function or rule it checks against
// (20261113110000_admin_operations.sql unless it says otherwise).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';

let w;
let n = 0;
const LOUNGE = '44444444-4444-4444-8444-000000000001';
const CREW = '44444444-4444-4444-8444-000000000002';
const LAB = '44444444-4444-4444-8444-000000000003';

async function person({ name = 'Test Person', handle, role = 'member', extra = {} } = {}) {
  const id = crypto.randomUUID();
  const token = 'ops' + String(++n).padStart(4, '0') + 'z'.repeat(40);
  handle ??= 'op' + n;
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
const one = (sql, ...binds) => w.db.prepare(sql).bind(...binds).first();
const all = async (sql, ...binds) => (await w.db.prepare(sql).bind(...binds).all()).results;
const iso = (msFromNow) => new Date(Date.now() + msFromNow).toISOString();
const DAY = 86400e3;

async function makePost(author, body = '<p>Hello <b>crew</b></p>', space = null) {
  const id = crypto.randomUUID();
  await w.db.prepare("insert into posts (id, author_id, body, space_id, visibility, created_at) values (?1, ?2, ?3, ?4, 'members', ?5)").bind(id, author.id, body, space, iso(0)).run();
  return id;
}

let admin; let mod; let ana; let ben;

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  await w.db.batch([
    w.db.prepare("insert into spaces (id, slug, name, visibility, kind, created_at) values (?1, 'lounge', 'The Lounge', 'members', 'lounge', '2026-01-01')").bind(LOUNGE),
    w.db.prepare("insert into spaces (id, slug, name, visibility, kind, created_at) values (?1, 'crew', 'Crew Room', 'members', 'group', '2026-01-02')").bind(CREW),
    w.db.prepare("insert into spaces (id, slug, name, visibility, kind, created_at) values (?1, 'lab', 'Indie Film Lab', 'members', 'lab', '2026-01-03')").bind(LAB),
  ]);
  admin = await person({ name: 'Joey Admin', handle: 'joeyadmin', role: 'super_admin' });
  mod = await person({ name: 'Mo Moderator', handle: 'momod', role: 'moderator' });
  ana = await person({ name: 'Ana Reyes', handle: 'anareyes' });
  ben = await person({ name: 'Ben Ito', handle: 'benito' });
});
after(() => w?.mf.dispose());

test('moving a post to the trash: Super Admin only, its label and snapshot, the audit line, then listed (trash_item, trash_label, trash_snapshot)', async () => {
  const p = await makePost(ana);
  assert.deepEqual(errors(await post(mod, '/trash', { kind: 'post', item: p })), ['Only the Super Admin can move things to the trash.']);
  assert.deepEqual(errors(await post(null, '/trash', { kind: 'post', item: p })), ['Only the Super Admin can move things to the trash.']);
  assert.deepEqual(errors(await post(admin, '/trash', { kind: 'film', item: p })), ['That can\'t go in the trash.']);
  assert.deepEqual(errors(await post(admin, '/trash', { kind: 'post', item: crypto.randomUUID() })), ['Not found, or already in the trash.']);

  const r = await post(admin, '/trash', { kind: 'post', item: p, note: '  spam  ' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const entry = r.body;
  assert.ok((await one('select trashed_at, trashed_by from posts where id = ?1', p)).trashed_at);
  const row = await one('select * from trash_items where id = ?1', entry);
  assert.equal(row.label, 'Post by Ana Reyes:  Hello  crew  ');
  assert.equal(row.note, 'spam');
  assert.deepEqual(Object.keys(JSON.parse(row.snapshot)).sort(), ['author_id', 'body', 'created_at', 'id', 'space_id']);
  assert.ok(row.purge_after > iso(29 * DAY) && row.purge_after < iso(31 * DAY), 'kept 30 days');
  const audit = await one("select * from audit_log where summary like 'Moved to the trash:%' order by id desc limit 1");
  assert.equal(audit.target_kind, 'post');
  assert.equal(audit.target_id, p);
  assert.equal(JSON.parse(audit.before).id, p);
  assert.equal(audit.detail, JSON.stringify('spam'));

  assert.deepEqual(errors(await post(admin, '/trash', { kind: 'post', item: p })), ['Not found, or already in the trash.'], 'only once');
  const list = (await get(admin, '/trash')).body;
  assert.equal(list.length, 1);
  assert.deepEqual(Object.keys(list[0]).sort(), ['id', 'item_id', 'kind', 'label', 'note', 'purge_after', 'trashed_at', 'trasher']);
  assert.deepEqual(list[0].trasher, { display_name: 'Joey Admin' });
  assert.deepEqual((await get(admin, `/trash/${entry}`)).body, list[0]);
  assert.deepEqual((await get(mod, '/trash')).body, [], 'only the Super Admin sees the trash');
  assert.equal((await get(mod, `/trash/${entry}`)).body, null);
  assert.equal((await get(null, '/trash')).status, 401);

  assert.deepEqual(errors(await post(mod, `/trash/${entry}/restore`)), ['Only the Super Admin can restore from the trash.']);
  assert.equal((await post(admin, `/trash/${entry}/restore`)).status, 200);
  assert.equal((await one('select trashed_at from posts where id = ?1', p)).trashed_at, null);
  const restored = await one('select restored_at, restored_by from trash_items where id = ?1', entry);
  assert.ok(restored.restored_at);
  assert.equal(restored.restored_by, admin.id);
  const back = await one("select * from audit_log where summary like 'Restored from the trash:%' order by id desc limit 1");
  assert.equal(JSON.parse(back.after).id, p);
  assert.deepEqual(errors(await post(admin, `/trash/${entry}/restore`)), ['That isn\'t in the trash any more.']);
  assert.deepEqual(errors(await post(admin, `/trash/${entry}/purge`)), ['That isn\'t in the trash any more.']);
  assert.deepEqual((await get(admin, '/trash')).body, []);
});

test('what can’t go in the trash: Lab and Lounge, yourself, a super-admin (trash_item)', async () => {
  assert.deepEqual(errors(await post(admin, '/trash', { kind: 'space', item: LAB })), ['Indie Film Lab and The Lounge can\'t be moved to the trash.']);
  assert.deepEqual(errors(await post(admin, '/trash', { kind: 'space', item: LOUNGE })), ['Indie Film Lab and The Lounge can\'t be moved to the trash.']);
  assert.deepEqual(errors(await post(admin, '/trash', { kind: 'member', item: admin.id })), ['You can\'t move your own account to the trash.']);
  const other = await person({ name: 'Second Admin', role: 'super_admin' });
  assert.deepEqual(errors(await post(admin, '/trash', { kind: 'member', item: other.id })), ['A super-admin account can\'t be moved to the trash.']);
  const gone = await person({ name: 'Del Eted', extra: { deleted_at: '2026-01-01T00:00:00.000Z' } });
  assert.deepEqual(errors(await post(admin, '/trash', { kind: 'member', item: gone.id })), ['Not found, or already in the trash.']);
});

test('a trashed member is signed out and hidden from embeds; purging erases the account (trash_item, purge_item, erase_account)', async () => {
  const tess = await person({ name: 'Tess Trashed', handle: 'tesstrash' });
  const p = await makePost(tess, 'Gone soon');
  await w.db.prepare("insert into content_translations (kind, item_id, field, lang, body) values ('post', ?1, 'body', 'es', 'Pronto')").bind(p).run();
  const entry = (await post(admin, '/trash', { kind: 'member', item: tess.id })).body;
  assert.equal((await one('select count(*) as n from sessions where profile_id = ?1', tess.id)).n, 0, 'sign-in ended');
  assert.equal((await get(tess, '/trash')).status, 401);
  assert.equal((await one('select label from trash_items where id = ?1', entry)).label, 'Member: Tess Trashed (@tesstrash)');

  assert.deepEqual(errors(await post(mod, `/trash/${entry}/purge`)), ['Only the Super Admin can delete things for good.']);
  const r = await post(admin, `/trash/${entry}/purge`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const prof = await one('select * from profiles where id = ?1', tess.id);
  assert.equal(prof.display_name, 'Deleted member');
  assert.ok(prof.deleted_at);
  // MEM-001 review: a deleted profile stays hidden like a trashed one (defense in depth), so trashed_at stays set.
  assert.ok(prof.trashed_at);
  assert.equal(prof.email, `${tess.id}@deleted.invalid`);
  assert.equal(await one('select 1 from posts where id = ?1', p), null);
  assert.equal(await one("select 1 from content_translations where item_id = ?1", p), null);
  assert.ok(await one('select 1 from private_handle_holds where handle = ?1 and profile_id = ?2', 'tesstrash', tess.id), 'the handle is held');
  const t = await one('select purged_at, snapshot from trash_items where id = ?1', entry);
  assert.ok(t.purged_at);
  assert.deepEqual(JSON.parse(t.snapshot), { removed: true });
  assert.ok(await one("select 1 from audit_log where summary = 'Deleted for good: Member: Tess Trashed (@tesstrash)' and target_id = ?1", tess.id));
});

test('purging a Space takes its events and projects with it; events, projects and comments go alone (purge_trash_entry)', async () => {
  const sp = crypto.randomUUID();
  const ev = crypto.randomUUID();
  const pr = crypto.randomUUID();
  await w.db.batch([
    w.db.prepare("insert into spaces (id, slug, name, visibility, kind, created_at) values (?1, 'gone-space', 'Gone Space', 'members', 'group', '2026-02-01')").bind(sp),
    w.db.prepare("insert into events (id, title, kind, starts_at, location, summary, space_id, created_by) values (?1, 'Table read', 'workshop', '2026-12-01T18:00:00.000Z', 'Online', 'Read', ?2, ?3)").bind(ev, sp, admin.id),
    w.db.prepare("insert into projects (id, kind, title, stage, summary, space_id, owner_id) values (?1, 'challenge', 'One-minute film', 'idea', 'x', ?2, ?3)").bind(pr, sp, admin.id),
  ]);
  const sEntry = (await post(admin, '/trash', { kind: 'space', item: sp })).body;
  assert.equal((await one('select label from trash_items where id = ?1', sEntry)).label, 'Space: Gone Space');
  assert.equal((await post(admin, `/trash/${sEntry}/purge`)).status, 200);
  assert.equal(await one('select 1 from spaces where id = ?1', sp), null);
  assert.equal(await one('select 1 from events where id = ?1', ev), null);
  assert.equal(await one('select 1 from projects where id = ?1', pr), null);

  const pr2 = crypto.randomUUID();
  await w.db.prepare("insert into projects (id, kind, title, stage, summary, owner_id) values (?1, 'project', 'Short doc', 'idea', 'x', ?2)").bind(pr2, admin.id).run();
  const pEntry = (await post(admin, '/trash', { kind: 'project', item: pr2 })).body;
  assert.equal((await one('select label from trash_items where id = ?1', pEntry)).label, 'Project: Short doc');
  const snap = JSON.parse((await one('select snapshot from trash_items where id = ?1', pEntry)).snapshot);
  assert.equal(snap.title, 'Short doc');
  assert.equal('trashed_at' in snap, false);

  const host = await makePost(ben, 'Host post');
  const c = crypto.randomUUID();
  await w.db.prepare('insert into comments (id, post_id, author_id, body) values (?1, ?2, ?3, ?4)').bind(c, host, ana.id, '<p>Nice cut</p>').run();
  const cEntry = (await post(admin, '/trash', { kind: 'comment', item: c })).body;
  assert.equal((await one('select label from trash_items where id = ?1', cEntry)).label, 'Comment by Ana Reyes:  Nice cut ');
  assert.equal((await post(admin, `/trash/${cEntry}/purge`)).status, 200);
  assert.equal(await one('select 1 from comments where id = ?1', c), null);
  assert.ok(await one('select 1 from posts where id = ?1', host), 'the post stays');
});

async function invited({ name, handle, sent = 0, expires = iso(7 * DAY) } = {}) {
  const p = await person({ name, handle });
  await w.db.prepare('insert into member_invites (profile_id, invited_by, created_at, expires_at, send_count) values (?1, ?2, ?3, ?4, ?5)').bind(p.id, admin.id, iso(0), expires, sent).run();
  return p;
}

test('the invite list is the Super Admin’s, with each member’s name and handle (member_invites read rule)', async () => {
  const ivy = await invited({ name: 'Ivy Invited', handle: 'ivyinv' });
  const rows = (await get(admin, '/member-invites')).body;
  const mine = rows.find((r) => r.profile_id === ivy.id);
  assert.deepEqual(Object.keys(mine).sort(), ['accepted_at', 'cancelled_at', 'created_at', 'expires_at', 'member', 'profile_id', 'send_count']);
  assert.deepEqual(mine.member, { display_name: 'Ivy Invited', handle: 'ivyinv' });
  assert.deepEqual((await get(mod, '/member-invites')).body, []);
});

test('sending an invite again: the old link stops and one new email waits (resend_member_invite)', async () => {
  const rae = await invited({ name: 'Rae Resend', handle: 'raeresend', sent: 1 });
  await w.db.prepare("update member_invites set token_hash = 'old', cancelled_at = ?2 where profile_id = ?1").bind(rae.id, iso(0)).run();
  await w.db.prepare("insert into email_outbox (template, profile_id, data) values ('member_invite', ?1, '{}')").bind(rae.id).run();
  assert.deepEqual(errors(await post(mod, `/member-invites/${rae.id}/resend`)), ['Only the Super Admin sends invites.']);
  assert.deepEqual(errors(await post(admin, `/member-invites/${ana.id}/resend`)), ['There\'s no invite waiting for this member.']);
  assert.equal((await post(admin, `/member-invites/${rae.id}/resend`)).status, 200);
  const inv = await one('select * from member_invites where profile_id = ?1', rae.id);
  assert.equal(inv.token_hash, null);
  assert.equal(inv.cancelled_at, null);
  const mail = await all("select status, last_error, data from email_outbox where profile_id = ?1 and template = 'member_invite' order by id", rae.id);
  assert.deepEqual(mail.map((m) => m.status), ['cancelled', 'queued']);
  assert.equal(mail[0].last_error, 'Replaced by a new invite');
  assert.deepEqual(JSON.parse(mail[1].data), { firstName: 'Rae', inviterName: 'Joey Admin', again: true });
  assert.ok(await one("select 1 from audit_log where summary = 'Sent the email invite again to Rae Resend' and target_id = ?1", rae.id));
  await w.db.prepare('update profiles set trashed_at = ?2 where id = ?1').bind(rae.id, iso(0)).run();
  assert.deepEqual(errors(await post(admin, `/member-invites/${rae.id}/resend`)), ['Restore the member from the trash first.']);
});

test('cancelling an invite cancels its email and puts the member in the trash, all or nothing (cancel_member_invite)', async () => {
  const cal = await invited({ name: 'Cal Cancel', handle: 'calcancel' });
  await w.db.prepare("insert into email_outbox (template, profile_id, data) values ('member_invite', ?1, '{}')").bind(cal.id).run();
  assert.deepEqual(errors(await post(mod, `/member-invites/${cal.id}/cancel`)), ['Only the Super Admin cancels invites.']);
  assert.equal((await post(admin, `/member-invites/${cal.id}/cancel`)).status, 200);
  assert.ok((await one('select cancelled_at from member_invites where profile_id = ?1', cal.id)).cancelled_at);
  assert.equal((await one("select status from email_outbox where profile_id = ?1", cal.id)).status, 'cancelled');
  const t = await one("select * from trash_items where kind = 'member' and item_id = ?1", cal.id);
  assert.equal(t.note, 'Invite cancelled before it was used');
  assert.ok((await one('select trashed_at from profiles where id = ?1', cal.id)).trashed_at);
  assert.deepEqual(errors(await post(admin, `/member-invites/${cal.id}/cancel`)), ['There\'s no invite waiting for this member.']);

  // A member already in the trash: trash_item refuses, so the cancel doesn't happen either.
  const dee = await invited({ name: 'Dee Double', handle: 'deedouble' });
  await w.db.prepare('update profiles set trashed_at = ?2 where id = ?1').bind(dee.id, iso(0)).run();
  assert.deepEqual(errors(await post(admin, `/member-invites/${dee.id}/cancel`)), ['Not found, or already in the trash.']);
  assert.equal((await one('select cancelled_at from member_invites where profile_id = ?1', dee.id)).cancelled_at, null);
});

test('opening an invite link signs the member in, once (redeem_member_invite and accept-invite)', async () => {
  const { issueMemberInviteToken } = await import('../src/modules/operations.js');
  const env = { DB: w.db };
  const amy = await invited({ name: 'Amy Accept', handle: 'amyaccept' });
  await w.db.prepare('delete from sessions where profile_id = ?1').bind(amy.id).run();
  const code = await issueMemberInviteToken(env, amy.id);
  assert.match(code, /^[A-Za-z0-9_-]{43}$/);
  const inv = await one('select * from member_invites where profile_id = ?1', amy.id);
  assert.equal(inv.token_hash, await sha256Hex(code), 'only the hash is kept');
  assert.equal(inv.send_count, 1);
  assert.equal(await issueMemberInviteToken(env, ana.id), null, 'no invite waiting');

  assert.deepEqual(errors(await post(null, '/member-invites/accept', { code: 'short' })), ['This invite link isn’t valid. Ask for a new one.']);
  assert.deepEqual(errors(await post(null, '/member-invites/accept', { code: 'x'.repeat(43) })), ['This invite link isn\'t valid. Ask for a new one.']);
  const r = await post(null, '/member-invites/accept', { code });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.result, 'ok');
  const me = await w.call('/me', { token: r.body.token });
  assert.equal(me.body.me.id, amy.id, 'the new session is Amy’s');
  const after = await one('select accepted_at, token_hash from member_invites where profile_id = ?1', amy.id);
  assert.ok(after.accepted_at);
  assert.equal(after.token_hash, null);
  assert.ok(await one("select 1 from audit_log where summary = 'Accepted the email invite' and actor_id = ?1", amy.id));
  assert.deepEqual(errors(await post(null, '/member-invites/accept', { code })), ['This invite link isn\'t valid. Ask for a new one.'], 'works once');

  const old = await invited({ name: 'Otto Old', handle: 'ottoold' });
  const oldCode = await issueMemberInviteToken(env, old.id);
  await w.db.prepare('update member_invites set expires_at = ?2 where profile_id = ?1').bind(old.id, iso(-DAY)).run();
  assert.deepEqual(errors(await post(null, '/member-invites/accept', { code: oldCode })), ['This invite link has expired. Ask for a new one.']);
  await w.db.prepare('update member_invites set expires_at = ?2, cancelled_at = ?2 where profile_id = ?1').bind(old.id, iso(DAY)).run();
  assert.deepEqual(errors(await post(null, '/member-invites/accept', { code: oldCode })), ['This invite was cancelled.']);
  await w.db.prepare('update member_invites set cancelled_at = null where profile_id = ?1').bind(old.id).run();
  await w.db.prepare('update profiles set trashed_at = ?2 where id = ?1').bind(old.id, iso(0)).run();
  assert.deepEqual(errors(await post(null, '/member-invites/accept', { code: oldCode })), ['This invite was cancelled.']);
});

test('page errors: anyone, trimmed and capped, repeats counted, 500 an hour, never a failure (report_client_error)', async () => {
  const send = (who, body) => post(who, '/client-errors', body);
  const r = await send(null, { message: '  TypeError: x is undefined  ', page: '/feed?q=secret#top', stack: 's'.repeat(5000), browser: 'b'.repeat(400), app_version: 'v'.repeat(80) });
  assert.equal(r.status, 200);
  assert.equal(r.body, null);
  const row = await one("select * from client_errors where message = 'TypeError: x is undefined'");
  assert.equal(row.page, '/feed');
  assert.equal(row.stack.length, 4000);
  assert.equal(row.browser.length, 300);
  assert.equal(row.app_version.length, 60);
  assert.equal(row.profile_id, null);
  await send(ana, { message: 'TypeError: x is undefined', page: '/feed?other=1' });
  assert.equal((await one('select times from client_errors where id = ?1', row.id)).times, 2, 'the same message on the same page within an hour');
  await send(ana, { message: 'Other', page: '/feed' });
  assert.equal((await one("select profile_id from client_errors where message = 'Other'")).profile_id, ana.id);
  assert.equal((await send(null, { message: '   ' })).status, 200);
  assert.equal((await one("select count(*) as n from client_errors where message = ''")).n, 0);
  const big = await w.call('/client-errors', { method: 'POST', body: { message: 'm', stack: 'x'.repeat(40 * 1024) } });
  assert.equal(big.status, 200, 'too large is dropped quietly');
  const bad = await w.call('/client-errors', { method: 'POST', body: undefined, headers: { 'Content-Type': 'application/json' } });
  assert.equal(bad.status, 200);
  await w.db.prepare('delete from client_errors').run();
  const stmts = [];
  for (let i = 0; i < 500; i++) stmts.push(w.db.prepare('insert into client_errors (message, first_at, last_at) values (?1, ?2, ?2)').bind('e' + i, iso(-60e3)));
  await w.db.batch(stmts);
  await send(null, { message: 'one too many' });
  assert.equal(await one("select 1 from client_errors where message = 'one too many'"), null);
  await w.db.prepare('delete from client_errors').run();
});

test('site health for the Super Admin: counts, alerts, settings, errors, runs and AI use (site_health)', async () => {
  assert.deepEqual(errors(await get(mod, '/site-health')), ['Only the Super Admin sees site health.']);
  const waiting = (await one("select count(*) as n from email_outbox where status = 'queued'")).n;
  await w.db.batch([
    w.db.prepare("insert into client_errors (message, times, first_at, last_at, page) values ('Boom', 60, ?1, ?1, '/x')").bind(iso(-3600e3)),
    w.db.prepare("insert into email_outbox (template, profile_id, status, created_at) values ('t', ?1, 'failed', ?2)").bind(ana.id, iso(-DAY)),
    w.db.prepare("insert into email_outbox (template, profile_id, status, created_at) values ('t', ?1, 'queued', ?2)").bind(ana.id, iso(-2 * DAY)),
    w.db.prepare("insert into ai_usage (day, feature, calls, input_tokens, output_tokens) values ('2026-11-19', 'support', 3, 100, 50)"),
  ]);
  const h = (await get(admin, '/site-health')).body;
  assert.equal(h.errors24h, 60);
  assert.equal(h.emailsFailed7d, 1);
  assert.equal(h.emailsWaiting, waiting + 1);
  assert.equal(h.stripeConnected, false);
  assert.equal(h.helperOn, false);
  assert.deepEqual(h.alerts, [
    '60 errors reported in the last day.', '1 emails failed to send this week.', 'Emails have been waiting to send for over a day.',
    'No nightly backup has been recorded yet.', 'The daily upkeep hasn\'t run in the last day and a half.',
  ]);
  assert.equal(h.retention.notifications_read_days, 90);
  assert.equal(h.retention.audit_days, null);
  assert.equal('id' in h.retention, false);
  assert.deepEqual(h.recentErrors.map((e) => [e.message, e.times, e.page]), [['Boom', 60, '/x']]);
  assert.deepEqual(h.aiUsage, [{ day: '2026-11-19', calls: 3, inputTokens: 100, outputTokens: 50 }]);
  assert.deepEqual(h.upkeepRuns, []);
  await w.db.prepare('delete from client_errors').run();
  await w.db.prepare('delete from email_outbox where template = ?1').bind('t').run();
});

test('how long data is kept: Super Admin only, within the limits, with an audit line (save_retention_settings)', async () => {
  assert.deepEqual(errors(await post(mod, '/retention', { settings: { emailsDays: 30 } })), ['Only the Super Admin changes how long things are kept.']);
  assert.equal((await get(mod, '/retention')).body, null);
  assert.deepEqual(errors(await post(admin, '/retention', { settings: { emailsDays: 3 } })), ['One of those numbers is outside what\'s allowed.']);
  assert.deepEqual(errors(await post(admin, '/retention', { settings: { auditDays: 30 } })), ['One of those numbers is outside what\'s allowed.']);
  assert.deepEqual(errors(await post(admin, '/retention', { settings: { emailsDays: 'soon' } })), ['invalid input syntax for type integer: "soon"']);
  assert.equal((await post(admin, '/retention', { settings: { emailsDays: 30, auditDays: 400 } })).status, 200);
  let row = (await get(admin, '/retention')).body;
  assert.equal(row.emails_days, 30);
  assert.equal(row.audit_days, 400);
  assert.equal(row.notifications_read_days, 90, 'the rest stays');
  assert.equal(row.updated_by, admin.id);
  const audit = await one("select * from audit_log where summary = 'Changed how long data is kept' order by id desc limit 1");
  assert.equal(JSON.parse(audit.before).emails_days, 90);
  assert.equal(JSON.parse(audit.after).emails_days, 30);
  assert.equal('updated_at' in JSON.parse(audit.after), false);
  assert.equal((await post(admin, '/retention', { settings: { auditDays: null } })).status, 200);
  row = (await get(admin, '/retention')).body;
  assert.equal(row.audit_days, null, 'auditDays present and empty keeps the log for good');
  assert.equal(row.emails_days, 30);
});

test('the upkeep: due trash goes for good, old data goes, the run is recorded and audited (run_retention)', async () => {
  assert.deepEqual(errors(await post(mod, '/upkeep/run')), ['Only the Super Admin runs the upkeep.']);
  await post(admin, '/retention', { settings: { emailsDays: 30, auditDays: 400 } });
  const old = iso(-500 * DAY);
  const p = await makePost(ben, 'Due for good');
  const entry = (await post(admin, '/trash', { kind: 'post', item: p })).body;
  await w.db.prepare('update trash_items set purge_after = ?2 where id = ?1').bind(entry, iso(-60e3)).run();
  await w.db.batch([
    w.db.prepare("insert into notifications (profile_id, kind, created_at, read_at) values (?1, 'reply', ?2, ?2)").bind(ana.id, iso(-100 * DAY)),
    w.db.prepare("insert into notifications (profile_id, kind, created_at) values (?1, 'reply', ?2)").bind(ana.id, iso(-100 * DAY)),
    w.db.prepare("insert into notifications (profile_id, kind, created_at) values (?1, 'reply', ?2)").bind(ana.id, iso(-400 * DAY)),
    w.db.prepare("insert into email_outbox (template, profile_id, status, created_at) values ('x', ?1, 'sent', ?2)").bind(ana.id, iso(-40 * DAY)),
    w.db.prepare("insert into email_outbox (template, profile_id, status, created_at) values ('x', ?1, 'queued', ?2)").bind(ana.id, iso(-40 * DAY)),
    w.db.prepare("insert into support_conversations (id, member_id, subject, status, closed_at, created_at, last_message_at) values (?1, ?2, 'old', 'closed', ?3, ?3, ?3)").bind(crypto.randomUUID(), ana.id, old),
    w.db.prepare("insert into bug_reports (id, reporter_id, what_happened, status, created_at, updated_at) values (?1, ?2, 'old', 'fixed', ?3, ?3)").bind(crypto.randomUUID(), ana.id, old),
    w.db.prepare("insert into client_errors (message, first_at, last_at) values ('ancient', ?1, ?1)").bind(old),
    w.db.prepare("insert into stripe_events (id, type, livemode, outcome, received_at) values ('evt_1', 'x', 0, 'ok', ?1)").bind(old),
    w.db.prepare("insert into audit_log (actor_id, area, action, created_at, at, summary) values (?1, 'member', 'edit', ?2, ?2, 'Ancient line')").bind(admin.id, old),
    w.db.prepare("insert into audit_log (actor_id, area, action, created_at) values (?1, 'auth', 'sign_in', ?2)").bind(admin.id, old),
  ]);
  const r = await post(admin, '/upkeep/run');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body, {
    trash: 1, notificationsRead: 1, notificationsOld: 1, emails: 1, supportChats: 1, bugReports: 1, errorReports: 1, stripeEvents: 1, auditLines: 2,
  });
  assert.equal(await one('select 1 from posts where id = ?1', p), null);
  assert.ok((await one('select purged_at from trash_items where id = ?1', entry)).purged_at);
  assert.equal((await one("select count(*) as n from email_outbox where template = 'x'")).n, 1, 'waiting emails stay');
  const runRow = await one('select * from retention_runs order by id desc limit 1');
  assert.equal(runRow.by_hand, 1);
  assert.deepEqual(JSON.parse(runRow.removed), r.body, 'the run row holds the same counts');
  const audit = await one("select * from audit_log where summary = 'Ran the data upkeep by hand' order by id desc limit 1");
  assert.deepEqual(JSON.parse(audit.after), r.body);
  const h = (await get(admin, '/site-health')).body;
  assert.equal(h.upkeepRuns[0].byHand, true);
  assert.deepEqual(h.upkeepRuns[0].removed, r.body);
  assert.ok(h.lastUpkeepAt);
  assert.equal(h.alerts.includes('The daily upkeep hasn\'t run in the last day and a half.'), false);

  const { runUpkeep } = await import('../src/modules/operations.js');
  const quiet = await runUpkeep({ DB: w.db });
  assert.equal(quiet.trash, 0);
  assert.equal((await one('select by_hand from retention_runs order by id desc limit 1')).by_hand, 0, 'the scheduled run is not by hand');
});

test('every operations route declares its module and access rule', async () => {
  const { operationsRoutes } = await import('../src/modules/operations.js');
  assert.equal(operationsRoutes.length, 15); // 14, plus GET /upkeep/preview (DEV-PROD-001 rehearsal)
  for (const r of operationsRoutes) {
    assert.equal(r.module, 'operations');
    assert.equal(typeof r.allow, 'function');
  }
});
