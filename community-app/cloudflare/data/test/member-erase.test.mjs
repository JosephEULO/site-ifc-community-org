// Deleting a member clears every member-linked table (MEM-001, review of PR #116). Two checks:
// 1. The schema: every foreign key to profiles(id), and every column that holds a profile id without one, has a decision
//    in src/memberLinks.js. A migration that adds a member-linked column without one fails this test.
// 2. The data: one row is seeded in every member-linked table for one member, that member is deleted (Super Admin
//    Delete, the trash purge and self-delete share the erase), and nothing linked to them is left, except what is kept
//    on purpose: the audit lines, the deletion record, the handle hold, and the credits on other people's projects, which
//    keep the name only. Made-up people only.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { MEMBER_LINKS, NOT_MEMBER_LINKS } from '../src/memberLinks.js';

const DAY = 86400e3;
let w; let tables = []; let fks = new Map(); let cols = new Map(); let ddl = new Map();

// A column name that may hold a profile id. Each match needs a decision: in MEMBER_LINKS or in NOT_MEMBER_LINKS.
const LOOKS_LINKED = /(^|_)(profile|member|author|sender|recipient|user|owner|actor|creator|invitee|inviter|follower|followee|blocker|blocked|viewer|voter|requester|reviewer|host|speaker|poster|uploader|referrer|referred|subject|target|person|account)(_id)?$|_by$|_to$/;

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  tables = (await w.db.prepare("select name, sql from sqlite_master where type = 'table' and name not like 'sqlite_%' and name not like '_cf_%' and name <> 'd1_migrations' order by name").all()).results
    .map((r) => { ddl.set(r.name, String(r.sql ?? '')); return r.name; });
  for (const t of tables) {
    fks.set(t, (await w.db.prepare(`pragma foreign_key_list("${t}")`).all()).results);
    cols.set(t, (await w.db.prepare(`pragma table_info("${t}")`).all()).results);
  }
});
after(async () => { await w?.mf.dispose(); });

test('the schema: every member-linked column has a decision in memberLinks.js, and every decision is a real column', () => {
  const linked = new Set();
  for (const t of tables) for (const f of fks.get(t)) if (f.table === 'profiles') linked.add(`${t}.${f.from}`);
  const missing = [...linked].filter((k) => !(k in MEMBER_LINKS));
  assert.deepEqual(missing, [], 'foreign keys to profiles with no decision in MEMBER_LINKS');
  const byName = [];
  for (const t of tables) {
    if (t === 'profiles') continue;
    for (const c of cols.get(t)) {
      const k = `${t}.${c.name}`;
      if (LOOKS_LINKED.test(c.name) && !(k in MEMBER_LINKS) && !NOT_MEMBER_LINKS.includes(k)) byName.push(k);
    }
  }
  assert.deepEqual(byName, [], 'columns that look member-linked with no decision (MEMBER_LINKS or NOT_MEMBER_LINKS)');
  const stale = Object.keys(MEMBER_LINKS).filter((k) => { const [t, c] = k.split('.'); return !cols.get(t)?.some((x) => x.name === c); });
  assert.deepEqual(stale, [], 'decisions for columns that no longer exist');
  assert.ok(linked.size > 200, `the scan found the member links (${linked.size})`);
});

// One row per table, made from the schema: the member's id in the column under test, a made-up value that passes the
// table's checks everywhere else, and a parent row for every other foreign key.
const isoNow = () => new Date().toISOString();
const CANDIDATES = {
  text: () => [crypto.randomUUID(), 'x', isoNow(), '[]', '{}', 'https://example.test/x', 'a@example.test', 'Director', '2026-12-19', 'US', 'abc'],
  integer: () => [1, 0, 2026, 2, 100, 5],
  real: () => [1.5, 0, 1],
};
function choicesFor(table, col) {
  const sql = ddl.get(table);
  const name = col.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // A check (col in ('a', 'b')) offers its own values first.
  const m = sql.match(new RegExp(`"?${name}"?\\s+in\\s*\\(([^)]*)\\)`, 'i'));
  const listed = m ? m[1].split(',').map((v) => v.trim().replace(/^'(.*)'$/, '$1')).map((v) => (/^-?\d+$/.test(v) ? Number(v) : v)) : [];
  const type = /int/i.test(col.type) ? 'integer' : /real|float|double|num/i.test(col.type) ? 'real' : 'text';
  return [...listed, ...CANDIDATES[type]()];
}

