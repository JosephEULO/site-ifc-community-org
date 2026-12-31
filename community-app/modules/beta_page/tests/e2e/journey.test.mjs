// The pilot program page end to end: a guest reads it over HTTP once the Super Admin switches it on, and the page's data
// follows a phase the Super Admin moves. Joining is untouched: the page never opens sign-up.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';

let w;
before(async () => { w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } }); });
after(() => w?.mf.dispose());

test('a guest reads the page and sees a moved phase', async () => {
  await w.db.prepare("insert into community_modules (id, enabled) values ('beta_page', 1)").run();
  await w.db.prepare("update beta_phases set ends_on = '2027-02-07' where id = 'desktop'").run();
  await w.db.prepare("update beta_phases set starts_on = '2027-02-08' where id = 'mobile'").run();
  const r = (await w.call('/m/beta-page/info')).body;
  assert.equal(r.phases[0].ends_on, '2027-02-07');
  assert.equal(r.phases[1].starts_on, '2027-02-08');
});
