// The wording editor (EMAILSEND-002, part of email_send_controls; table from migration 0073). Only the subject and the text
// blocks of email 1 can change; every save is a new DRAFT version; sends use the latest APPROVED version only; restore makes
// a new draft; placeholders are checked (unknown refused, required kept); edited words are escaped in both layouts; save,
// approve and restore are audited without the words. Brevo is a fake answered here; made-up example.test people.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { validateWording, fillWording, liveWording, missingLinks, wordingLinks, BUILT_IN, WORDING_FIELDS, KINDNESS_CODE_URL } from '../src/modules/emailWording.js';
import { renderInviteEmail } from '../src/modules/senders.js';

const SITE = 'https://ifc-staging.pages.dev';
const KEYS = { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789', APP_ORIGIN: SITE,
  BREVO_API_KEY: 'xkeysib-test', BREVO_SENDER_EMAIL: 'news@example.test', BREVO_SENDER_NAME: 'Indie Film Collective' };
const calls = [];
const outbound = async (req) => {
  const host = new URL(req.url).hostname;
  let body = null; try { body = JSON.parse(await req.text()); } catch { /* not json */ }
  calls.push({ host, body });
  if (host !== 'api.brevo.com') return new Response('no', { status: 404 });
  return new Response(JSON.stringify({ messageId: `<msg-${calls.length}@brevo>` }), { status: 201, headers: { 'Content-Type': 'application/json' } });
};
const brevoCalls = () => calls.filter((c) => c.host === 'api.brevo.com');

let w; let n = 0;
let admin; let mod; let ana;
async function person({ name = 'Test Person', role = 'member' } = {}) {
  const id = crypto.randomUUID();
  const token = 'ewd' + String(++n).padStart(4, '0') + 'q'.repeat(40);
  const h = 'ewd' + n;
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role) values (?1, ?2, ?3, ?4, ?5)').bind(id, `${h}@example.test`, name, h, role),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return { id, token };
}
async function card({ email = `word${++n}@example.test`, first = 'Alex' } = {}) {
  const id = crypto.randomUUID();
  await w.db.prepare(`insert into onboarding_signups (id, email, first_name, last_name, role, country, city, why_joining, status)
    values (?1, ?2, ?3, 'Rivera', 'Director', 'United States', 'Newark', '["cast_or_crew"]', 'new')`).bind(id, email, first).run();
  return id;
}
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const view = (who = admin) => w.call('/admin/onboarding/email/wording?email=1', { token: who?.token });
const setModule = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?1, ?2)').bind(id, on ? 1 : 0).run();
const auditOf = async (action) => (await w.db.prepare('select * from audit_log where action = ?1 order by rowid').bind(action).all()).results;
const B = BUILT_IN['1'];
const words = (over = {}) => ({ email: '1', subject: over.subject ?? 'Your Indie Film Collective spot, {{first_name}}',
  blocks: { ...B.blocks, body: 'Come make films with us. The link lasts {{link_days}} days.', ...(over.blocks ?? {}) } });
