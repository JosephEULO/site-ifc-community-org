// Text with line breaks (a bio, a caption) must survive the move exactly, with every SQL statement on one line,
// because the dry run reads one statement per line. Runs on a local D1 copy; nothing leaves the machine.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Miniflare } from 'miniflare';
import { sqlLiteral, insertStatements } from '../tools/move-data/lib.mjs';

const samples = [
  'Line one\nLine two',
  'Windows breaks\r\nhere\r\nand a lone \r too',
  "It's a \"quoted\" bio\nwith émoji 🎬 and 'quotes'",
  'Many\n'.repeat(3000) + 'end',
  'plain text, no breaks',
  '',
];

test('text with line breaks becomes one-line SQL and comes back exactly the same', async () => {
  const mf = new Miniflare({ modules: true, script: 'export default { fetch() { return new Response("") } }', compatibilityDate: '2026-08-01', d1Databases: { DB: 'linebreaks' } });
  const db = await mf.getD1Database('DB');
  try {
    await db.prepare('create table notes (id integer primary key, body text)').run();
    const stmts = insertStatements({ name: 'notes' }, samples.map((body, i) => ({ id: i + 1, body })));
    for (const s of stmts) assert.ok(!/[\r\n]/.test(s), 'a statement must not contain a line break');
    // Same path as the dry run: join with line breaks, split on them, run each line.
    const lines = stmts.join('\n').split('\n').filter((l) => l.trim());
    await db.batch(lines.map((l) => db.prepare(l)));
    const { results } = await db.prepare('select id, body, typeof(body) as t from notes order by id').all();
    assert.deepEqual(results.map((r) => r.body), samples);
    assert.ok(results.every((r) => r.t === 'text'), 'stored as text, not as a blob');
  } finally { await mf.dispose(); }
});

test('plain text keeps the readable quoted form', () => {
  assert.equal(sqlLiteral("it's"), "'it''s'");
  assert.equal(sqlLiteral('a\nb'), "cast(X'610a62' as text)");
  assert.equal(sqlLiteral(null), 'null');
});
