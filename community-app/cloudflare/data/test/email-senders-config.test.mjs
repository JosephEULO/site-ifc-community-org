// The two email senders in wrangler.jsonc (src/email.js): account email from support@ everywhere; member updates from
// hello@ in production only, which may also send through the Cloudflare Email binding. Staging and the rehearsal get no
// updates sender, so their updates keep coming from the account sender (or, on the rehearsal, from nobody).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseJsonc } from './jsonc.mjs';

const data = parseJsonc(readFileSync(fileURLToPath(new URL('../wrangler.jsonc', import.meta.url)), 'utf8'));
const P = data.env.production;

test('production: support@ for account email, hello@ for member updates, both allowed on the EMAIL binding', () => {
  assert.equal(P.vars.BREVO_SENDER_EMAIL, 'support@theindiefilmcollective.org');
  assert.equal(P.vars.UPDATES_SENDER_EMAIL, 'hello@theindiefilmcollective.org');
  assert.equal(P.vars.UPDATES_SENDER_NAME, 'tifc | Community', 'hello@’s From name in Brevo');
  assert.equal(P.vars.BREVO_SENDER_NAME, 'tifc | Member Support', 'support@’s From name in Brevo');
  assert.deepEqual(P.send_email, [{ name: 'EMAIL', allowed_sender_addresses: ['support@theindiefilmcollective.org', 'hello@theindiefilmcollective.org'] }]);
});

test('staging, dev and the rehearsal: no updates sender, and hello@ is not added to any other binding', () => {
  for (const [name, e] of [['dev', data], ['staging', data.env.staging], ['rehearsal', data.env.rehearsal]]) {
    assert.equal(e.vars?.UPDATES_SENDER_EMAIL, undefined, `${name} has no updates sender`);
    for (const b of e.send_email ?? []) assert.ok(!b.allowed_sender_addresses.includes('hello@theindiefilmcollective.org'), `${name}'s EMAIL binding`);
  }
});