const sendTo = async (id) => {
  await w.db.prepare('update onboarding_signups set send_claimed_at = null').run();
  const r = await post(admin, '/admin/onboarding/email/send', { signupId: id, email: '1' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return brevoCalls().at(-1).body;
};

before(async () => {
  w = await startWorker({ bindings: KEYS, outbound });
  admin = await person({ name: 'Sam Admin', role: 'super_admin' });
  mod = await person({ name: 'Mo Moderator', role: 'moderator' });
  ana = await person({ name: 'Ana Reyes' });
  await w.db.batch([
    w.db.prepare("insert or replace into community_modules (id, enabled) values ('onboarding', 1)"),
    w.db.prepare("insert or replace into community_modules (id, enabled) values ('admin_card_v2', 1)"),
  ]);
});
after(async () => { await w?.mf.dispose(); });
beforeEach(async () => {
  calls.length = 0;
  await w.db.prepare('delete from newsletter_daily').run();
  await w.db.prepare('delete from email_wording_versions').run();
  await setModule('email_send_controls', true);
  await setModule('email_template_v2', false);
});

test('migration 0073: the versions table exists and adds no switch row', async () => {
  const cols = (await w.db.prepare('pragma table_info(email_wording_versions)').all()).results.map((c) => c.name);
  for (const c of ['id', 'template', 'version', 'subject', 'blocks', 'status', 'restored_from', 'created_by', 'created_at', 'approved_by', 'approved_at']) assert.ok(cols.includes(c), c);
  const fresh = await startWorker({ bindings: KEYS, outbound });
  try {
    assert.equal((await fresh.db.prepare("select enabled from community_modules where id = 'email_send_controls'").first()).enabled, 0, 'still the 0072 row, off');
    assert.equal(await liveWording({ DB: fresh.db }, "1"), null);
  } finally { await fresh.mf.dispose(); }
});

test('switch off, a missing row, or admin_card_v2 off: every wording route is 404 and sends use the built-in words', async () => {
  const id = await card();
  const routes = () => [view(), post(admin, '/admin/onboarding/email/wording', words()),
    post(admin, '/admin/onboarding/email/wording/approve', { email: '1', versionId: crypto.randomUUID() }),
    post(admin, '/admin/onboarding/email/wording/restore', { email: '1', versionId: 'built-in' })];
  // An approved version exists, but with the switch off nothing reads it.
  const saved = await post(admin, '/admin/onboarding/email/wording', words());
  assert.equal((await post(admin, '/admin/onboarding/email/wording/approve', { email: '1', versionId: saved.body.version.id })).status, 200);
  for (const state of ['off', 'missing', 'parent']) {
    if (state === 'off') await setModule('email_send_controls', false);
    if (state === 'missing') await w.db.prepare("delete from community_modules where id = 'email_send_controls'").run();
    if (state === 'parent') { await setModule('email_send_controls', true); await setModule('admin_card_v2', false); }
    for (const r of await Promise.all(routes())) assert.equal(r.status, 404, `${state}: ${JSON.stringify(r.body)}`);
    assert.equal(await liveWording({ DB: w.db }, '1'), null, state);
  }
  await setModule('admin_card_v2', true);
  await setModule('email_send_controls', true);
  // Switch back on: the approved words are used.
  assert.equal((await sendTo(id)).subject, 'Your Indie Film Collective spot, Alex');
});

test('permission: only the Super Admin; a moderator, a member and a visitor are refused and nothing is saved', async () => {
  for (const [who, status] of [[mod, 403], [ana, 403], [null, 401]]) {
    assert.equal((await view(who)).status, status);
    assert.equal((await post(who, '/admin/onboarding/email/wording', words())).status, status);
    assert.equal((await post(who, '/admin/onboarding/email/wording/restore', { email: '1', versionId: 'built-in' })).status, status);
    assert.equal((await post(who, '/admin/onboarding/email/wording/approve', { email: '1', versionId: crypto.randomUUID() })).status, status);
  }
  assert.equal((await w.db.prepare('select count(*) as n from email_wording_versions').first()).n, 0);
});

test('validation: the built-in words pass; each kind of mistake is named; only email 1 has words to edit', () => {
  assert.deepEqual(validateWording('1', B.subject, B.blocks), []);
  const codes = (subject, blocks) => validateWording('1', subject, { ...B.blocks, ...blocks }).map((p) => `${p.field}:${p.code}${p.placeholder ? ':' + p.placeholder : ''}`);
  assert.deepEqual(codes('', {}), ['subject:missing']);
  assert.deepEqual(codes(B.subject, { body: '   ' }), ['body:missing']);
  assert.deepEqual(codes('x'.repeat(151), {}), ['subject:too_long']);
  assert.deepEqual(codes('Two\nlines', {}), ['subject:new_line']);
  assert.deepEqual(codes(B.subject, { body: 'One\nand two' }), [], 'the body may have new lines');
  assert.deepEqual(codes(B.subject, { greeting: 'Hi {{first_name}},\u202e' }), ['greeting:bad_characters']);
  assert.deepEqual(codes(B.subject, { body: 'See https://example.test/x' }), ['body:link']);
  assert.deepEqual(codes(B.subject, { body: 'Write to mailto:me' }), ['body:link']);
  assert.deepEqual(codes(B.subject, { body: 'Hello {{last_name}}' }), ['body:unknown_placeholder:last_name']);
  assert.deepEqual(codes('Hi {{link_days}}', {}), ['subject:unknown_placeholder:link_days'], 'a placeholder the part may not use');
  assert.deepEqual(codes(B.subject, { body: 'Hello {first_name}' }), ['body:broken_placeholder']);
  assert.deepEqual(codes(B.subject, { greeting: 'Hello there,' }), ['greeting:required_placeholder:first_name']);
  assert.deepEqual(codes(B.subject, { small: 'The link works for a while.' }), ['small:required_placeholder:link_days']);
  assert.deepEqual(codes(B.subject, { footer: 'Mine now' }), ['footer:not_editable'], 'the footer is never an editable part');
  assert.deepEqual(validateWording('2', B.subject, B.blocks), [{ field: 'email', code: 'not_editable' }]);
  assert.deepEqual(Object.keys(WORDING_FIELDS), ['1']);
});

test('fill: placeholders become the name and the link days; a missing first name takes its space with it', () => {
  const f = fillWording({ subject: '{{first_name}}, your spot', blocks: { greeting: 'Hi {{first_name}},', small: 'For {{link_days}} days.' } }, { firstName: 'Nia' });
  assert.deepEqual(f, { subject: 'Nia, your spot', blocks: { greeting: 'Hi Nia,', small: 'For 30 days.' } });
  assert.equal(fillWording(B, { firstName: '' }).blocks.greeting, 'Hi,');
  // The built-in words through the editor draw the same branded email as the built-in renderer.
  const opts = { v2: true, siteUrl: SITE, signature: { name: 'The team' } };
  assert.equal(renderInviteEmail('Nia', 'https://x.test/join', { ...opts, wording: { id: 'v', ...B } }).html, renderInviteEmail('Nia', 'https://x.test/join', opts).html);
  assert.equal(renderInviteEmail('', 'https://x.test/join', { ...opts, wording: { id: 'v', ...B } }).text, renderInviteEmail('', 'https://x.test/join', opts).text);
});

test('save: refused words are not saved; a good save is a DRAFT, numbered, audited by field names only, and sends do not change', async () => {
  const bad = await post(admin, '/admin/onboarding/email/wording', words({ blocks: { greeting: 'Hello,' , body: 'Go to www.example.test' } }));
  assert.equal(bad.status, 400);
  assert.equal(bad.body.code, 'invalid');
  assert.deepEqual(bad.body.problems.map((p) => p.code).sort(), ['link', 'required_placeholder']);
  assert.equal((await post(admin, '/admin/onboarding/email/wording', { ...words(), email: '3' })).status, 400);
  assert.equal((await w.db.prepare('select count(*) as n from email_wording_versions').first()).n, 0);

  const r = await post(admin, '/admin/onboarding/email/wording', words());
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.version.version, 1);
  const row = await w.db.prepare('select * from email_wording_versions where id = ?1').bind(r.body.version.id).first();
  assert.deepEqual([row.status, row.created_by, row.approved_at], ['draft', admin.id, null]);
  const a = (await auditOf('onboarding.email_wording_save')).filter((x) => x.target_id === r.body.version.id);
  assert.equal(a.length, 1);
  assert.deepEqual(JSON.parse(a[0].detail), { series: '1', version: 1, changed: ['subject', 'body'] });
  assert.doesNotMatch(JSON.stringify(a), /Come make films/, 'no words in the audit line');

  // A draft is never used: the send still has the built-in words.
  const sent = await sendTo(await card({ first: 'Nia' }));
  assert.equal(sent.subject, B.subject);
  assert.match(sent.htmlContent, /Thanks for signing up/);
  // Two saves at once get different numbers.
  const [x, y] = await Promise.all([post(admin, '/admin/onboarding/email/wording', words()), post(admin, '/admin/onboarding/email/wording', words())]);
  assert.deepEqual([x.body.version.version, y.body.version.version].sort(), [2, 3]);
});

test('approve and use: only after review, only a draft; sends switch to it; the view shows live, draft and every version with who', async () => {
  const id = await card({ first: 'Nia' });
  const d = (await post(admin, '/admin/onboarding/email/wording', words())).body.version;
  // Review: the preview of the draft next to the live words.
  const before = await w.call(`/admin/onboarding/email/preview?signupId=${id}&email=1`, { token: admin.token });
  const after = await w.call(`/admin/onboarding/email/preview?signupId=${id}&email=1&version=${d.id}`, { token: admin.token });
  assert.equal(before.body.subject, B.subject);
  assert.deepEqual(before.body.wording, { id: null, version: 0 });
  assert.equal(after.body.subject, 'Your Indie Film Collective spot, Nia');
  assert.match(after.body.html, /The link lasts 30 days\./);
  assert.doesNotMatch(after.body.html, /href="(?!#")/, 'links stay inert in the review');
  assert.deepEqual(after.body.wording, { id: d.id, version: 1 });
  assert.equal((await w.call(`/admin/onboarding/email/preview?signupId=${id}&email=1&version=${crypto.randomUUID()}`, { token: admin.token })).status, 404);

  const ok = await post(admin, '/admin/onboarding/email/wording/approve', { email: '1', versionId: d.id });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal((await post(admin, '/admin/onboarding/email/wording/approve', { email: '1', versionId: d.id })).body.code, 'not_draft');
  assert.equal((await post(admin, '/admin/onboarding/email/wording/approve', { email: '1', versionId: crypto.randomUUID() })).status, 404);
  const ap = await auditOf('onboarding.email_wording_approve');
  assert.deepEqual(JSON.parse(ap.at(-1).detail), { series: '1', version: 1, previous: 0 });
  assert.equal(ap.at(-1).actor_id, admin.id);

  const sent = await sendTo(id);
  assert.equal(sent.subject, 'Your Indie Film Collective spot, Nia');
  assert.match(sent.htmlContent, /Hi Nia,/);
  assert.match(sent.htmlContent, /The link lasts 30 days\./);
  assert.match(sent.htmlContent, /href="https:\/\/ifc-staging\.pages\.dev\/join\?/, 'the real join link is still the layout’s');

  // A newer draft waits without changing sends; the view lists both with names.
  await post(admin, '/admin/onboarding/email/wording', words({ subject: 'A newer subject' }));
  const v = await view();
  assert.equal(v.status, 200);
  assert.equal(v.body.live.version, 1);
  assert.equal(v.body.draft.version, 2);
  assert.equal(v.body.draft.subject, 'A newer subject');
  assert.deepEqual(v.body.versions.map((x) => [x.version, x.status, x.live, x.createdBy, x.approvedBy]),
    [[2, 'draft', false, 'Sam Admin', null], [1, 'approved', true, 'Sam Admin', 'Sam Admin']]);
  assert.equal((await sendTo(id)).subject, 'Your Indie Film Collective spot, Nia');
});

test('escaping: typed markup is drawn as text in both layouts, in the subject line too', async () => {
  const id = await card({ first: '<b>Nia</b>' });
  const evil = words({ subject: 'Hi "you" & <i>them</i>', blocks: { heading: '<img src=x onerror=alert(1)> *gold*', body: '<script>alert(1)</script>\nSecond line', button: '<u>Go</u>' } });
  const d = (await post(admin, '/admin/onboarding/email/wording', evil)).body.version;
  assert.ok(d, 'markup characters are words, not refused');
  await post(admin, '/admin/onboarding/email/wording/approve', { email: '1', versionId: d.id });
  for (const v2 of [false, true]) {
    await setModule('email_template_v2', v2);
    const sent = await sendTo(id);
    assert.equal(sent.subject, 'Hi "you" & <i>them</i>', 'the subject is plain text (Brevo does not draw it as HTML)');
    assert.doesNotMatch(sent.htmlContent, /<script>|<img src=x|<u>Go<\/u>|<b>Nia<\/b>/, `layout ${v2 ? 'v2' : 'legacy'}`);
    assert.match(sent.htmlContent, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
    assert.match(sent.htmlContent, /&lt;u&gt;Go&lt;\/u&gt;/);
    if (v2) assert.match(sent.htmlContent, /&lt;img src=x onerror=alert\(1\)&gt;/);
    assert.match(sent.textContent, /<script>alert\(1\)<\/script>\nSecond line/, 'the text part keeps the words as typed');
  }
});

test('restore: an older version or the built-in words come back as a new draft that still needs approval; audited', async () => {
  const id = await card({ first: 'Nia' });
  const v1 = (await post(admin, '/admin/onboarding/email/wording', words())).body.version;
  await post(admin, '/admin/onboarding/email/wording/approve', { email: '1', versionId: v1.id });
  const v2 = (await post(admin, '/admin/onboarding/email/wording', words({ subject: 'Second try' }))).body.version;
  await post(admin, '/admin/onboarding/email/wording/approve', { email: '1', versionId: v2.id });
  assert.equal((await sendTo(id)).subject, 'Second try');

  const r = await post(admin, '/admin/onboarding/email/wording/restore', { email: '1', versionId: v1.id });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.version.version, r.body.version.restoredFrom, r.body.version.subject], [3, 1, 'Your Indie Film Collective spot, {{first_name}}']);
  assert.equal((await sendTo(id)).subject, 'Second try', 'a restore alone changes nothing');
  await post(admin, '/admin/onboarding/email/wording/approve', { email: '1', versionId: r.body.version.id });
  assert.equal((await sendTo(id)).subject, 'Your Indie Film Collective spot, Nia');

  const b = await post(admin, '/admin/onboarding/email/wording/restore', { email: '1', versionId: 'built-in' });
  assert.deepEqual([b.body.version.version, b.body.version.restoredFrom, b.body.version.subject], [4, 0, B.subject]);
  await post(admin, '/admin/onboarding/email/wording/approve', { email: '1', versionId: b.body.version.id });
  assert.equal((await sendTo(id)).subject, B.subject);
  assert.equal((await post(admin, '/admin/onboarding/email/wording/restore', { email: '1', versionId: 'nope' })).status, 404);
  const re = await auditOf('onboarding.email_wording_restore');
  assert.deepEqual(re.map((a) => JSON.parse(a.detail)), [{ series: '1', version: 3, from: 1 }, { series: '1', version: 4, from: 0 }]);
  // Every version is kept.
  assert.equal((await view()).body.versions.length, 4);
});

