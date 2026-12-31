// The Support Guide end to end through the real Worker over HTTP: a member never gets in, the owner goes from a question with
// no answer to an approved answer. (This repo's screens are covered by tests/ui.)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';
import { signIn } from '../worker/people.mjs';

let w;
before(async () => { w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } }); });
after(() => w?.mf.dispose());

test('with no AI connected, the owner turns an unanswered question into an answer', async () => {
  await w.db.prepare("insert into community_modules (id, enabled) values ('support_guide', 1)").run();
  const owner = await signIn(w, 'super_admin');
  const post = (path, body) => w.call(`/m/support-guide${path}`, { method: 'POST', token: owner, body });
  const first = (await post('/ask', { question: 'Do you lend out lights?' })).body;
  assert.equal(first.action, 'unanswered');
  const added = (await post('/answers', { question: 'Do you lend out lights?', answer: 'Ask in The Lounge.', sourceLabel: 'Home page', sourceUrl: 'https://www.theindiefilmcollective.org/#community', status: 'approved' })).body;
  assert.equal(added.status, 'approved');
  await post(`/log/${first.id}`, { handled: true });
  const again = (await post('/ask', { question: 'do you lend lights' })).body;
  assert.equal(again.text, 'Ask in The Lounge.'); assert.equal(again.wordsBy, 'answer'); assert.equal(again.draft, false);
  assert.equal((await w.call('/m/support-guide/log', { token: owner })).body.waiting, 0);
  assert.equal((await w.call('/m/support-guide/log', { token: await signIn(w, 'member') })).status, 403);
});
