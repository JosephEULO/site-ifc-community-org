// src/email.js: Brevo first, Cloudflare Email Service (the EMAIL send_email binding) when Brevo can't take a
// transactional email and EMAIL_FALLBACK is "cloudflare". Brevo is a fake fetch; the binding is a fake object.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { sendTransactionalEmail, storedMessageId, fallbackOn, fallbackReady } from '../src/email.js';

const realFetch = globalThis.fetch;
const realLog = console.log;
let brevoCalls; let logs;

function brevoAnswers(answer) {
  globalThis.fetch = async (url, init) => {
    brevoCalls.push({ url: String(url), body: JSON.parse(init.body) });
    if (answer instanceof Error) throw answer;
    const [status, body] = answer;
    return new Response(JSON.stringify(body), { status });
  };
}
function fakeBinding({ fail } = {}) {
  const sent = [];
  return { sent, send: async (m) => { sent.push(m); if (fail) throw Object.assign(new Error(fail.message ?? 'nope'), { code: fail.code }); return { messageId: '<cf-1@example.test>' }; } };
}
const ENV = (extra = {}) => ({ BREVO_API_KEY: 'xkeysib-test', BREVO_SENDER_EMAIL: 'sender@example.test', BREVO_SENDER_NAME: 'Test Sender', ...extra });
const MSG = { kind: 'sign-in-code', to: { email: 'reader@example.test' }, subject: 'Your code', html: '<p>123456</p>', text: '123456', tags: ['sign-in-code'] };

beforeEach(() => { brevoCalls = []; logs = []; console.log = (...a) => logs.push(a.join(' ')); });
afterEach(() => { globalThis.fetch = realFetch; console.log = realLog; });

test('Brevo takes it: no fallback', async () => {
  brevoAnswers([201, { messageId: '<b-1@brevo>' }]);
  const EMAIL = fakeBinding();
  const r = await sendTransactionalEmail(ENV({ EMAIL_FALLBACK: 'cloudflare', EMAIL }), MSG);
  assert.deepEqual(r, { outcome: 'sent', provider: 'brevo', messageId: '<b-1@brevo>' });
  assert.equal(brevoCalls.length, 1);
  assert.equal(brevoCalls[0].body.sender.email, 'sender@example.test');
  assert.equal(EMAIL.sent.length, 0);
  assert.equal(storedMessageId(r), '<b-1@brevo>');
});

for (const [name, answer] of [
  ['5xx', [502, { message: 'Bad gateway' }]],
  ['429', [429, { message: 'Too many requests' }]],
  ['a daily-limit answer', [400, { code: 'not_enough_credits', message: 'Not enough credits' }]],
  ['a network error', new TypeError('fetch failed')],
]) {
  test(`Brevo ${name}: Cloudflare sends it, from the same address`, async () => {
    brevoAnswers(answer);
    const EMAIL = fakeBinding();
    const r = await sendTransactionalEmail(ENV({ EMAIL_FALLBACK: 'cloudflare', EMAIL }), MSG);
    assert.equal(r.outcome, 'sent');
    assert.equal(r.provider, 'cloudflare');
    assert.equal(EMAIL.sent.length, 1);
    const m = EMAIL.sent[0];
    assert.deepEqual(m.from, { email: 'sender@example.test', name: 'Test Sender' });
    assert.equal(m.to, 'reader@example.test');
    assert.equal(m.subject, 'Your code');
    assert.equal(m.html, '<p>123456</p>');
    assert.equal(m.text, '123456');
    assert.equal(storedMessageId(r), 'cloudflare:<cf-1@example.test>');
  });
}

test('No Brevo key: Cloudflare sends it', async () => {
  brevoAnswers([201, {}]);
  const EMAIL = fakeBinding();
  const r = await sendTransactionalEmail(ENV({ BREVO_API_KEY: '', EMAIL_FALLBACK: 'cloudflare', EMAIL }), MSG);
  assert.equal(r.provider, 'cloudflare');
  assert.equal(r.outcome, 'sent');
  assert.equal(brevoCalls.length, 0);
});

test('skipBrevo (Brevo’s day already full): straight to Cloudflare', async () => {
  brevoAnswers([201, {}]);
  const EMAIL = fakeBinding();
  const r = await sendTransactionalEmail(ENV({ EMAIL_FALLBACK: 'cloudflare', EMAIL }), MSG, { skipBrevo: true });
  assert.equal(r.provider, 'cloudflare');
  assert.equal(brevoCalls.length, 0);
});