test('before migration 0073: the routes say not ready (409), and sends keep the built-in words', async () => {
  const pre = await startWorker({ bindings: KEYS, outbound });
  try {
    await pre.db.batch([
      pre.db.prepare('drop table email_wording_versions'),
      pre.db.prepare("insert or replace into community_modules (id, enabled) values ('onboarding', 1)"),
      pre.db.prepare("insert or replace into community_modules (id, enabled) values ('admin_card_v2', 1)"),
      pre.db.prepare("insert or replace into community_modules (id, enabled) values ('email_send_controls', 1)"),
      pre.db.prepare("insert into profiles (id, email, display_name, handle, platform_role) values ('00000000-0000-4000-8000-000000000001', 'pre@example.test', 'Pre Admin', 'preadmin', 'super_admin')"),
      pre.db.prepare("insert into sessions (token_hash, profile_id, expires_at) values (?1, '00000000-0000-4000-8000-000000000001', ?2)").bind(await sha256Hex('pre' + 'q'.repeat(44)), new Date(Date.now() + 86400e3).toISOString()),
    ]);
    const token = 'pre' + 'q'.repeat(44);
    assert.equal((await pre.call('/admin/onboarding/email/wording?email=1', { token })).body.code, 'not_ready');
    assert.equal((await pre.call('/admin/onboarding/email/wording', { method: 'POST', token, body: words() })).status, 409);
    assert.equal(await liveWording({ DB: pre.db }, '1'), null);
  } finally { await pre.mf.dispose(); }
});

