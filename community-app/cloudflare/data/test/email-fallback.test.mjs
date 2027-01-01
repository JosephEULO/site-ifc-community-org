// src/email.js: Brevo first, then the fallbacks listed in EMAIL_FALLBACK ("resend", "cloudflare"), in order, when Brevo
// can't take a transactional email. Brevo and Resend are fakes answered by a stubbed fetch, by host; the Cloudflare EMAIL
// binding is a fake object. Nothing leaves the machine.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { sendTransactionalEmail, storedMessageId, fallbackOn, fallbackReady, fallbackList, senderOrder, primaryOf, updatesSenderOf, senderOf, ACCOUNT_SENDER_NAME, UPDATES_SENDER_NAME } from '../src/email.js';

const realFetch = globalThis.fetch;
const realLog = console.log;
let calls; let logs; let answers;

beforeEach(() => {
  calls = []; logs = []; answers = {};
  console.log = (...a) => logs.push(a.join(' '));
  globalThis.fetch = async (url, init) => {
    const host = new URL(String(url)).hostname;
    calls.push({ host, headers: init.headers, body: JSON.parse(init.body) });
    const answer = typeof answers[host] === 'function' ? answers[host](JSON.parse(init.body)) : answers[host];
    if (!answer) throw new Error(`unexpected call to ${host}`);
    if (answer instanceof Error) throw answer;
    const [status, body] = answer;
    return new Response(JSON.stringify(body), { status });
  };
});
afterEach(() => { globalThis.fetch = realFetch; console.log = realLog; });

const brevo = (a) => { answers['api.brevo.com'] = a; };
const resend = (a) => { answers['api.resend.com'] = a; };
const brevoCalls = () => calls.filter((c) => c.host === 'api.brevo.com');
const resendCalls = () => calls.filter((c) => c.host === 'api.resend.com');
const RESEND_OK = [200, { id: '49a3999c-0ce1-4ea6-ab68-afcd6dc2e794' }];

const ENV = (extra = {}) => ({ BREVO_API_KEY: 'xkeysib-test', BREVO_SENDER_EMAIL: 'sender@example.test', BREVO_SENDER_NAME: 'Test Sender',
  RESEND_API_KEY: 're_test_key_123456', EMAIL_FALLBACK: 'resend', ...extra });
const MSG = { kind: 'sign-in-code', to: { email: 'reader@example.test' }, subject: 'Your code', html: '<p>123456</p>', text: '123456', tags: ['sign-in-code'] };

test('Brevo takes it: no fallback', async () => {
  brevo([201, { messageId: '<b-1@brevo>' }]);
  resend(RESEND_OK);
  const r = await sendTransactionalEmail(ENV(), MSG);
  assert.deepEqual(r, { outcome: 'sent', provider: 'brevo', messageId: '<b-1@brevo>' });
  assert.equal(brevoCalls().length, 1);
  assert.equal(brevoCalls()[0].body.sender.email, 'sender@example.test');
  assert.equal(resendCalls().length, 0);
  assert.equal(storedMessageId(r), '<b-1@brevo>');
});

for (const [name, answer] of [
  ['5xx', [502, { message: 'Bad gateway' }]],
  ['429', [429, { message: 'Too many requests' }]],
  ['a daily-limit answer', [400, { code: 'not_enough_credits', message: 'Not enough credits' }]],
  ['a network error', new TypeError('fetch failed')],
]) {
  test(`Brevo ${name}: Resend sends it, from the same address`, async () => {
    brevo(answer);
    resend(RESEND_OK);
    const r = await sendTransactionalEmail(ENV(), MSG);
    assert.equal(r.outcome, 'sent');
    assert.equal(r.provider, 'resend');
    assert.equal(resendCalls().length, 1);
    const c = resendCalls()[0];
    assert.equal(c.headers.authorization, 'Bearer re_test_key_123456');
    assert.equal(c.body.from, 'Test Sender <sender@example.test>');
    assert.deepEqual(c.body.to, ['reader@example.test']);
    assert.equal(c.body.subject, 'Your code');
    assert.equal(c.body.html, '<p>123456</p>');
    assert.equal(c.body.text, '123456');
    assert.equal(storedMessageId(r), 'resend:49a3999c-0ce1-4ea6-ab68-afcd6dc2e794');
  });
}

