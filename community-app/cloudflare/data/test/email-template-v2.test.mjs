// The branded email layout (email_template_v2, src/emailLayout.js). It starts off: while it is off every email is
// exactly as before. On: every email shares one layout (logo band from our own site, heading, cards, footer with the
// unsubscribe and settings links, plain text alongside, dark-mode colours, 600px). Brevo is a fake answered inside the
// test; nothing reaches the internet. Made-up people only.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { brandedEmail, cleanTitle, emailButton } from '../src/emailLayout.js';
import { MODULE_CATALOG } from '../src/moduleCatalog.js';

const SITE = 'https://ifc-staging.pages.dev';
const KEYS = {
  AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789',
  APP_ORIGIN: `${SITE},http://localhost:5173`, PUBLIC_URL: 'https://api-staging.example.test',
  BREVO_API_KEY: 'xkeysib-test', BREVO_SENDER_EMAIL: 'news@example.test', BREVO_SENDER_NAME: 'Indie Film Collective',
};
const sent = [];
const outbound = async (req) => {
  if (new URL(req.url).hostname === 'api.brevo.com') { sent.push(await req.json()); return new Response(JSON.stringify({ messageId: `<m-${sent.length}@brevo>` }), { status: 201 }); }
  return new Response('no', { status: 404 });
};

let w; let admin; let ana;
let n = 0;
async function person(name, role = 'member') {
  const id = crypto.randomUUID();
  const token = 'tpl' + String(++n).padStart(4, '0') + 'z'.repeat(40);
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role) values (?1, ?2, ?3, ?4, ?5)').bind(id, `tpl${n}@example.test`, name, `tpl${n}`, role),
    w.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return { id, token, email: `tpl${n}@example.test` };
}
const setModule = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?1, ?2)').bind(id, on ? 1 : 0).run();
const queue = (template, profileId, data) => w.db.prepare('insert into email_outbox (template, profile_id, data) values (?1, ?2, ?3)').bind(template, profileId, JSON.stringify(data)).run();
const run = () => w.call('/senders/emails/run', { method: 'POST', token: admin.token, body: {} });

before(async () => {
  w = await startWorker({ bindings: KEYS, outbound });
  admin = await person('Pat Admin', 'super_admin');
  ana = await person('Ana Reyes');
});
after(async () => { await w.mf.dispose(); });
beforeEach(async () => {
  sent.length = 0;
  await w.db.batch([w.db.prepare('delete from email_outbox'), w.db.prepare("delete from community_modules where id = 'email_template_v2'")]);
});

const DIGEST = {
  firstName: 'Ana',
  posts: [{ id: 'p1', excerpt: 'Looking for a **gaffer** for a two-day short in Newark', score: 4 }],
  events: [{ id: 'e1', title: '  Shorts   night: screening ', startsAt: '2027-01-15T23:30:00.000Z', location: 'Hoboken, NJ' }],
};

test('the switch: one lab switch that starts off, in the catalog both Super Admin areas read', () => {
  const row = MODULE_CATALOG.modules.find((m) => m.id === 'email_template_v2');
  assert.ok(row, 'in the catalog');
  assert.equal(row.defaultOn, false);
  assert.equal(row.level, 'lab');
  assert.equal(row.gate, null);
});

test('off (no row): the weekly summary is exactly the current email (no logo band, no cards)', async () => {
  await queue('weekly_digest', ana.id, DIGEST);
  assert.equal((await run()).status, 200);
  const [m] = sent;
  assert.equal(m.subject, 'This week in the Indie Film Collective');
  assert.match(m.htmlContent, /^<div style="font-family:Georgia,serif;font-size:16px;line-height:1.5;color:#1a1a1a;max-width:560px">/);
  assert.doesNotMatch(m.htmlContent, /ifc-logo\.png/);
  assert.match(m.textContent, /^Hi Ana,/);
});