// INVITE-010 (owner, Dec 26, 2026): the WhatsApp group and the Kindness Code as links in the invitation's words.
const WA = 'https://example.test/wa?mode=1';
const LINKED = 'Say hello in our {{whatsapp_link}}.\n\nRead our {{ kindness_code_link }}.\n\n1. Open it. The {{whatsapp_link}} is just for you.';

test('link placeholders: only in the body; drawn as links in both layouts and the plain text, never in the hidden preview line', () => {
  assert.deepEqual(validateWording('1', B.subject, { ...B.blocks, body: LINKED }), []);
  for (const k of ['heading', 'greeting', 'button', 'small']) {
    assert.ok(validateWording('1', B.subject, { ...B.blocks, [k]: B.blocks[k] + ' {{whatsapp_link}}' }).some((p) => p.field === k && p.code === 'unknown_placeholder'), k);
  }
  const wording = { id: 'v', subject: B.subject, blocks: { ...B.blocks, body: LINKED } };
  const links = wordingLinks({ INVITE_WHATSAPP_URL: WA });
  for (const v2 of [true, false]) {
    const e = renderInviteEmail('Nia', 'https://x.test/join', { v2, siteUrl: SITE, wording, links });
    assert.equal(e.html.split(`href="${WA}"`).length - 1, 2, `v2 ${v2}`);
    assert.ok(e.html.includes(`<a href="${KINDNESS_CODE_URL}"`) && e.html.includes('>Kindness Code</a>'));
    assert.ok(e.text.includes(`Say hello in our WhatsApp group (${WA}).`) && e.text.includes(`Read our Kindness Code (${KINDNESS_CODE_URL}).`));
    assert.doesNotMatch(e.html + e.text, /\{\{\s*\w+\s*\}\}/);
  }
  const hidden = /<div style="display:none[^>]*>([^<]*)<\/div>/.exec(renderInviteEmail('Nia', 'https://x.test/join', { v2: true, siteUrl: SITE, wording, links }).html)[1];
  assert.match(hidden, /^Say hello in our WhatsApp group\./);
});