test('No Brevo key: Resend sends it', async () => {
  resend(RESEND_OK);
  const r = await sendTransactionalEmail(ENV({ BREVO_API_KEY: '' }), MSG);
  assert.equal(r.provider, 'resend');
  assert.equal(r.outcome, 'sent');
  assert.equal(brevoCalls().length, 0);
});

test('skipBrevo (Brevo’s day already full): straight to Resend', async () => {
  resend(RESEND_OK);
  const r = await sendTransactionalEmail(ENV(), MSG, { skipBrevo: true });
  assert.equal(r.provider, 'resend');
  assert.equal(brevoCalls().length, 0);
});

test('Brevo 400 about the address: failed, no fallback', async () => {
  brevo([400, { code: 'invalid_parameter', message: 'email is not valid' }]);
  resend(RESEND_OK);
  const r = await sendTransactionalEmail(ENV(), MSG);
  assert.equal(r.outcome, 'failed');
  assert.equal(r.provider, 'brevo');
  assert.equal(resendCalls().length, 0);
});

test('Brevo wrong key (401): waits, no fallback', async () => {
  brevo([401, { message: 'Key not found' }]);
  resend(RESEND_OK);
  const r = await sendTransactionalEmail(ENV(), MSG);
  assert.equal(r.outcome, 'retry');
  assert.equal(resendCalls().length, 0);
});

for (const value of [undefined, '', 'off', 'brevo', 'sendgrid', ' , ']) {
  test(`Fallback off (EMAIL_FALLBACK=${JSON.stringify(value)}): Brevo 5xx stays a Brevo retry`, async () => {
    brevo([503, { message: 'down' }]);
    resend(RESEND_OK);
    const env = ENV();
    if (value === undefined) delete env.EMAIL_FALLBACK; else env.EMAIL_FALLBACK = value;
    assert.equal(fallbackOn(env), false);
    const r = await sendTransactionalEmail(env, MSG);
    assert.equal(r.outcome, 'retry');
    assert.equal(r.provider, 'brevo');
    assert.equal(r.stop, true);
    assert.equal(resendCalls().length, 0);
  });
}

test('Fallback off and no Brevo key: not_configured', async () => {
  const r = await sendTransactionalEmail(ENV({ BREVO_API_KEY: '', EMAIL_FALLBACK: 'off' }), MSG);
  assert.equal(r.outcome, 'not_configured');
  assert.equal(calls.length, 0);
});

test('Ready needs the switch, the Resend key and a sender', () => {
  assert.equal(fallbackReady(ENV()), true);
  assert.equal(fallbackReady(ENV({ RESEND_API_KEY: '  ' })), false);
  assert.equal(fallbackReady(ENV({ BREVO_SENDER_EMAIL: '' })), false);
  assert.equal(fallbackReady(ENV({ EMAIL_FALLBACK: 'RESEND ' })), true);
});

test('Resend not ready (no key) and nothing else listed: Brevo’s retry stands, Resend skipped with a not_ready log', async () => {
  brevo([500, { message: 'boom' }]);
  const r = await sendTransactionalEmail(ENV({ RESEND_API_KEY: '' }), MSG);
  assert.equal(r.outcome, 'retry');
  assert.equal(r.provider, 'brevo');
  assert.equal(r.stop, true);
  assert.equal(resendCalls().length, 0);
  assert.ok(logs.some((l) => /"provider":"resend","outcome":"not_ready"/.test(l)));
});

