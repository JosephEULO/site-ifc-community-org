// The data move reads `wrangler d1 execute --json` output. Wrangler can print more after the JSON (the Nov 26 staging
// load stopped on "Unexpected non-whitespace character after JSON"), so only the first JSON value is read.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { firstJson } from '../tools/move-data/lib.mjs';

const wranglerJson = JSON.stringify([{ results: [{ n: 0 }], success: true, meta: { served_by: 'v3-prod', changes: 0 } }], null, 2);

test('plain wrangler JSON reads as before', () => {
  const { value, rest } = firstJson(wranglerJson);
  assert.equal(value[0].results[0].n, 0);
  assert.equal(rest, '');
});

test('text after the JSON is kept aside, not a failure', () => {
  for (const extra of ['\n🪵  Logs were written to "/home/runner/.wrangler/logs/x.log"\n', '\n[{"results":[]}]\n', '\nUpdate available 4.166.0\n']) {
    const { value, rest } = firstJson(wranglerJson + extra);
    assert.equal(value[0].results[0].n, 0);
    assert.equal(rest, extra.trim());
  }
});

test('text before the JSON is skipped; brackets and quotes inside strings do not confuse it', () => {
  const tricky = JSON.stringify([{ results: [{ bio: 'a ] b } c "quoted" \\ back' }] }]);
  const { value } = firstJson('▲ [WARNING] something\n' + tricky + '\nmore');
  assert.equal(value[0].results[0].bio, 'a ] b } c "quoted" \\ back');
});

test('output with no complete JSON still fails clearly', () => {
  assert.throws(() => firstJson('✘ [ERROR] not authorized'), /no complete JSON/);
  assert.throws(() => firstJson('[{"results": ['), /no complete JSON/);
});