test('a placeholder split over lines is refused, and a name typed as a placeholder never becomes a link', () => {
  for (const body of ['Our {{\nwhatsapp_link\n}}.', 'Our {{whatsapp_link\n}}.']) {
    assert.ok(validateWording('1', B.subject, { ...B.blocks, body }).some((p) => p.field === 'body' && p.code === 'unknown_placeholder'), JSON.stringify(body));
  }
  const links = wordingLinks({ INVITE_WHATSAPP_URL: WA });
  for (const wording of [null, { id: 'v', subject: 'Welcome {{first_name}}', blocks: B.blocks }]) for (const v2 of [true, false]) {
    const e = renderInviteEmail('{{whatsapp_link}}', 'https://x.test/join', { v2, siteUrl: SITE, wording, links });
    assert.ok(!(e.html + e.text).includes(WA) && !/[{}]{2}\s*whatsapp/.test(e.subject + e.html + e.text), `v2 ${v2}`);
  }
});

test('the WhatsApp address: this email\'s own setting first, https only, and never written in the code', async () => {
  assert.equal(wordingLinks({ INVITE_WHATSAPP_URL: WA, WHATSAPP_FOUNDING_URL: 'https://example.test/other' }).whatsapp_link, WA);
  assert.equal(wordingLinks({ WHATSAPP_FOUNDING_URL: WA }).whatsapp_link, WA);
  for (const bad of [undefined, '', 'javascript:alert(1)', 'http://example.test/wa']) assert.equal(wordingLinks({ INVITE_WHATSAPP_URL: bad }).whatsapp_link, '');
  assert.deepEqual(missingLinks({ blocks: { body: LINKED } }, wordingLinks({})), ['whatsapp_link']);
  assert.deepEqual(missingLinks({ blocks: { body: 'Read our {{kindness_code_link}}.' } }, wordingLinks({})), []);
  const { readFileSync } = await import('node:fs');
  for (const f of ['emailWording.js', 'senders.js']) assert.doesNotMatch(readFileSync(new URL(`../src/modules/${f}`, import.meta.url), 'utf8'), /chat\.whatsapp\.com\/[A-Za-z0-9]/);
});