const seeded = new Map(); // table -> { key: value of the column other tables point at }
async function seedRow(table, fixed = {}, depth = 0) {
  if (depth > 6) throw new Error(`too deep at ${table}`);
  const info = cols.get(table);
  const pick = new Map(); // column -> index into its choices
  const choices = new Map(info.map((c) => [c.name, choicesFor(table, c)]));
  const values = {};
  const parents = async (fresh) => {
    for (const f of fks.get(table)) {
      if (f.from in fixed) continue;
      const c = info.find((x) => x.name === f.from);
      if (!c?.notnull && !c?.pk) continue;
      if (f.table === 'profiles') { values[f.from] = fixed.__other; continue; }
      if (f.table === table) continue;
      const parent = fresh ? await seedRow(f.table, { __other: fixed.__other }, depth + 1) : await seedParent(f.table, fixed.__other, depth + 1);
      values[f.from] = parent[f.to ?? 'id'];
    }
  };
  await parents(false);
  let freshTries = 0;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const row = { ...values };
    for (const c of info) {
      if (c.name in fixed) { row[c.name] = fixed[c.name]; continue; }
      if (c.name in values) continue;
      if (c.pk && /int/i.test(c.type)) continue;
      if (c.pk || (c.notnull && c.dflt_value === null) || pick.has(c.name)) row[c.name] = choices.get(c.name)[(pick.get(c.name) ?? 0) % choices.get(c.name).length];
    }
    const names = Object.keys(row);
    try {
      const r = await w.db.prepare(`insert into "${table}" (${names.map((n) => `"${n}"`).join(', ')}) values (${names.map((_, i) => `?${i + 1}`).join(', ')}) returning *`)
        .bind(...names.map((n) => row[n])).first();
      return r;
    } catch (e) {
      const msg = String(e?.message ?? e);
      const nn = msg.match(/NOT NULL constraint failed: \w+\.(\w+)/);
      if (nn) { pick.set(nn[1], 0); continue; }
      if (/UNIQUE|PRIMARY KEY/.test(msg)) {
        for (const c of info) if (typeof row[c.name] === 'string' && !(c.name in fixed)) choices.get(c.name).unshift(crypto.randomUUID());
        // The same parent row may be what clashes: make new ones.
        if (freshTries++ < 3) await parents(true);
        continue;
      }
      const ck = msg.match(/CHECK constraint failed: (.*)/);
      if (ck) {
        const hit = info.filter((c) => !(c.name in fixed) && !(c.name in values) && new RegExp(`\\b${c.name}\\b`).test(ck[1]));
        if (!hit.length) throw new Error(`${table}: ${msg}`);
        for (const c of hit) pick.set(c.name, (pick.get(c.name) ?? 0) + 1);
        continue;
      }
      throw new Error(`${table}: ${msg} ${JSON.stringify(row).slice(0, 300)}`);
    }
  }
  throw new Error(`${table}: no row passed its checks`);
}
async function seedParent(table, other, depth) {
  if (!seeded.has(table)) seeded.set(table, await seedRow(table, { __other: other }, depth));
  return seeded.get(table);
}

async function person(name) {
  const id = crypto.randomUUID();
  const handle = 'er' + id.slice(0, 8);
  await w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, ?5, '')")
    .bind(id, `${handle}@example.test`, name, handle, name === 'Rae Okafor' ? 'super_admin' : 'member').run();
  const token = 'tok-er' + id.replace(/-/g, '').slice(0, 30) + 'e'.repeat(20);
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + DAY).toISOString()).run();
  return { id, token, handle, email: `${handle}@example.test`, name };
}