for (const [name, answer, outcome, pattern] of [
  ['429 rate limit', [429, { name: 'rate_limit_exceeded', message: 'Too many requests.' }], 'retry', /rate_limit_exceeded/],
  ['429 daily quota', [429, { name: 'daily_quota_exceeded', message: 'You have exceeded your daily email sending quota.' }], 'retry', /daily_quota_exceeded/],
  ['500', [500, { name: 'application_error', message: 'An unexpected error occurred.' }], 'retry', /application_error/],
  ['a network error', new TypeError('fetch failed'), 'retry', /Couldn't reach Resend/],
  ['401 bad key', [401, { name: 'validation_error', message: 'API key is invalid' }], 'retry', /Check RESEND_API_KEY/],
  ['403 domain not verified', [403, { name: 'validation_error', message: 'The domain is not verified.' }], 'retry', /Check RESEND_API_KEY/],
  ['422 validation', [422, { name: 'validation_error', message: 'Invalid `to` field.' }], 'failed', /Resend answered 422/],
]) {
  test(`Resend ${name} after Brevo 5xx: ${outcome}`, async () => {
    brevo([500, {}]);
    resend(answer);
    const r = await sendTransactionalEmail(ENV(), MSG);
    assert.equal(r.outcome, outcome);
    assert.equal(r.provider, 'resend');
    assert.match(r.error, pattern);
    assert.match(r.error, /^Brevo answered 500/);
    if (outcome === 'retry') assert.equal(r.stop, true);
  });
}

test('Reply-to and headers go through; logs never hold an address, the subject or the content', async () => {
  brevo([503, {}]);
  resend(RESEND_OK);
  await sendTransactionalEmail(ENV({ BREVO_SENDER_NAME: 'Indie "Film" <Collective>' }),
    { ...MSG, to: { email: 'reader@example.test', name: 'Reader' }, replyTo: 'help@example.test', headers: { 'List-Unsubscribe': '<https://x.test/u>' } });
  const b = resendCalls()[0].body;
  assert.equal(b.from, 'Indie Film Collective <sender@example.test>');
  assert.equal(b.reply_to, 'help@example.test');
  assert.deepEqual(b.headers, { 'List-Unsubscribe': '<https://x.test/u>' });
  assert.ok(logs.length >= 2);
  for (const line of logs) {
    assert.doesNotMatch(line, /reader@example\.test|sender@example\.test|help@example\.test|Your code|123456|re_test_key/);
    assert.match(line, /^email-send /);
  }
  assert.ok(logs.some((l) => /"provider":"brevo"/.test(l)) && logs.some((l) => /"provider":"resend","outcome":"sent"/.test(l)));
});

// The chain: EMAIL_FALLBACK = "resend,cloudflare" and friends ----------------------------------------------------------

function fakeBinding({ fail } = {}) {
  const sent = [];
  return { sent, send: async (m) => { sent.push(m); if (fail) throw Object.assign(new Error(fail.message ?? 'nope'), { code: fail.code }); return { messageId: '<cf-1@example.test>' }; } };
}
const CHAIN = (extra = {}) => ENV({ EMAIL_FALLBACK: 'resend,cloudflare', ...extra });

test('The list: known names in order, no repeats, unknown ignored', () => {
  assert.deepEqual(fallbackList({ EMAIL_FALLBACK: ' Resend , sendgrid,cloudflare,resend' }), ['resend', 'cloudflare']);
  assert.deepEqual(fallbackList({ EMAIL_FALLBACK: 'cloudflare,resend' }), ['cloudflare', 'resend']);
  assert.deepEqual(fallbackList({}), []);
  assert.equal(fallbackReady(CHAIN({ RESEND_API_KEY: '' })), false, 'neither ready');
  assert.equal(fallbackReady(CHAIN({ RESEND_API_KEY: '', EMAIL: fakeBinding() })), true, 'Cloudflare ready');
});

test('Chain: Brevo fails, Resend sends (Cloudflare not tried)', async () => {
  brevo([503, {}]);
  resend(RESEND_OK);
  const EMAIL = fakeBinding();
  const r = await sendTransactionalEmail(CHAIN({ EMAIL }), MSG);
  assert.equal(r.provider, 'resend');
  assert.equal(r.outcome, 'sent');
  assert.equal(EMAIL.sent.length, 0);
  assert.equal(storedMessageId(r), 'resend:49a3999c-0ce1-4ea6-ab68-afcd6dc2e794');
});

test('Chain: Brevo fails, Resend retries (429), Cloudflare sends, from the same address', async () => {
  brevo([503, {}]);
  resend([429, { name: 'daily_quota_exceeded', message: 'quota' }]);
  const EMAIL = fakeBinding();
  const r = await sendTransactionalEmail(CHAIN({ EMAIL }), MSG);
  assert.equal(resendCalls().length, 1);
  assert.equal(r.provider, 'cloudflare');
  assert.equal(r.outcome, 'sent');
  assert.deepEqual(EMAIL.sent[0].from, { email: 'sender@example.test', name: 'Test Sender' });
  assert.equal(EMAIL.sent[0].to, 'reader@example.test');
  assert.equal(EMAIL.sent[0].subject, 'Your code');
  assert.equal(storedMessageId(r), 'cloudflare:<cf-1@example.test>');
});

test('Chain: Resend not ready, so Cloudflare is used', async () => {
  brevo([502, {}]);
  const EMAIL = fakeBinding();
  const r = await sendTransactionalEmail(CHAIN({ RESEND_API_KEY: '', EMAIL }), MSG);
  assert.equal(resendCalls().length, 0);
  assert.equal(r.provider, 'cloudflare');
  assert.equal(r.outcome, 'sent');
  assert.ok(logs.some((l) => /"provider":"resend","outcome":"not_ready"/.test(l)));
});

test('Chain: Cloudflare not bound (today’s config): skipped, Resend sends', async () => {
  brevo([502, {}]);
  resend(RESEND_OK);
  const r = await sendTransactionalEmail(ENV({ EMAIL_FALLBACK: 'cloudflare,resend' }), MSG);
  assert.equal(r.provider, 'resend');
  assert.ok(logs.some((l) => /"provider":"cloudflare","outcome":"not_ready"/.test(l)));
});

test('Chain: neither ready: Brevo’s retry, or not_configured without Brevo', async () => {
  brevo([500, {}]);
  let r = await sendTransactionalEmail(CHAIN({ RESEND_API_KEY: '' }), MSG);
  assert.deepEqual([r.outcome, r.provider, r.stop], ['retry', 'brevo', true]);
  r = await sendTransactionalEmail(CHAIN({ RESEND_API_KEY: '', BREVO_API_KEY: '' }), MSG);
  assert.equal(r.outcome, 'not_configured');
  r = await sendTransactionalEmail(CHAIN({ RESEND_API_KEY: '' }), MSG, { skipBrevo: true });
  assert.deepEqual([r.outcome, r.provider], ['retry', null]);
  assert.equal(resendCalls().length, 0);
});

test('Chain: order follows the list', async () => {
  brevo([500, {}]);
  resend(RESEND_OK);
  const EMAIL = fakeBinding();
  const r = await sendTransactionalEmail(ENV({ EMAIL_FALLBACK: 'cloudflare,resend', EMAIL }), MSG);
  assert.equal(r.provider, 'cloudflare');
  assert.equal(resendCalls().length, 0);
});

test('Chain: a validation failure stops the chain', async () => {
  brevo([500, {}]);
  resend([422, { name: 'validation_error', message: 'Invalid `to` field.' }]);
  const EMAIL = fakeBinding();
  const r = await sendTransactionalEmail(CHAIN({ EMAIL }), MSG);
  assert.equal(r.outcome, 'failed');
  assert.equal(r.provider, 'resend');
  assert.equal(EMAIL.sent.length, 0);
});

test('Chain: both fallbacks retry: retry with stop, both reasons kept', async () => {
  brevo([500, {}]);
  resend([500, { name: 'application_error', message: 'oops' }]);
  const r = await sendTransactionalEmail(CHAIN({ EMAIL: fakeBinding({ fail: { code: 'E_RATE_LIMIT_EXCEEDED' } }) }), MSG);
  assert.deepEqual([r.outcome, r.provider, r.stop], ['retry', 'cloudflare', true]);
  assert.match(r.error, /Brevo answered 500.*application_error.*E_RATE_LIMIT_EXCEEDED/);
});

test('provider_message_id: Brevo as is, "resend:" and "cloudflare:" prefixes', () => {
  assert.equal(storedMessageId({ provider: 'brevo', messageId: '<b@x>' }), '<b@x>');
  assert.equal(storedMessageId({ provider: 'resend', messageId: 'abc' }), 'resend:abc');
  assert.equal(storedMessageId({ provider: 'cloudflare', messageId: '<c@x>' }), 'cloudflare:<c@x>');
  assert.equal(storedMessageId({ provider: 'resend', messageId: null }), 'resend:');
  assert.equal(storedMessageId({ provider: 'brevo', messageId: null }), null);
});

// Swapping the primary: EMAIL_PRIMARY ----------------------------------------------------------------------------------

test('Order: Brevo first by default; EMAIL_PRIMARY=cloudflare puts Cloudflare first and Brevo second', () => {
  assert.deepEqual(senderOrder({ EMAIL_FALLBACK: 'cloudflare' }), ['brevo', 'cloudflare']);
  assert.deepEqual(senderOrder({ EMAIL_PRIMARY: 'brevo', EMAIL_FALLBACK: 'cloudflare' }), ['brevo', 'cloudflare']);
  assert.deepEqual(senderOrder({ EMAIL_PRIMARY: 'Cloudflare', EMAIL_FALLBACK: 'cloudflare' }), ['cloudflare', 'brevo']);
  assert.deepEqual(senderOrder({ EMAIL_PRIMARY: 'cloudflare', EMAIL_FALLBACK: 'resend,cloudflare' }), ['cloudflare', 'brevo', 'resend']);
  assert.deepEqual(senderOrder({ EMAIL_PRIMARY: 'cloudflare' }), ['cloudflare', 'brevo'], 'Brevo is the backup even with no fallback list');
  assert.equal(primaryOf({ EMAIL_PRIMARY: 'sendgrid' }), 'brevo', 'unknown names keep Brevo');
  assert.equal(primaryOf({}), 'brevo');
});

const SWAP = (extra = {}) => ENV({ EMAIL_PRIMARY: 'cloudflare', EMAIL_FALLBACK: 'cloudflare', ...extra });

test('Swap: Cloudflare primary sends; Brevo isn’t called', async () => {
  brevo([201, { messageId: '<b@brevo>' }]);
  const EMAIL = fakeBinding();
  const r = await sendTransactionalEmail(SWAP({ EMAIL }), MSG);
  assert.deepEqual(r, { outcome: 'sent', provider: 'cloudflare', messageId: '<cf-1@example.test>' });
  assert.equal(brevoCalls().length, 0);
  assert.deepEqual(EMAIL.sent[0].from, { email: 'sender@example.test', name: 'Test Sender' });
  assert.equal(storedMessageId(r), 'cloudflare:<cf-1@example.test>');
});

test('Swap: Cloudflare retries (rate limit): Brevo, the backup, sends', async () => {
  brevo([201, { messageId: '<b@brevo>' }]);
  const r = await sendTransactionalEmail(SWAP({ EMAIL: fakeBinding({ fail: { code: 'E_RATE_LIMIT_EXCEEDED' } }) }), MSG);
  assert.deepEqual([r.outcome, r.provider, r.fallback], ['sent', 'brevo', true]);
  assert.equal(brevoCalls().length, 1);
});

test('Swap: Cloudflare not bound: Brevo sends, with a not_ready log', async () => {
  brevo([201, { messageId: '<b@brevo>' }]);
  const r = await sendTransactionalEmail(SWAP(), MSG);
  assert.equal(r.provider, 'brevo');
  assert.ok(logs.some((l) => /"provider":"cloudflare","outcome":"not_ready"/.test(l)));
});

test('Swap: Cloudflare refuses the address: the chain stops, Brevo isn’t tried', async () => {
  brevo([201, {}]);
  const r = await sendTransactionalEmail(SWAP({ EMAIL: fakeBinding({ fail: { code: 'E_VALIDATION_ERROR' } }) }), MSG);
  assert.deepEqual([r.outcome, r.provider], ['failed', 'cloudflare']);
  assert.equal(brevoCalls().length, 0);
});

test('Swap: both fail: retry with both reasons', async () => {
  brevo([503, { message: 'down' }]);
  const r = await sendTransactionalEmail(SWAP({ EMAIL: fakeBinding({ fail: { code: 'E_INTERNAL_SERVER_ERROR' } }) }), MSG);
  assert.deepEqual([r.outcome, r.provider, r.stop], ['retry', 'brevo', true]);
  assert.match(r.error, /E_INTERNAL_SERVER_ERROR.*Brevo answered 503/);
});

test('Swap: Brevo’s day full (skipBrevo) only skips Brevo; Cloudflare still sends first', async () => {
  const EMAIL = fakeBinding();
  const r = await sendTransactionalEmail(SWAP({ EMAIL }), MSG, { skipBrevo: true });
  assert.equal(r.provider, 'cloudflare');
  assert.equal(fallbackReady(SWAP({ EMAIL })), true);
  assert.equal(fallbackReady(SWAP()), false, 'nothing but Brevo ready');
});

test('Today’s config (Brevo primary, Cloudflare fallback): Brevo down, Cloudflare sends', async () => {
  brevo([502, {}]);
  const EMAIL = fakeBinding();
  const r = await sendTransactionalEmail(ENV({ EMAIL_PRIMARY: 'brevo', EMAIL_FALLBACK: 'cloudflare', RESEND_API_KEY: '', EMAIL }), MSG);
  assert.deepEqual([r.outcome, r.provider, r.fallback], ['sent', 'cloudflare', true]);
  assert.equal(resendCalls().length, 0);
});

// Two senders: account email from BREVO_SENDER_EMAIL, member updates (stream "updates") from UPDATES_SENDER_EMAIL --------

const UPD = (extra = {}) => ENV({ UPDATES_SENDER_EMAIL: 'hello@example.test', UPDATES_SENDER_NAME: 'Updates', EMAIL_FALLBACK: '', ...extra });
const UPDATE = { ...MSG, kind: 'weekly_digest', stream: 'updates', tags: ['weekly_digest'] };
const REFUSE_HELLO = (b) => (b.sender.email === 'hello@example.test'
  ? [400, { code: 'invalid_parameter', message: 'Sender hello@example.test is not valid. Validate your sender.' }]
  : [201, { messageId: '<b-2@brevo>' }]);

test('Updates sender: set only when UPDATES_SENDER_EMAIL differs from the account sender', () => {
  assert.deepEqual(updatesSenderOf(UPD()), { email: 'hello@example.test', name: 'Updates' });
  assert.deepEqual(updatesSenderOf(UPD({ UPDATES_SENDER_NAME: '' })), { email: 'hello@example.test', name: 'tifc | Community' }), 'the default is hello@’s Brevo name';
  assert.equal(updatesSenderOf(UPD({ UPDATES_SENDER_EMAIL: '' })), null);
  assert.equal(updatesSenderOf(UPD({ UPDATES_SENDER_EMAIL: 'Sender@example.test' })), null, 'the same address is not a second sender');
});

test('Updates: from hello@ with Reply-To hello@; account email stays on the account sender with no Reply-To', async () => {
  brevo([201, { messageId: '<b-1@brevo>' }]);
  const r = await sendTransactionalEmail(UPD(), UPDATE);
  assert.deepEqual(r, { outcome: 'sent', provider: 'brevo', messageId: '<b-1@brevo>' });
  assert.deepEqual(brevoCalls()[0].body.sender, { email: 'hello@example.test', name: 'Updates' });
  assert.deepEqual(brevoCalls()[0].body.replyTo, { email: 'hello@example.test' });
  await sendTransactionalEmail(UPD(), MSG);
  assert.deepEqual(brevoCalls()[1].body.sender, { email: 'sender@example.test', name: 'Test Sender' });
  assert.equal(brevoCalls()[1].body.replyTo, undefined);
});

test('Updates without UPDATES_SENDER_EMAIL: from the account sender, as before', async () => {
  brevo([201, { messageId: '<b-1@brevo>' }]);
  await sendTransactionalEmail(UPD({ UPDATES_SENDER_EMAIL: '' }), UPDATE);
  assert.equal(brevoCalls()[0].body.sender.email, 'sender@example.test');
  assert.equal(brevoCalls()[0].body.replyTo, undefined);
});

test('Brevo refuses hello@ (not a verified sender): sent again through Brevo from the account sender, Reply-To kept', async () => {
  brevo(REFUSE_HELLO);
  const r = await sendTransactionalEmail(UPD(), UPDATE);
  assert.deepEqual(r, { outcome: 'sent', provider: 'brevo', messageId: '<b-2@brevo>', senderFallback: true });
  assert.deepEqual(brevoCalls().map((c) => c.body.sender.email), ['hello@example.test', 'sender@example.test']);
  assert.deepEqual(brevoCalls()[1].body.replyTo, { email: 'hello@example.test' });
  assert.ok(logs.some((l) => /"outcome":"sender_refused","detail":"updates_sender"/.test(l)));
  assert.ok(logs.every((l) => !/hello@|sender@|reader@/.test(l)), 'no address in the logs');
});

test('Brevo refuses the account sender too: the usual sender error, nothing more', async () => {
  brevo([400, { code: 'invalid_parameter', message: 'Sender is not valid' }]);
  const r = await sendTransactionalEmail(UPD(), UPDATE);
  assert.deepEqual([r.outcome, r.provider, r.stop], ['retry', 'brevo', true]);
  assert.equal(brevoCalls().length, 2, 'one try from hello@, one from the account sender');
});

test('Cloudflare (primary) refuses hello@ (E_SENDER_NOT_VERIFIED, or not in allowed_sender_addresses): Cloudflare sends from the account sender', async () => {
  for (const fail of [{ code: 'E_SENDER_NOT_VERIFIED' }, { code: 'E_VALIDATION_ERROR', message: 'from address is not in allowed_sender_addresses' }]) {
    const sent = [];
    const EMAIL = { send: async (m) => { sent.push(m); if (m.from.email === 'hello@example.test') throw Object.assign(new Error(fail.message ?? 'nope'), { code: fail.code }); return { messageId: '<cf-2@example.test>' }; } };
    const r = await sendTransactionalEmail(UPD({ EMAIL_PRIMARY: 'cloudflare', EMAIL }), UPDATE);
    assert.deepEqual([r.outcome, r.provider, r.senderFallback], ['sent', 'cloudflare', true]);
    assert.deepEqual(sent.map((m) => m.from.email), ['hello@example.test', 'sender@example.test']);
    assert.equal(sent[1].replyTo, 'hello@example.test');
    assert.equal(brevoCalls().length, 0, 'Brevo, the backup, isn’t needed');
  }
});

test('Today’s production chain: Brevo down, Cloudflare sends the update from hello@', async () => {
  brevo([502, {}]);
  const EMAIL = fakeBinding();
  const r = await sendTransactionalEmail(UPD({ EMAIL_FALLBACK: 'cloudflare', RESEND_API_KEY: '', EMAIL }), UPDATE);
  assert.deepEqual([r.outcome, r.provider], ['sent', 'cloudflare']);
  assert.deepEqual(EMAIL.sent[0].from, { email: 'hello@example.test', name: 'Updates' });
  assert.equal(EMAIL.sent[0].replyTo, 'hello@example.test');
});

// From names: as set for each address in Brevo, Senders (support@ "tifc | Member Support", hello@ "tifc | Community") ----

const NAMED = (extra = {}) => ({ BREVO_API_KEY: 'xkeysib-test', BREVO_SENDER_EMAIL: 'support@example.test', UPDATES_SENDER_EMAIL: 'hello@example.test', EMAIL_FALLBACK: '', ...extra });

test('From names default to Brevo’s: support@ "tifc | Member Support", hello@ "tifc | Community"; settings override', () => {
  assert.equal(ACCOUNT_SENDER_NAME, 'tifc | Member Support');
  assert.equal(UPDATES_SENDER_NAME, 'tifc | Community');
  assert.deepEqual(senderOf(NAMED()), { email: 'support@example.test', name: 'tifc | Member Support' });
  assert.deepEqual(updatesSenderOf(NAMED()), { email: 'hello@example.test', name: 'tifc | Community' });
  assert.equal(senderOf(NAMED({ BREVO_SENDER_NAME: 'Other' })).name, 'Other');
  assert.equal(updatesSenderOf(NAMED({ UPDATES_SENDER_NAME: 'Other' })).name, 'Other');
});

test('Brevo: an update from "tifc | Community" <hello@>, account email from "tifc | Member Support" <support@>', async () => {
  brevo([201, { messageId: '<b-1@brevo>' }]);
  await sendTransactionalEmail(NAMED(), UPDATE);
  await sendTransactionalEmail(NAMED(), MSG);
  assert.deepEqual(brevoCalls().map((c) => c.body.sender), [
    { email: 'hello@example.test', name: 'tifc | Community' }, { email: 'support@example.test', name: 'tifc | Member Support' }]);
  assert.deepEqual(brevoCalls()[0].body.replyTo, { email: 'hello@example.test' });
});

test('Cloudflare send_email: the same names on both addresses', async () => {
  const EMAIL = fakeBinding();
  await sendTransactionalEmail(NAMED({ EMAIL_PRIMARY: 'cloudflare', EMAIL }), UPDATE);
  await sendTransactionalEmail(NAMED({ EMAIL_PRIMARY: 'cloudflare', EMAIL }), MSG);
  assert.deepEqual(EMAIL.sent.map((m) => m.from), [
    { email: 'hello@example.test', name: 'tifc | Community' }, { email: 'support@example.test', name: 'tifc | Member Support' }]);
  assert.equal(EMAIL.sent[0].replyTo, 'hello@example.test');
  assert.equal(EMAIL.sent[1].replyTo, undefined);
});

test('hello@ refused: the support@ fallback carries support@’s name, Reply-To stays hello@ (Brevo and Cloudflare)', async () => {
  brevo((b) => (b.sender.email === 'hello@example.test' ? [400, { message: 'Sender hello@example.test is not valid' }] : [201, { messageId: '<b-3@brevo>' }]));
  const r = await sendTransactionalEmail(NAMED(), UPDATE);
  assert.equal(r.senderFallback, true);
  assert.deepEqual(brevoCalls()[1].body.sender, { email: 'support@example.test', name: 'tifc | Member Support' });
  assert.deepEqual(brevoCalls()[1].body.replyTo, { email: 'hello@example.test' });
  const sent = [];
  const EMAIL = { send: async (m) => { sent.push(m); if (m.from.email === 'hello@example.test') throw Object.assign(new Error('no'), { code: 'E_SENDER_NOT_VERIFIED' }); return { messageId: '<cf-3@example.test>' }; } };
  const c = await sendTransactionalEmail(NAMED({ EMAIL_PRIMARY: 'cloudflare', EMAIL }), UPDATE);
  assert.equal(c.senderFallback, true);
  assert.deepEqual(sent[1].from, { email: 'support@example.test', name: 'tifc | Member Support' });
  assert.equal(sent[1].replyTo, 'hello@example.test');
});

test('Resend: the name in the From header, as is (a "|" needs no quoting)', async () => {
  brevo([503, {}]);
  resend(RESEND_OK);
  await sendTransactionalEmail(NAMED({ EMAIL_FALLBACK: 'resend', RESEND_API_KEY: 're_test_key_123456' }), UPDATE);
  assert.equal(resendCalls()[0].body.from, 'tifc | Community <hello@example.test>');
});
