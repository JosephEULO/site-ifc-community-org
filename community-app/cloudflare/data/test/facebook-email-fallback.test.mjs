// Facebook email fallback: Facebook keeps the email back, the person types theirs and proves it with the emailed code.
// Off by default; when off, everything stays exactly as before.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';

const sent = [];
let fbMe = null;
let fbPerms = { data: [{ permission: 'email', status: 'granted' }, { permission: 'public_profile', status: 'granted' }] };
let w;
const ip = (n) => ({ 'cf-connecting-ip': '192.0.2.' + n });
const cookieOf = (res) => ({ Cookie: res.headers.get('set-cookie').split(';')[0] });
const setModule = (id, on) => w.db.prepare('insert into community_modules (id, enabled) values (?1, ?2) on conflict (id) do update set enabled = ?2').bind(id, on ? 1 : 0).run();
// Cookies a browser keeps from the data service (the Facebook start cookie, then the waiting-code cookie).
let jar = '';
const keep = (res) => { const c = (res.headers.getSetCookie?.() ?? []).find((x) => x.startsWith('__Host-ifc_fb_pending=')); if (c) jar = c.split(';')[0]; };
const codeFor = (email) => { const m = [...sent].reverse().find((e) => e.to[0].email === email); return m && /(\d{6})/.exec(m.subject)[1]; };

before(async () => {
  w = await startWorker({
    bindings: {
      AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789', BREVO_API_KEY: 'fake', BREVO_SENDER_EMAIL: 'hello@example.test',
      AUTH_CALLBACK_URL: 'https://data.local/auth/google/callback', FACEBOOK_APP_ID: 'fb-app-1', FACEBOOK_APP_SECRET: 'fb-secret',
    },
    outbound: async (req) => {
      const u = new URL(req.url);
      if (u.hostname === 'api.brevo.com') { sent.push(await req.json()); return new Response('{"messageId":"x"}', { status: 201 }); }
      if (u.hostname === 'graph.facebook.com') {
        if (u.pathname.endsWith('/oauth/access_token')) return Response.json({ access_token: 'fb-token', token_type: 'bearer' });
        if (u.pathname.endsWith('/me/permissions')) return Response.json(fbPerms);
        if (u.pathname.endsWith('/me')) return Response.json(fbMe);
      }
      return new Response('blocked in tests', { status: 599 });
    },
  });
});
after(() => w?.mf.dispose());

async function facebookRound(me, n = 30, back = 'https://ifc-staging.pages.dev/auth/callback?join=1') {
  fbMe = me;
  const s = await w.call('/auth/facebook/start?redirect_to=' + encodeURIComponent(back), { headers: ip(n) });
  const f = new URL(s.headers.get('location'));
  const cb = await w.call(`/auth/facebook/callback?state=${f.searchParams.get('state')}&code=fbcode`, { headers: cookieOf(s) });
  keep(cb);
  return new URLSearchParams(new URL(cb.headers.get('location')).hash.slice(1));
}
const askCode = async (email, n = 31) => assert.equal((await w.call('/auth/email/start', { method: 'POST', body: { email }, headers: ip(n) })).body.result, 'sent');
const finish = (pending, email, code, n = 32, cookie = jar) => w.call('/auth/facebook/email/finish', { method: 'POST', body: { pending, email, code }, headers: { ...ip(n), ...(cookie ? { Cookie: cookie } : {}) } });

test('switch off (the default): no email still stops with the same answer as before, and the new routes refuse', async () => {
  const back = await facebookRound({ id: 'fb-off', name: 'Off Person' });
  assert.equal(back.get('ifc_error'), 'facebook_email_not_shared');
  assert.equal((await w.call('/auth/facebook/email/pending', { method: 'POST', body: { pending: 'x'.repeat(43) } })).body.result, 'expired');
  assert.equal(await w.db.prepare("select enabled from community_modules where id = 'facebook_email_fallback'").first('enabled'), 0);
});