test('Brevo 400 about the address: failed, no fallback', async () => {
  brevoAnswers([400, { code: 'invalid_parameter', message: 'email is not valid' }]);
  const EMAIL = fakeBinding();
  const r = await sendTransactionalEmail(ENV({ EMAIL_FALLBACK: 'cloudflare', EMAIL }), MSG);
  assert.equal(r.outcome, 'failed');
  assert.equal(r.provider, 'brevo');
  assert.equal(EMAIL.sent.length, 0);
});

test('Brevo wrong key (401): waits, no fallback', async () => {
  brevoAnswers([401, { message: 'Key not found' }]);
  const EMAIL = fakeBinding();
  const r = await sendTransactionalEmail(ENV({ EMAIL_FALLBACK: 'cloudflare', EMAIL }), MSG);
  assert.equal(r.outcome, 'retry');
  assert.equal(EMAIL.sent.length, 0);
});

for (const value of [undefined, '', 'off', 'brevo']) {
  test(`Fallback off (EMAIL_FALLBACK=${JSON.stringify(value)}): Brevo 5xx stays a Brevo retry`, async () => {
    brevoAnswers([503, { message: 'down' }]);
    const EMAIL = fakeBinding();
    const env = ENV({ EMAIL });
    if (value !== undefined) env.EMAIL_FALLBACK = value;
    assert.equal(fallbackOn(env), false);
    const r = await sendTransactionalEmail(env, MSG);
    assert.equal(r.outcome, 'retry');
    assert.equal(r.provider, 'brevo');
    assert.equal(r.stop, true);
    assert.equal(EMAIL.sent.length, 0);
  });
}

test('Fallback off and no Brevo key: not_configured', async () => {
  brevoAnswers([201, {}]);
  const r = await sendTransactionalEmail(ENV({ BREVO_API_KEY: '' }), MSG);
  assert.equal(r.outcome, 'not_configured');
  assert.equal(brevoCalls.length, 0);
});

test('Binding missing: a clean error, nothing thrown', async () => {
  brevoAnswers([500, { message: 'boom' }]);
  const env = ENV({ EMAIL_FALLBACK: 'cloudflare' });
  assert.equal(fallbackReady(env), false);
  const r = await sendTransactionalEmail(env, MSG);
  assert.equal(r.outcome, 'retry');
  assert.equal(r.provider, 'cloudflare');
  assert.equal(r.stop, true);
  assert.match(r.error, /EMAIL binding is missing/);
});

test('Cloudflare refuses too: retry for a rate limit, failed for a bad address', async () => {
  brevoAnswers([500, {}]);
  let r = await sendTransactionalEmail(ENV({ EMAIL_FALLBACK: 'cloudflare', EMAIL: fakeBinding({ fail: { code: 'E_RATE_LIMIT_EXCEEDED' } }) }), MSG);
  assert.equal(r.outcome, 'retry');
  assert.match(r.error, /Brevo answered 500.*E_RATE_LIMIT_EXCEEDED/);
  r = await sendTransactionalEmail(ENV({ EMAIL_FALLBACK: 'cloudflare', EMAIL: fakeBinding({ fail: { code: 'E_VALIDATION_ERROR' } }) }), MSG);
  assert.equal(r.outcome, 'failed');
});

test('Named recipient and headers go through; logs never hold the address or subject', async () => {
  brevoAnswers([503, {}]);
  const EMAIL = fakeBinding();
  await sendTransactionalEmail(ENV({ EMAIL_FALLBACK: 'cloudflare', EMAIL }),
    { ...MSG, to: { email: 'reader@example.test', name: 'Reader' }, headers: { 'List-Unsubscribe': '<https://x.test/u>' } });
  assert.deepEqual(EMAIL.sent[0].to, { email: 'reader@example.test', name: 'Reader' });
  assert.deepEqual(EMAIL.sent[0].headers, { 'List-Unsubscribe': '<https://x.test/u>' });
  assert.ok(logs.length >= 2);
  for (const line of logs) {
    assert.doesNotMatch(line, /reader@example\.test|sender@example\.test|Your code|123456/);
    assert.match(line, /^email-send /);
  }
  assert.ok(logs.some((l) => /"provider":"brevo"/.test(l)) && logs.some((l) => /"provider":"cloudflare","outcome":"sent"/.test(l)));
});
