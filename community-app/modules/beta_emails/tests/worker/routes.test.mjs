// Pilot emails (beta_emails) in the real Worker (Miniflare), every migration applied: off until it and Onboarding are on;
// only the Super Admin; drafts are versions under "beta:<id>" in email_wording_versions, never the invite's; approving
// sends nothing; every link in a preview is turned off; the words are checked and escaped; audits carry no words.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';
import { BETA_EMAILS } from '../../worker/words.js';
import { approvedBetaWording, renderBetaEmail, routes, validateBetaWording } from '../../worker/routes.js';

const calls = [];
const outbound = async (req) => { calls.push(new URL(req.url).hostname); return new Response('{}', { status: 201, headers: { 'Content-Type': 'application/json' } }); };
let w; let admin; let mod; let member;
const session = async (role) => {
  const id = crypto.randomUUID();
  await w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role) values (?1, ?2, ?3, ?4, ?5)")
    .bind(id, `pe.${id.slice(0, 6)}@example.test`, `Pat ${role}`, 'pe' + id.slice(0, 8), role).run();
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();
  return { id, token };
};
const switchTo = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?2, ?1)').bind(on ? 1 : 0, id).run();
const get = (who, path) => w.call(path, { token: who?.token });
const post = (who, path, body) => w.call(path, { method: 'POST', token: who?.token, body });
const email = (id) => BETA_EMAILS.find((m) => m.id === id);

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789', APP_ORIGIN: 'https://ifc-staging.pages.dev',
    BREVO_API_KEY: 'xkeysib-test', BREVO_SENDER_EMAIL: 'news@example.test', WHATSAPP_FOUNDING_URL: 'https://chat.whatsapp.com/founding-test' }, outbound });
  admin = await session('super_admin'); mod = await session('moderator'); member = await session('member');
});
after(() => w?.mf.dispose());
beforeEach(async () => {
  calls.length = 0;
  await w.db.prepare("delete from email_wording_versions").run();
  await switchTo('onboarding', true);
  await switchTo('beta_emails', true);
});

test('off (no row, or off, or Onboarding off) every route answers 404, the Super Admin too', async () => {
  await w.db.prepare("delete from community_modules where id = 'beta_emails'").run();
  assert.equal((await get(admin, '/m/beta-emails')).status, 404, 'a missing row reads off');
  await switchTo('beta_emails', false);
  for (const r of routes) {
    const path = r.path + (r.method === 'GET' ? '?id=2' : '');
    const res = r.method === 'GET' ? await get(admin, path) : await post(admin, path, { id: '2', versionId: 'proposed' });
    assert.equal(res.status, 404, `${r.method} ${r.path}`);
  }
  await switchTo('beta_emails', true);
  await switchTo('onboarding', false);
  assert.equal((await get(admin, '/m/beta-emails')).status, 404, 'its parent is off');
});

test('View as: the Super Admin viewing as a member is refused on every Super Admin route and nothing is written', async () => {
  await switchTo('view_as', true);
  const as = { 'X-View-As': 'community' };
  // The unsubscribe link (anyone holding it) is the one route that isn't the Super Admin's: send.test.mjs covers it.
  for (const r of routes.filter((x) => !x.path.endsWith('/unsubscribe'))) {
    const path = r.path + (r.method === 'GET' ? '?id=2' : '');
    const res = await w.call(path, { method: r.method, token: admin.token, headers: as, body: r.method === 'GET' ? undefined : { id: '2', versionId: 'proposed' } });
    assert.equal(res.status, 403, `${r.method} ${r.path}`);
  }
  assert.equal((await w.db.prepare("select count(*) n from email_wording_versions").first()).n, 0);
  await switchTo('view_as', false);
});

test('only the Super Admin: guests 401, members and moderators 403', async () => {
  assert.equal((await get(null, '/m/beta-emails')).status, 401);
  assert.equal((await get(member, '/m/beta-emails')).status, 403);
  assert.equal((await get(mod, '/m/beta-emails')).status, 403);
  assert.equal((await post(mod, '/m/beta-emails/approve', { id: '2', versionId: 'proposed' })).status, 403);
});

test('the list: every email in its group, all proposed, none sendable', async () => {
  const r = await get(admin, '/m/beta-emails');
  assert.equal(r.status, 200);
  assert.equal(r.body.emails.length, 21);
  assert.deepEqual(r.body.groups.map((g) => g.id), ['founding', 'triggered', 'pilot', 'phase']);
  assert.ok(r.body.emails.every((m) => m.status === 'proposed' && m.sendable === false));
  assert.equal(r.body.emails.find((m) => m.id === 'B0').sentBy, 'website');
});