test('Delete: one row in every member-linked table, then nothing linked to the member is left but what is kept on purpose', async () => {
  const boss = await person('Rae Okafor');
  const other = await person('Eli Brooks');
  const x = await person('Nora Vance');
  await w.db.prepare("insert or replace into community_modules (id, enabled) values ('member_actions', 1)").run();
  // A project of someone else's that the member is credited on: the credit keeps the name only.
  const othersProject = await seedRow('projects', { __other: other.id, owner_id: other.id });
  // Three tables with composite keys the generic seeder can't fill: made by hand, on made-up parents.
  const HAND = {
    'poll_votes.profile_id': async () => {
      const post = await seedRow('posts', { __other: other.id, author_id: other.id });
      await w.db.prepare("insert into poll_options (post_id, idx, label) values (?1, 0, 'Yes')").bind(post.id).run();
      await w.db.prepare('insert into poll_votes (post_id, profile_id, idx) values (?1, ?2, 0)').bind(post.id, x.id).run();
    },
    'profile_roles.profile_id': async () => {
      const role = await seedRow('roles', { __other: other.id });
      await w.db.prepare('insert into profile_roles (profile_id, role_id, rank) values (?1, ?2, 1)').bind(x.id, role.id).run();
    },
    // A table-level check (starts_at < ends_at) names no single column to vary.
    'beta_bug_bashes.created_by': async () => {
      await w.db.prepare("insert into beta_bug_bashes (id, starts_at, ends_at, created_by, created_at) values (?1, '2026-12-01', '2026-12-02', ?2, ?3)").bind(crypto.randomUUID(), x.id, isoNow()).run();
    },
    'beta_bug_bashes.cancelled_by': async () => {
      await w.db.prepare("insert into beta_bug_bashes (id, starts_at, ends_at, cancelled_by, created_at) values (?1, '2026-12-01', '2026-12-02', ?2, ?3)").bind(crypto.randomUUID(), x.id, isoNow()).run();
    },
    'resource_versions.created_by': async () => {
      const r = await seedRow('resources', { __other: other.id });
      await w.db.prepare('insert into resource_versions (resource_id, version, created_by) values (?1, 1, ?2)').bind(r.id, x.id).run();
    },
  };
  // One row per member-linked column, the member's id in it.
  const failed = [];
  let rows = 0;
  for (const [key, what] of Object.entries(MEMBER_LINKS)) {
    const [table, col] = key.split('.');
    if (table === 'profiles' || what === 'keep') continue;
    const fixed = { __other: other.id, [col]: x.id };
    if (table === 'project_members') fixed.project_id = othersProject.id;
    if (HAND[key]) { await HAND[key](); rows += 1; continue; }
    try { await seedRow(table, fixed); rows += 1; } catch (e) {
      // A table that holds one settings row (made by its migration): the member's id goes on that row.
      const r = await w.db.prepare(`update "${table}" set "${col}" = ?1 where rowid = (select rowid from "${table}" limit 1)`).bind(x.id).run().catch(() => null);
      if (r?.meta?.changes === 1) rows += 1; else failed.push(`${key}: ${String(e.message).slice(0, 220)}`);
    }
  }
  assert.deepEqual(failed, [], 'every member-linked table got a row');
  assert.ok(rows > 200, `rows seeded: ${rows}`);
  // Rows by email, not id.
  await w.db.prepare("insert into newsletter_subscribers (email, created_at) values (?1, ?2)").bind(x.email, isoNow()).run().catch(() => {});

  // A report about one of her messages, with her words in it: it goes with her (not just unlinked).
  const report = await seedRow('message_reports', { __other: other.id, author_id: x.id });
  const reportKey = Object.keys(report).includes('id') ? 'id' : Object.keys(report)[0];
  // Audit lines that name her: kept, with her name, handle and email replaced by "Deleted member".
  const line = (summary, detail) => w.db.prepare("insert into audit_log (actor_id, area, action, detail, summary, target_kind, target_id) values (?1, 'onboarding', 'decline', ?2, ?3, 'member', ?4) returning id")
    .bind(boss.id, JSON.stringify(detail), summary, x.id).first();
  const hers = await line('Declined Nora Vance as Editor', { note: `@${x.handle} wrote from ${x.email}` });
  const theirs = await line('Approved Eli Brooks as Gaffer', { note: 'Eli Brooks' });

  const del = await w.call(`/admin/members/${x.id}/delete`, { method: 'POST', token: boss.token, body: { confirm_text: 'DELETE' } });
  assert.equal(del.status, 200, JSON.stringify(del.body));

  const left = [];
  for (const [key, what] of Object.entries(MEMBER_LINKS)) {
    if (what === 'keep') continue;
    const [table, col] = key.split('.');
    const n = (await w.db.prepare(`select count(*) as n from "${table}" where "${col}" = ?1`).bind(x.id).first()).n;
    if (n) left.push(`${key}: ${n}`);
  }
  assert.deepEqual(left, [], 'nothing linked to the deleted member is left');
  assert.equal((await w.db.prepare(`select count(*) as n from message_reports where "${reportKey}" = ?1`).bind(report[reportKey]).first()).n, 0, 'the report about her message, with her words, is gone');
  const scrubbed = await w.db.prepare('select summary, detail, action, target_id from audit_log where id = ?1').bind(hers.id).first();
  assert.deepEqual({ ...scrubbed }, { summary: 'Declined Deleted member as Editor', detail: JSON.stringify({ note: 'Deleted member wrote from Deleted member' }), action: 'decline', target_id: x.id },
    'the audit line stays (ids and action) with her name, handle and email scrubbed');
  assert.equal((await w.db.prepare('select summary from audit_log where id = ?1').bind(theirs.id).first()).summary, 'Approved Eli Brooks as Gaffer', 'other lines untouched');
  const anyLeft = await w.db.prepare("select count(*) as n from audit_log where summary like '%Nora Vance%' or detail like ?1 or detail like ?2").bind(`%${x.handle}%`, `%${x.email}%`).first();
  assert.equal(anyLeft.n, 0, 'her name, handle and email are in no audit line');
  // Kept on purpose: the audit line (written in the same batch as the erase), the deletion record, the handle hold and
  // the policy acceptances (append-only legal record).
  assert.equal((await w.db.prepare("select count(*) as n from audit_log where action = 'member_removed' and target_id = ?1").bind(x.id).first()).n, 1);
  assert.equal((await w.db.prepare('select count(*) as n from account_deletions where profile_id = ?1').bind(x.id).first()).n, 1);
  const credit = await w.db.prepare('select * from project_former_credits where project_id = ?1').bind(othersProject.id).first();
  assert.equal(credit?.name, 'Nora Vance', 'the credit keeps the name');
  assert.ok(!JSON.stringify(credit).includes(x.id), 'and nothing that points at the account');
  assert.equal((await w.db.prepare('select count(*) as n from newsletter_subscribers where lower(email) = lower(?1)').bind(x.email).first()).n, 0);
  // The profile row stays as a tombstone, hidden like a trashed one everywhere (defense in depth).
  const p = await w.db.prepare('select display_name, deleted_at, trashed_at, email from profiles where id = ?1').bind(x.id).first();
  assert.equal(p.display_name, 'Deleted member');
  assert.ok(p.deleted_at && p.trashed_at, 'deleted and hidden');
  assert.ok(!p.email.includes('example.test'));
  // The other member's rows are still there.
  assert.equal((await w.db.prepare('select count(*) as n from profiles where id = ?1 and deleted_at is null').bind(other.id).first()).n, 1);
});