test('on: the weekly summary in the branded layout, with event and post cards, both links in the footer, and plain text', async () => {
  await setModule('email_template_v2', true);
  await queue('weekly_digest', ana.id, DIGEST);
  assert.equal((await run()).status, 200);
  const [m] = sent;
  assert.equal(m.subject, 'This week in the Indie Film Collective', 'the subject does not change');
  const html = m.htmlContent;
  assert.match(html, /^<!doctype html><html lang="en">/);
  assert.match(html, new RegExp(`<img src="${SITE}/email/ifc-logo.png" width="160" height="54" alt="Indie Film Collective"`), 'the logo from our own site, with alt text');
  assert.match(html, /<meta name="color-scheme" content="light dark">/);
  assert.match(html, /@media \(prefers-color-scheme:dark\)/);
  assert.match(html, /max-width:600px/);
  assert.match(html, /<h1 class="m-h1"[^>]*>This week in the Indie Film Collective<\/h1>/);
  // The event card: a date tile, the time and place, a tidied title and an RSVP button to the event itself.
  assert.match(html, />JAN<\/div><div[^>]*>15<\/div>/);
  assert.match(html, /Shorts night: screening<\/a>/, 'spaces collapsed, nothing reworded');
  assert.match(html, /Fri, Jan 15, 6:30 PM ET · Hoboken, NJ/);
  assert.match(html, new RegExp(`href="${SITE}/events/e1"[^>]*>RSVP</a>`));
  // The post card: the excerpt without its formatting marks, and Read.
  assert.match(html, /Looking for a gaffer for a two-day short in Newark/);
  assert.match(html, new RegExp(`href="${SITE}/posts/p1"[^>]*>Read</a>`));
  // The footer: why they get it, Unsubscribe (the summary is turned off in Settings) and Email settings.
  assert.match(html, /Your Email summary is set to Weekly|Email summary is set to Weekly/);
  assert.match(html, new RegExp(`href="${SITE}/settings#notifications"[^>]*>Unsubscribe</a>`));
  assert.match(html, new RegExp(`href="${SITE}/settings#notifications"[^>]*>Email settings</a>`));
  // Every style is written on the element; the only <style> is the media queries mail apps that honour them read.
  assert.equal((html.match(/<style>/g) ?? []).length, 1);
  assert.doesNotMatch(html, /<link |<script|javascript:/i);
  // Plain text alongside, with the same content.
  assert.match(m.textContent, /^Hi Ana,/);
  assert.match(m.textContent, /- Shorts night: screening\n {2}Fri, Jan 15, 6:30 PM ET · Hoboken, NJ\n {2}RSVP: https:\/\/ifc-staging\.pages\.dev\/events\/e1/);
  assert.match(m.textContent, /Unsubscribe: https:\/\/ifc-staging\.pages\.dev\/settings#notifications/);
  assert.doesNotMatch(m.textContent, /</, 'no HTML in the plain text');
});

test('on: a Lab email keeps its words; a link at the end of a paragraph becomes a button; required emails say why, with the settings link', async () => {
  await setModule('email_template_v2', true);
  await queue('lab_approved', ana.id, { firstName: 'Ana', message: 'Welcome aboard.' });
  await run();
  const [m] = sent;
  assert.equal(m.subject, 'You’re in: welcome to Indie Film Lab');
  assert.match(m.htmlContent, /border-left:3px solid #fcc01a[^>]*>Welcome aboard\.<\/td>/, 'Joseph’s own message set apart');
  assert.match(m.htmlContent, new RegExp(`<a href="${SITE}/lab" class="m-btn-a"[^>]*>Open</a>`));
  assert.match(m.htmlContent, /Emails about your application are always sent/);
  assert.doesNotMatch(m.htmlContent, />Unsubscribe</, 'no unsubscribe on a required email');
  assert.match(m.htmlContent, />Email settings</);
});

test('on: a guide email carries its one-click unsubscribe in the footer and in List-Unsubscribe', async () => {
  await setModule('email_template_v2', true);
  await w.db.prepare("insert or replace into community_modules (id, enabled) values ('community_guide', 1)").run().catch(() => {});
  await queue('guide_note', ana.id, { firstName: 'Ana', message: 'A thought for your week.' });
  await run();
  const [m] = sent;
  assert.ok(m, 'sent');
  const list = m.headers?.['List-Unsubscribe'];
  assert.match(list, /^<https:\/\/ifc-staging\.pages\.dev\/unsubscribe\?token=/);
  const url = list.slice(1, -1);
  assert.ok(m.htmlContent.includes(`href="${url.replace(/&/g, '&amp;')}" class="m-muted" style="color:#6b665c">Unsubscribe</a>`), 'the same one-click link in the footer');
});

test('the sign-in code: off, as before; on, the branded layout with the code set apart and still no links at all', async () => {
  const start = (email) => w.call('/auth/email/start', { method: 'POST', body: { email }, headers: { 'cf-connecting-ip': '203.0.113.77' } });
  await start('kit.off@example.test');
  const off = sent.at(-1);
  assert.match(off.htmlContent, /^<p>Your sign-in code is<\/p>/);
  await setModule('email_template_v2', true);
  await start('kit.on@example.test');
  const on = sent.at(-1);
  const code = /(\d{6})/.exec(on.subject)[1];
  assert.match(on.subject, /^\d{6} is your Indie Film Collective sign-in code$/);
  assert.match(on.htmlContent, new RegExp(`letter-spacing:6px[^>]*>${code}</td>`));
  assert.match(on.htmlContent, /alt="Indie Film Collective"/);
  assert.doesNotMatch(on.htmlContent, /<a /, 'no links: the logo is not linked and there is no settings link');
  assert.doesNotMatch(on.textContent, /https?:/, 'no links in the plain text either');
  assert.match(on.textContent, new RegExp(`^Your sign-in code\\n\\n[\\s\\S]*${code}`));
});

test('onboarding invite: off as before; on, the branded layout with a Join button', async () => {
  const card = async (email) => {
    const id = crypto.randomUUID();
    await w.db.prepare(`insert into onboarding_signups (id, email, first_name, last_name, role, country, city, why_joining)
      values (?1, ?2, 'Gia', 'Test', 'Actor', 'United States', 'Newark', '["cast_or_crew"]')`).bind(id, email).run();
    return id;
  };
  const before = await w.call('/admin/onboarding/invite', { method: 'POST', token: admin.token, body: { signupId: await card('gia.off@example.test') } });
  assert.equal(before.status, 200);
  assert.match(sent.at(-1).htmlContent, /^<!doctype html><html lang="en"><body style="margin:0;padding:24px;background:#f6f4ef/, 'off: the current invite');
  await setModule('email_template_v2', true);
  const r = await w.call('/admin/onboarding/invite', { method: 'POST', token: admin.token, body: { signupId: await card('gia.on@example.test') } });
  assert.equal(r.status, 200);
  const m = sent.at(-1);
  assert.equal(m.subject, 'You’re invited to the Indie Film Collective');
  assert.match(m.htmlContent, new RegExp(`href="${SITE}/join\\?invite=[0-9a-f]{64}" class="m-btn-a"[^>]*>Join the Collective</a>`));
  assert.match(m.textContent, new RegExp(`Join the Collective: ${SITE}/join\\?invite=[0-9a-f]{64}`));
});

test('the layout on its own: escaping, only https links and images, titles tidied but never reworded', () => {
  const e = brandedEmail({ lang: 'es', siteUrl: 'https://example.test/', subject: 'Hola <b>',
    blocks: [{ p: 'Mira https://example.test/a, y <script>' }, { button: { href: 'javascript:alert(1)', label: 'No' } },
      { cards: { heading: 'Eventos', items: [{ kind: 'event', title: 'X', date: 'not a date', href: 'http://insecure.test', image: 'http://insecure.test/a.png' }] } }],
    footer: { unsubscribeUrl: 'https://example.test/u?a=1&b=2' } });
  assert.match(e.html, /<html lang="es">/);
  assert.match(e.html, /Hola &lt;b&gt;/);
  assert.match(e.html, /y &lt;script&gt;/);
  assert.match(e.html, /<a href="https:\/\/example\.test\/a" class="m-link"[^>]*>https:\/\/example\.test\/a<\/a>,/);
  assert.doesNotMatch(e.html, /javascript:|insecure\.test/);
  assert.match(e.html, /href="https:\/\/example\.test\/u\?a=1&amp;b=2"[^>]*>Darte de baja<\/a>/);
  assert.match(e.html, />Configuración de correo</);
  assert.equal(emailButton('mailto:x@example.test', 'x'), '');
  assert.equal(cleanTitle('  **Big**   [launch](https://x.test)  :  screening  '), 'Big launch: screening');
  assert.equal(cleanTitle('a'.repeat(120)).length, 90);
  assert.equal(cleanTitle('challenge a title: screening'), 'challenge a title: screening', 'what a title says is left alone (Engineer 6 fixes it at its source)');
});

test('the newsletter: on, the same words and cards in the shared layout, with the one-click unsubscribe and the settings link', async () => {
  await setModule('newsletter', true);
  await setModule('email_template_v2', true);
  const postId = crypto.randomUUID();
  await w.db.prepare("insert into posts (id, author_id, visibility, body) values (?1, ?2, 'public', 'Shot on a phone')").bind(postId, ana.id).run();
  const issue = crypto.randomUUID();
  await w.db.prepare("insert into newsletter_issues (id, subject, body, status, cards, created_by) values (?1, 'January news', 'Hello there.\n\nSee https://example.test/a.', 'sending', ?2, ?3)")
    .bind(issue, JSON.stringify([{ kind: 'post', id: postId, title: 'Shot on a phone', by: 'Ana Reyes', date: '2026-11-01T00:00:00Z', link: `/posts/${postId}` }]), admin.id).run();
  await w.db.prepare('insert into newsletter_deliveries (issue_id, profile_id, is_test) values (?1, ?2, 0)').bind(issue, ana.id).run();
  const r = await w.call('/senders/newsletter/run', { method: 'POST', token: admin.token, body: {} });
  assert.equal(r.body.sent, 1);
  const m = sent.at(-1);
  assert.equal(m.subject, 'January news');
  assert.match(m.htmlContent, /<meta name="color-scheme" content="light dark">/);
  assert.match(m.htmlContent, /<h1 class="m-h1"[^>]*>January news<\/h1>/);
  assert.match(m.htmlContent, new RegExp(`href="${SITE}/posts/${postId}"[^>]*>Read</a>`));
  assert.match(m.htmlContent, /href="https:\/\/ifc-staging\.pages\.dev\/newsletter\/unsubscribe\?token=[^"]+"[^>]*>Unsubscribe<\/a>/);
  assert.match(m.htmlContent, new RegExp(`href="${SITE}/settings#notifications"[^>]*>Email settings</a>`));
  assert.ok(m.headers['List-Unsubscribe'], 'the one-click headers are unchanged');
  assert.match(m.textContent, /- Shot on a phone\n {2}By Ana Reyes\n {2}Read: /);
  await w.db.prepare("delete from community_modules where id = 'newsletter'").run();
});
