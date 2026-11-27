// The Supabase -> D1 data move: translation, a full rehearsal over every table, real value shapes,
// and that a moved member signs in to their own account rather than a new one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { startWorker, root } from './helpers.mjs';
import { schema, translateValue, translateRow, loadOrder, buildFiles, compareCounts, tablesToMove } from '../tools/move-data/lib.mjs';
import { writeSyntheticExport } from '../tools/move-data/synthetic.mjs';

const tableOf = (name) => schema.tables.find((t) => t.name === name);

async function load(db, rowsByTable) {
  for (const f of buildFiles(loadOrder(), rowsByTable)) {
    const stmts = f.split('\n').filter((l) => l.trim());
    await db.batch(stmts.map((s) => db.prepare(s)));
  }
}

test('values: true/false, lists, JSON, times, enums', () => {
  assert.equal(translateValue('bool', true), 1);
  assert.equal(translateValue('bool', false), 0);
  assert.equal(translateValue('_text', ['a', 'b c']), '["a","b c"]');
  assert.equal(translateValue('_text', '{a,"b c"}'), '["a","b c"]');
  assert.equal(translateValue('jsonb', { x: [1] }), '{"x":[1]}');
  assert.equal(translateValue('timestamptz', '2026-11-14T11:41:37.703732+00:00'), '2026-11-14T11:41:37.703Z');
  assert.equal(translateValue('int8', '42'), 42);
  assert.equal(translateValue('platform_role', 'moderator'), 'moderator');
  assert.throws(() => translateValue('platform_role', 'owner'));
});

test('profiles: real people keep their address, demo and AI accounts get one that can never get mail', () => {
  const emails = new Map([['a', 'Joey@Example.test'], ['b', 'bot@example.test']]);
  const base = { handle: 'h', display_name: 'D', created_at: '2026-11-14T11:41:37+00:00' };
  const real = translateRow(tableOf('profiles'), { ...base, id: 'a', is_ai: false, is_demo: false }, { emails });
  const ai = translateRow(tableOf('profiles'), { ...base, id: 'b', is_ai: true }, { emails });
  assert.equal(real.email, 'joey@example.test');
  assert.equal(ai.email, 'b@demo.invalid');
});

test('rehearsal: every table, made-up rows, loads with all links intact and every count matching', async () => {
  const out = mkdtempSync(join(tmpdir(), 'move-'));
  const counts = writeSyntheticExport(out, 2);
  assert.equal(Object.keys(counts).length, tablesToMove().length);
  const run = (cmd) => execFileSync('node', [join(root, 'tools/move-data/move.mjs'), cmd, '--out', out], { encoding: 'utf8' });
  run('build');
  run('load-local');
  const report = JSON.parse(readFileSync(join(out, 'report.json'), 'utf8'));
  assert.equal(report.ok, true, report.rows.filter((r) => !r.ok).map((r) => r.table).join(', '));
  assert.ok(readFileSync(join(out, 'report.md'), 'utf8').includes('Broken links between tables: none'));
});

test('real staging settings rows load with the right shapes', async () => {
  const sample = JSON.parse(readFileSync(join(root, 'test/fixtures/real-sample.json'), 'utf8'));
  delete sample._note;
  const w = await startWorker();
  try {
    const rowsByTable = new Map(Object.entries(sample).map(([name, rows]) => [name, rows.map((r) => translateRow(tableOf(name), r, { emails: new Map() }))]));
    await load(w.db, rowsByTable);
    const counts = {};
    for (const name of Object.keys(sample)) counts[name] = (await w.db.prepare(`select count(*) as n from "${name}"`).first()).n;
    assert.equal(compareCounts(Object.fromEntries(Object.entries(sample).map(([k, v]) => [k, v.length])), counts).ok, true);
    const actor = await w.db.prepare("select aliases, active, created_at from roles where id = 'actor'").first();
    assert.deepEqual(JSON.parse(actor.aliases), ['performer', 'actress']);
    assert.equal(actor.active, 1);
    const lang = await w.db.prepare('select enabled_languages, auto_translate from language_settings').first();
    assert.deepEqual(JSON.parse(lang.enabled_languages), ['en', 'es', 'fr', 'pt']);
    // Supabase's module switches replace the ones D1 starts with; Worker-only switches stay.
    const fiscal = await w.db.prepare("select enabled from community_modules where id = 'fiscal_sponsorship'").first();
    assert.equal(fiscal.enabled, 0);
    assert.ok(await w.db.prepare("select 1 from community_modules where id = 'open_join'").first());
  } finally { await w.mf.dispose(); }
});

test('a moved member signs in to the same account, keeps their role, and demo accounts cannot sign in', async () => {
  const sent = [];
  const w = await startWorker({
    bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789', BREVO_API_KEY: 'fake', BREVO_SENDER_EMAIL: 'hello@example.test' },
    outbound: async (req) => {
      if (new URL(req.url).hostname === 'api.brevo.com') { sent.push(await req.json()); return new Response('{}', { status: 201 }); }
      return new Response('blocked', { status: 599 });
    },
  });
  try {
    const emails = new Map([['11111111-1111-4111-8111-111111111111', 'joey@example.test']]);
    const row = (id, extra) => ({ id, handle: 'h-' + id.slice(0, 4), display_name: 'Person', created_at: '2026-11-14T11:41:37+00:00', platform_role: 'member', ...extra });
    const profiles = [
      row('11111111-1111-4111-8111-111111111111', { platform_role: 'super_admin', is_ai: false }),
      row('22222222-2222-4222-8222-222222222222', { is_ai: true }),
    ].map((r) => translateRow(tableOf('profiles'), r, { emails }));
    await load(w.db, new Map([['profiles', profiles]]));

    await w.call('/auth/email/start', { method: 'POST', body: { email: 'Joey@example.test' } });
    const code = /(\d{6})/.exec(sent.at(-1).subject)[1];
    const v = await w.call('/auth/email/verify', { method: 'POST', body: { join: true, email: 'joey@example.test', code } });
    assert.equal(v.body.result, 'ok');
    assert.equal(v.body.isNew, false);
    const me = await w.call('/me', { token: v.body.token });
    assert.equal(me.body.me.id, '11111111-1111-4111-8111-111111111111');
    assert.equal(me.body.me.platform_role, 'super_admin');

    const before = sent.length;
    const demo = await w.call('/auth/email/start', { method: 'POST', body: { email: '22222222-2222-4222-8222-222222222222@demo.invalid' } });
    assert.equal(sent.length, before, 'no code is sent to a demo address');
    assert.notEqual(demo.status, 500);
  } finally { await w.mf.dispose(); }
});