test('WhatsApp not set: words that use it can be saved but not approved, and nothing is sent with them; set: they go out, and the preview\'s links go nowhere', async () => {
  const id = await card({ first: 'Nia' });
  const saved = await post(admin, '/admin/onboarding/email/wording', words({ blocks: { body: LINKED } }));
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  const no = await post(admin, '/admin/onboarding/email/wording/approve', { email: '1', versionId: saved.body.version.id });
  assert.deepEqual([no.status, no.body.code], [409, 'link_not_set']);
  // Approved while it was set, then the setting went away: a send and a batch (its dry run too) refuse, and claim nobody.
  await w.db.prepare("update email_wording_versions set status = 'approved', approved_at = ?1").bind(new Date().toISOString()).run();
  const batch = { batchId: crypto.randomUUID(), email: '1', signupIds: [id], includeSent: true };
  for (const [path, body] of [['send', { signupId: id, email: '1' }], ['batch', { ...batch, dryRun: true }], ['batch', batch]]) {
    const r = await post(admin, `/admin/onboarding/email/${path}`, body);
    assert.deepEqual([r.status, r.body.code], [409, 'link_not_set'], path);
  }
  assert.equal(brevoCalls().length, 0);
  assert.equal((await w.db.prepare('select count(*) as n from email_send_batch_items where batch_id = ?1').bind(batch.batchId).first()).n, 0);
  assert.equal((await w.db.prepare('select send_claimed_at from onboarding_signups where id = ?1').bind(id).first()).send_claimed_at, null);

  const set = await startWorker({ bindings: { ...KEYS, INVITE_WHATSAPP_URL: WA }, outbound });
  const old = w;
  try {
    w = set;
    const boss = await person({ name: 'Sam Admin', role: 'super_admin' });
    for (const m of ['onboarding', 'admin_card_v2', 'email_send_controls', 'email_template_v2']) await setModule(m, true);
    const nia = await card({ first: 'Nia' });
    const v = await post(boss, '/admin/onboarding/email/wording', words({ blocks: { body: LINKED } }));
    assert.equal((await post(boss, '/admin/onboarding/email/wording/approve', { email: '1', versionId: v.body.version.id })).status, 200);
    const p = await w.call(`/admin/onboarding/email/preview?signupId=${nia}&email=1`, { token: boss.token });
    assert.ok(!(p.body.html + p.body.text).includes(WA) && p.body.html.includes('>WhatsApp group</a>'));
    assert.ok(p.body.text.includes('WhatsApp group ([link turned off in the preview]).'));
    assert.equal((await post(boss, '/admin/onboarding/email/send', { signupId: nia, email: '1' })).status, 200);
    const sent = brevoCalls().at(-1).body;
    assert.ok(sent.htmlContent.includes(`href="${WA}"`) && sent.htmlContent.includes(`href="${KINDNESS_CODE_URL}"`));
    assert.match(sent.htmlContent, /\/join\?invite=[0-9a-f]{64}/);
  } finally { w = old; await set.mf.dispose(); }
});