test('switch on: asks for an email, makes the account only after the right code, and the next Facebook sign-in goes straight in', async () => {
  await setModule('facebook_email_fallback', true);
  const back = await facebookRound({ id: 'fb-new', name: 'Rosa Lens' });
  const pending = back.get('ifc_fb_email');
  assert.match(pending, /^J[A-Za-z0-9_-]{43}$/);
  assert.equal(back.get('ifc_handoff'), null);
  assert.equal(await w.db.prepare("select count(*) as n from profiles where display_name = 'Rosa Lens'").first('n'), 0, 'nothing made yet');
  assert.deepEqual((await w.call('/auth/facebook/email/pending', { method: 'POST', body: { pending }, headers: { Cookie: jar } })).body, { result: 'ok', firstName: 'Rosa' });
  // Another browser (no cookie, or someone else's) gets nothing: a link sent to someone else is useless.
  assert.equal((await w.call('/auth/facebook/email/pending', { method: 'POST', body: { pending } })).body.result, 'expired');
  assert.equal((await w.call('/auth/facebook/email/pending', { method: 'POST', body: { pending }, headers: { Cookie: '__Host-ifc_fb_pending=' + 'z'.repeat(43) } })).body.result, 'expired');

  await askCode('rosa@example.test');
  const code = codeFor('rosa@example.test');
  const wrong = await finish(pending, 'rosa@example.test', code === '000000' ? '111111' : '000000');
  assert.equal(wrong.body.result, 'wrong_code');
  // The phishing case: the right code for the right email, but in a browser that never signed in with this Facebook.
  assert.equal((await finish(pending, 'rosa@example.test', code, 32, '')).body.result, 'expired');
  assert.equal(await w.db.prepare("select count(*) as n from auth_identities where subject = 'fb-new'").first('n'), 0);
  await askCode('rosa@example.test');
  const ok = await finish(pending, 'rosa@example.test', codeFor('rosa@example.test'));
  assert.equal(ok.body.result, 'ok');
  assert.match(ok.headers.get('set-cookie'), /__Host-ifc_fb_pending=; Max-Age=0/);
  assert.equal(ok.body.isNew, true);
  const p = await w.db.prepare("select id, display_name from profiles where email = 'rosa@example.test'").first();
  assert.equal(p.display_name, 'Rosa Lens');
  const link = await w.db.prepare("select profile_id from auth_identities where provider = 'facebook' and subject = 'fb-new'").first();
  assert.equal(link.profile_id, p.id);
  // Single use.
  assert.equal((await finish(pending, 'rosa@example.test', codeFor('rosa@example.test'))).body.result, 'expired');

  // Next time Facebook still sends no email: the linked login signs straight in, no question.
  const again = await facebookRound({ id: 'fb-new', name: 'Rosa Lens' }, 33);
  assert.ok(again.get('ifc_handoff'));
  const x = await w.call('/auth/exchange', { method: 'POST', body: { code: again.get('ifc_handoff') } });
  assert.equal(x.body.isNew, false);
  await setModule('facebook_email_fallback', false);
});

test('switch on: an email that is already a member links Facebook to that account, never a second one', async () => {
  await setModule('facebook_email_fallback', true);
  await askCode('kai@example.test', 40);
  const member = await w.call('/auth/email/verify', { method: 'POST', body: { join: true, email: 'kai@example.test', code: codeFor('kai@example.test') }, headers: ip(40) });
  const me = await w.call('/me', { token: member.body.token });
  const pending = (await facebookRound({ id: 'fb-kai', name: 'Kai FB' }, 41)).get('ifc_fb_email');
  await askCode('kai@example.test', 42);
  const ok = await finish(pending, 'kai@example.test', codeFor('kai@example.test'), 42);
  assert.equal(ok.body.isNew, false);
  const link = await w.db.prepare("select profile_id from auth_identities where provider = 'facebook' and subject = 'fb-kai'").first();
  assert.equal(link.profile_id, me.body.me?.id ?? me.body.id);
  assert.equal(await w.db.prepare("select count(*) as n from profiles where email = 'kai@example.test'").first('n'), 1);
  await setModule('facebook_email_fallback', false);
});

