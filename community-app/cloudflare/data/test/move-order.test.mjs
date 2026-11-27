// Remote D1 imports check links as each statement runs (Nov 26: the staging load stopped on "FOREIGN KEY constraint
// failed"), so the move's SQL must load with every link checked immediately: no deferred checks, one statement at a
// time. A post's best answer (posts.best_answer_id -> comments, while comments -> posts) is the loop that needs care.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { Miniflare } from 'miniflare';
import { writeSyntheticExport } from '../tools/move-data/synthetic.mjs';
import { laterLinks, loadOrder } from '../tools/move-data/lib.mjs';
import { splitSql } from './helpers.mjs';

const root = new URL('..', import.meta.url).pathname;

test('only the posts -> comments best-answer link loops back', () => {
  assert.deepEqual([...laterLinks(loadOrder())], [['posts', ['best_answer_id']]]);
});

test('every table, with a best answer set, loads one statement at a time with links checked immediately', async () => {
  const out = mkdtempSync(join(tmpdir(), 'move-order-'));
  writeSyntheticExport(out, 2);
  const posts = JSON.parse(readFileSync(join(out, 'raw', 'posts.json'), 'utf8'));
  const comments = JSON.parse(readFileSync(join(out, 'raw', 'comments.json'), 'utf8'));
  const answer = comments.find((c) => posts.some((p) => p.id === c.post_id));
  const post = posts.find((p) => p.id === answer.post_id);
  post.best_answer_id = answer.id;
  writeFileSync(join(out, 'raw', 'posts.json'), JSON.stringify(posts));
  execFileSync('node', [join(root, 'tools/move-data/move.mjs'), 'build', '--out', out]);

  const mf = new Miniflare({ modules: true, script: 'export default { fetch() { return new Response("") } }', compatibilityDate: '2026-08-01', d1Databases: { DB: 'order' } });
  const db = await mf.getD1Database('DB');
  try {
    for (const f of readdirSync(join(root, 'migrations')).sort()) {
      for (const s of splitSql(readFileSync(join(root, 'migrations', f), 'utf8'))) await db.prepare(s).run();
    }
    const failures = [];
    for (const f of readdirSync(join(out, 'sql')).sort()) {
      const sql = readFileSync(join(out, 'sql', f), 'utf8');
      assert.ok(!/defer_foreign_keys/i.test(sql), 'no deferred link checks');
      for (const s of sql.split('\n').filter((l) => l.trim())) {
        try { await db.prepare(s).run(); } catch (e) { failures.push(`${e.message.slice(0, 60)}: ${s.slice(0, 60)}`); }
      }
    }
    assert.deepEqual(failures, []);
    const got = await db.prepare('select best_answer_id from posts where id = ?1').bind(post.id).first();
    assert.equal(got.best_answer_id, answer.id);
  } finally { await mf.dispose(); }
});