test('draft, approve, restore: versions under beta:<id>, nothing sent, audits without words', async () => {
  let v = (await get(admin, '/m/beta-emails/email?id=3')).body.email;
  assert.equal(v.status, 'proposed');
  assert.equal(v.approved, null);
  const blocks = { ...email('3').words.blocks, body: 'Who would you love to make a film with? Say hello today.' };
  const saved = await post(admin, '/m/beta-emails/save', { id: '3', subject: 'Find your people, {{first_name}}', blocks });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal(saved.body.version.version, 1);
  v = (await get(admin, '/m/beta-emails/email?id=3')).body.email;
  assert.equal(v.status, 'draft');
  assert.equal(v.draft.version, 1);
  assert.equal(await approvedBetaWording({ DB: w.db }, '3'), null, 'a draft is never what a send would use');
  const ok = await post(admin, '/m/beta-emails/approve', { id: '3', versionId: v.draft.id });
  assert.equal(ok.status, 200);
  v = (await get(admin, '/m/beta-emails/email?id=3')).body.email;
  assert.equal(v.status, 'approved');
  assert.equal(v.approved.subject, 'Find your people, {{first_name}}');
  assert.equal((await approvedBetaWording({ DB: w.db }, '3')).version, 1);
  // Approving the proposed words of another email: a new approved version, restored_from 0.
  assert.equal((await post(admin, '/m/beta-emails/approve', { id: 'B3', versionId: 'proposed' })).status, 200);
  assert.equal((await get(admin, '/m/beta-emails/email?id=B3')).body.email.approved.subject, email('B3').words.subject);
  // Restore the proposed words of 3 as a new draft.
  const back = await post(admin, '/m/beta-emails/restore', { id: '3', versionId: 'proposed' });
  assert.equal(back.status, 200);
  assert.equal(back.body.version.version, 2);
  assert.equal((await get(admin, '/m/beta-emails/email?id=3')).body.email.status, 'approved_draft_waiting');
  // The invite's words (template '1') and the onboarding series keys are untouched.
  const templates = (await w.db.prepare('select distinct template from email_wording_versions order by template').all()).results.map((r) => r.template);
  assert.deepEqual(templates, ['beta:3', 'beta:B3']);
  assert.deepEqual(calls, [], 'nothing left the Worker');
  const audits = (await w.db.prepare("select action, detail from audit_log where action like 'onboarding.beta_email_%' order by rowid").all()).results;
  assert.deepEqual(audits.map((a) => a.action), ['onboarding.beta_email_save', 'onboarding.beta_email_approve', 'onboarding.beta_email_approve', 'onboarding.beta_email_restore']);
  for (const a of audits) assert.ok(!String(a.detail).includes('Say hello today'), 'no words in the audit');
});

test('words are checked: unknown or missing placeholders, links and new lines are refused', async () => {
  const b = email('A').words.blocks;
  const bad = await post(admin, '/m/beta-emails/save', { id: 'A', subject: 'You got {{months}} months', blocks: { ...b, greeting: 'Hello,', body: 'See https://evil.example' } });
  assert.equal(bad.status, 400);
  const codes = bad.body.problems.map((p) => `${p.field}:${p.code}`);
  assert.ok(codes.includes('subject:unknown_placeholder'));
  assert.ok(codes.includes('greeting:required_placeholder'));
  assert.ok(codes.includes('body:link'));
  assert.deepEqual(validateBetaWording('B1', 'x', { ...email('B1').words.blocks, small: 'No days here.' }).map((p) => p.code), ['required_placeholder'], 'a join-link email keeps {{link_days}}');
  assert.equal((await post(admin, '/m/beta-emails/save', { id: 'Z9', subject: 'x', blocks: b })).status, 400);
});

test('the preview: the real layout, made-up numbers, every link off, words escaped', async () => {
  const blocks = { ...email('A').words.blocks, body: 'You earned {{points}} points <script>alert(1)</script>' };
  const saved = await post(admin, '/m/beta-emails/save', { id: 'A', subject: email('A').words.subject, blocks });
  const r = await get(admin, `/m/beta-emails/preview?id=A&version=${saved.body.version.id}`);
  assert.equal(r.status, 200);
  assert.equal(r.body.subject, 'You just earned 10 Pilot points');
  assert.ok(r.body.html.includes('You earned 10 points'));
  assert.ok(!r.body.html.includes('<script>'));
  assert.ok(!/<a\b[^>]*href="https?:/.test(r.body.html), 'no live link');
  assert.ok(!/https?:\/\//.test(r.body.text), 'no address in the text');
  assert.equal(r.body.wording.status, 'draft');
  const p = await get(admin, '/m/beta-emails/preview?id=2');
  assert.equal(p.body.wording.status, 'proposed');
  assert.deepEqual(p.body.missingLinks, [], 'the Founding WhatsApp link is set in this test');
  assert.deepEqual((await get(admin, '/m/beta-emails/preview?id=B2')).body.missingLinks, ['whatsapp_beta_link']);
  assert.deepEqual(calls, []);
});

test('renderBetaEmail: links drawn from settings only, a name can’t become a link, the join link only for B1', () => {
  const e = renderBetaEmail('2', email('2').words, { values: { first_name: '{{whatsapp_link}}' }, links: { whatsapp_link: 'https://chat.whatsapp.com/x', kindness_code_link: 'https://k.example/' } });
  assert.match(e.html, /<a href="https:\/\/chat\.whatsapp\.com\/x"/);
  assert.ok(e.text.startsWith('Two steps to your front door\n\nHi whatsapp_link,'));
  const b1 = renderBetaEmail('B1', email('B1').words, { values: { first_name: 'Alex', link_days: '30' }, buttonHref: 'https://example.test/join/abc' });
  assert.match(b1.html, /href="https:\/\/example\.test\/join\/abc"/, 'the button goes to the join link made at send time');
  assert.ok(b1.text.includes('The link works for 30 days'));
});

test('the only way to send is the email 7 send (send.js, its own switch, tested in send.test.mjs)', () => {
  assert.deepEqual(routes.filter((r) => /send|batch/i.test(r.path)).map((r) => `${r.method} ${r.path}`), ['GET /m/beta-emails/send', 'POST /m/beta-emails/send']);
});