test('switch on: a declined email still stops as before, and a made-up or expired code links nothing', async () => {
  await setModule('facebook_email_fallback', true);
  fbPerms = { data: [{ permission: 'email', status: 'declined' }] };
  assert.equal((await facebookRound({ id: 'fb-dec', name: 'Declined' }, 50)).get('ifc_error'), 'facebook_email_declined');
  fbPerms = { data: [{ permission: 'email', status: 'granted' }] };
  assert.equal((await finish('y'.repeat(43), 'who@example.test', '123456')).body.result, 'expired');
  const pending = (await facebookRound({ id: 'fb-late', name: 'Late' }, 51)).get('ifc_fb_email');
  await w.db.prepare("update facebook_pending set expires_at = '2020-01-01T00:00:00.000Z'").run();
  await askCode('late@example.test', 52);
  assert.equal((await finish(pending, 'late@example.test', codeFor('late@example.test'), 52)).body.result, 'expired');
  assert.equal(await w.db.prepare("select count(*) as n from auth_identities where subject = 'fb-late'").first('n'), 0);
  // Joining closed: no new account through this door either.
  await setModule('open_join', false);
  const p2 = (await facebookRound({ id: 'fb-closed', name: 'Closed' }, 53)).get('ifc_fb_email');
  await askCode('closed@example.test', 54);
  const r = await finish(p2, 'closed@example.test', codeFor('closed@example.test'), 54);
  assert.equal(r.body.result, 'join_closed');
  await setModule('open_join', true);
  await setModule('facebook_email_fallback', false);
});

// Joey, Nov 27: only Join makes accounts. Facebook started on Sign in, an email with no account: no_account, nothing made.
test('switch on, from Sign in: an email with no account gets no_account and nothing is made; a member’s email still links', async () => {
  await setModule('facebook_email_fallback', true);
  const back = await facebookRound({ id: 'fb-signin', name: 'Sol Sign' }, 40, 'https://ifc-staging.pages.dev/auth/callback');
  const pending = back.get('ifc_fb_email');
  assert.match(pending, /^S[A-Za-z0-9_-]{43}$/, 'marked as started from Sign in');
  // The letter can't be changed to J: the stored hash covers the whole code.
  assert.equal((await w.call('/auth/facebook/email/pending', { method: 'POST', body: { pending: 'J' + pending.slice(1) }, headers: { Cookie: jar } })).body.result, 'expired');
  await askCode('sol.new@example.test', 41);
  const r = await finish(pending, 'sol.new@example.test', codeFor('sol.new@example.test'), 42);
  assert.equal(r.status, 404);
  assert.equal(r.body.result, 'no_account');
  assert.equal(await w.db.prepare("select count(*) as n from profiles where email = 'sol.new@example.test'").first('n'), 0);
  assert.equal(await w.db.prepare("select count(*) as n from auth_identities where subject = 'fb-signin'").first('n'), 0);

  // From Sign in, the email of an existing member links Facebook to that member as before.
  const member = await w.db.prepare("select email from profiles where email is not null and email not like '%.invalid' and is_ai = 0 and is_demo = 0 and trashed_at is null limit 1").first('email');
  const again = await facebookRound({ id: 'fb-signin', name: 'Sol Sign' }, 43, 'https://ifc-staging.pages.dev/auth/callback');
  await askCode(member, 44);
  const ok = await finish(again.get('ifc_fb_email'), member, codeFor(member), 45);
  assert.equal(ok.body.result, 'ok');
  assert.equal(ok.body.isNew, false);
  await setModule('facebook_email_fallback', false);
});