test('self-delete uses the same erase: a lounge message and a talent listing go, nothing shows again', async () => {
  const other = await person('Ivy Chen');
  const me = await person('Theo Grant');
  const handle = (await w.db.prepare('select handle from profiles where id = ?1').bind(me.id).first()).handle;
  for (const key of ['lounge_messages', 'talent_listings']) {
    const col = Object.keys(MEMBER_LINKS).find((k) => k.startsWith(key + '.') && MEMBER_LINKS[k] === 'delete').split('.')[1];
    await seedRow(key, { __other: other.id, [col]: me.id });
  }
  const ok = await w.call('/account/delete', { method: 'POST', token: me.token, body: { confirmHandle: handle } });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  const left = [];
  for (const [key, what] of Object.entries(MEMBER_LINKS)) {
    if (what === 'keep') continue;
    const [table, col] = key.split('.');
    const n = (await w.db.prepare(`select count(*) as n from "${table}" where "${col}" = ?1`).bind(me.id).first()).n;
    if (n) left.push(`${key}: ${n}`);
  }
  assert.deepEqual(left, []);
});

// R-003 (review 6427103888): the scrub touches only the audit lines linked to the member by id, and only string values.
// A member named "Film" with the handle "level": lines about other people that use those words, as text or as JSON keys,
// stay byte for byte as they were.
test('audit scrub: only her linked lines change, only their string values, never keys; a common one-word name is left', async () => {
  const boss = await person('Rae Okafor');
  const other = await person('Eli Brooks');
  const id = crypto.randomUUID();
  const film = { id, handle: 'level', email: 'level.film@example.test' };
  await w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, 'Film', 'level', 'member', '')")
    .bind(id, film.email).run();
  await w.db.prepare("insert or replace into community_modules (id, enabled) values ('member_actions', 1)").run();
  const add = (actor, target, summary, detail, before = null, after = null) => w.db.prepare(`insert into audit_log
      (actor_id, area, action, detail, summary, target_kind, target_id, "before", "after") values (?1, 'admin', 'edit', ?2, ?3, 'member', ?4, ?5, ?6) returning id`)
    .bind(actor, detail, summary, target, before, after).first();
  // Unrelated lines: other subject, other actor, her id nowhere. Odd spacing on purpose: the bytes must not move.
  const unrelated = [
    await add(boss.id, other.id, 'Changed the Film of a sanction', '{"level":3}'),
    await add(boss.id, other.id, 'Set level 2 for @level fans', '{"level":2,"title":"Film school"}', '{ "level" : 1 }', '{"level":2,  "@level":"@level"}'),
    await add(other.id, null, `Wrote to ${film.email.toUpperCase()}`, '{"to":"Film","handle":"level"}'),
  ];
  const raw = async (rid) => ({ ...(await w.db.prepare('select summary, detail, "before", "after", hex(summary) as hs, hex(detail) as hd, hex("before") as hb, hex("after") as ha from audit_log where id = ?1').bind(rid).first()) });
  const beforeBytes = await Promise.all(unrelated.map((l) => raw(l.id)));
  // Linked lines: she is the subject, she acted, or her id is a JSON value.
  const subject = await add(boss.id, id, `Suspended @level (Film), wrote to ${film.email}`, JSON.stringify({ level: 2, note: '@level asked; Film crew', '@level': '@level' }));
  const actor = await add(id, other.id, 'Posted as @level', '{"level":1}', JSON.stringify({ by: '@level' }), '{"by":"@level later","n":12345678901234567, "x" : 1.50}');
  const byValue = await add(boss.id, other.id, 'Moved a credit', JSON.stringify({ member: id, note: `from @level <${film.email}>`, title: 'Film' }));
  const theirs = await add(boss.id, other.id, `Mentioned ${id} in passing, @level`, '{"note":"@level"}');

  const del = await w.call(`/admin/members/${id}/delete`, { method: 'POST', token: boss.token, body: { confirm_text: 'DELETE' } });
  assert.equal(del.status, 200, JSON.stringify(del.body));

  assert.deepEqual(await Promise.all(unrelated.map((l) => raw(l.id))), beforeBytes, 'lines about other people are byte-identical');
  assert.equal((await raw(theirs.id)).summary, `Mentioned ${id} in passing, @level`, 'her id only in free text does not link a line');
  const s = await raw(subject.id);
  assert.equal(s.summary, 'Suspended Deleted member (Film), wrote to Deleted member', 'her @handle and email go; "Film" is a common word and stays');
  assert.deepEqual(JSON.parse(s.detail), { level: 2, note: 'Deleted member asked; Film crew', '@level': 'Deleted member' }, 'keys stay, string values are scrubbed');
  const a = await raw(actor.id);
  assert.equal(a.summary, 'Posted as Deleted member');
  assert.equal(a.detail, '{"level":1}', 'a value with nothing to scrub is not rewritten');
  assert.deepEqual(JSON.parse(a.before), { by: 'Deleted member' });
  assert.equal(a.after, '{"by":"Deleted member later","n":12345678901234567,"x":1.50}', 'only the string changes: numbers stay exactly as written');
  const v = await raw(byValue.id);
  assert.deepEqual(JSON.parse(v.detail), { member: id, note: 'from Deleted member <Deleted member>', title: 'Film' }, 'a line linked by a JSON value is scrubbed too');
});

test('audit scrub terms: email, @handle as a whole token, the full name only when it is safe to look for', async () => {
  const { auditScrubTerms, auditScrubText } = await import('../src/modules/operations.js');
  const t = auditScrubTerms({ email: 'nv@example.test', handle: 'nv', display_name: '  Nora   Vance ' });
  assert.equal(auditScrubText('Declined Nora Vance and Nora Vancey; @nv, @nvx, a@nv.test, NV@EXAMPLE.TEST', t),
    'Declined Deleted member and Nora Vancey; Deleted member, @nvx, a@nv.test, Deleted member');
  assert.equal(auditScrubTerms({ email: '', handle: '', display_name: 'Ana' }).length, 0, 'a name under four characters is skipped');
  assert.equal(auditScrubTerms({ email: '', handle: '', display_name: 'Studio' }).length, 0, 'a single common word is skipped');
  assert.equal(auditScrubTerms({ email: '', handle: '', display_name: 'Zendaya' }).length, 1, 'an uncommon single name is scrubbed');
});
