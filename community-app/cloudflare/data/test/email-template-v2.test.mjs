// The branded email layout (email_template_v2, src/emailLayout.js). It starts off: while it is off every email is
// exactly as before. On: every email shares one layout in the site's own dark look (the full logo from our own site over
// a gold glow, a Cormorant heading with a gold word, event tiles, new members, a featured Rough Cut, the founder's
// sign-off from email_settings, a dark footer with Change how often and Unsubscribe, plain text alongside, 600px). Brevo is a fake answered inside the
// test; nothing reaches the internet. Made-up people only.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { brandedEmail, cleanTitle, emailButton, trimSlash } from '../src/emailLayout.js';
import { queueWeeklyDigest } from '../src/modules/senders.js';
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
  events: [{ id: 'e1', title: '  Shorts   night: screening ', startsAt: '2027-01-15T23:30:00.000Z', location: 'Hoboken, NJ', online: true }],
  newMembers: [{ name: 'Gia Demo', handle: 'giademo', role: 'Actor', chapter: 'Testville' }],
  featuredFilm: { id: 'f1', title: 'Paper Boats', logline: 'Two sisters, one summer.', by: 'Bo Test' },
  weekOf: '2026-12-14',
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

test('on: the weekly summary in the site’s dark look, warm and personal, with every section and plain text', async () => {
  await setModule('email_template_v2', true);
  await queue('weekly_digest', ana.id, DIGEST);
  assert.equal((await run()).status, 200);
  const [m] = sent;
  assert.equal(m.subject, 'This week in the Indie Film Collective', 'the subject does not change');
  const html = m.htmlContent;
  assert.match(html, /^<!doctype html><html lang="en">/);
  // Dark everywhere, and mail apps told so (they leave a dark email alone rather than inverting it).
  assert.match(html, /<meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark">/);
  assert.match(html, /<body style="margin:0;padding:0;background:#0b0b0d">/);
  assert.doesNotMatch(html, /background:#ffffff|bgcolor="#ffffff"|#f2efe8|prefers-color-scheme/i, 'no light canvas to flip');
  assert.match(html, /max-width:600px/);
  // The header: the full clapper logo from our own site over the gold glow, the gold line, and the greeting heading.
  assert.match(html, new RegExp(`<img src="${SITE}/email/ifc-logo-hero.png" width="150" alt="Indie Film Collective"`));
  assert.match(html, /radial-gradient\(ellipse at 50% 30%,#2a2416 0%,#0b0b0d 70%\)/);
  assert.match(html, />Your week in the Collective · Dec 14<\/p>/);
  assert.match(html, /<h1 class="m-h1" style="[^"]*Cormorant Garamond[^"]*font-size:42px[^"]*">Hi Ana, we saved you a <em style="font-style:italic;color:#fcc01a">seat<\/em><\/h1>/);
  // The owner-approved warm copy (Dec 14 mockup).
  assert.match(html, /We’re so glad you’re part of this\./);
  assert.match(html, /Whatever you’re working on right now, big or small, you belong here\./);
  // Coming up: the red calendar tile (dark band with the month, the day on red, the year; a white edge and a shadow),
  // the weekday and time under it, in a dark left column; the Online tag, the tidied title, Save your seat.
  assert.match(html, />Coming <em[^>]*>up<\/em><\/h2>/);
  assert.match(html, /<td class="cal-col" width="120"[^>]*background:#1d1d21[^>]*><table role="presentation" width="72"[^>]*background:#c8102e;border:2px solid #f2f1ee;border-radius:8px[^>]*box-shadow:[^>]*>/);
  assert.match(html, /background:#8f0b1f[^>]*letter-spacing:\.06em;text-transform:uppercase;color:#ffffff">JAN<\/td>/);
  assert.match(html, /font-size:34px;font-weight:700;line-height:1;color:#ffffff">15<\/td>/);
  assert.match(html, /font-size:11px;[^>]*color:#ffffff">2027<\/td>/);
  assert.match(html, /color:#b0b0b4">Fri · 6:30 PM<\/p>/);
  assert.match(html, />Online<\/span>/);
  assert.match(html, /Shorts night: screening<\/a>/, 'spaces collapsed, nothing reworded');
  assert.match(html, new RegExp(`href="${SITE}/events/e1" style="[^"]*color:#0b0b0d[^"]*">Save your seat</a>`), 'a gold button with ink text');
  // New members as chips, then Come say hi.
  assert.match(html, />Please welcome our <em[^>]*>newest family<\/em><\/h2>/);
  assert.match(html, /A kind hello goes a long way\./);
  assert.match(html, />GD<\/td>/, 'initials in a gold circle');
  assert.match(html, new RegExp(`href="${SITE}/members/giademo"[^>]*>Gia Demo</a>`));
  assert.match(html, />Actor · Testville</);
  assert.match(html, new RegExp(`href="${SITE}/members"[^>]*>Come say hi</a>`));
  // Fresh from the community, the featured Rough Cut, and the main call.
  assert.match(html, /Looking for a gaffer for a two-day short in Newark/);
  assert.match(html, new RegExp(`href="${SITE}/posts/p1"[^>]*>Read and reply</a>`));
  assert.match(html, />Fresh from the <em[^>]*>community<\/em><\/h2>/);
  assert.match(html, /Paper Boats<\/p>/);
  assert.match(html, new RegExp(`href="${SITE}/rough-cuts/f1"[^>]*>Watch and cheer them on</a>`));
  assert.match(html, new RegExp(`href="${SITE}/discover"[^>]*>See everything on Discover</a>`));
  // The thank-you line, then the sign-up email's signature area (EM-SIG-001), not a name in a circle.
  assert.match(html, />Thank you for making this a place where filmmakers lift each other up\.<\/p>/);
  assert.doesNotMatch(html, /See you on set/, 'one sign-off (EM-SIG-002)');
  assert.match(html, /class="sig-kind"[^>]*>With Kindness,<\/td>/);
  assert.match(html, /Lights\. Camera\. <em style="color:#fcc01a">Community\.<\/em>/);
  assert.match(html, /class="sig-name">Joseph A\. Eulo<\/p>/);
  assert.match(html, /<img class="sig-photo" src="https:\/\/www\.theindiefilmcollective\.org\/assets\/email\/photo2\.jpg"/);
  assert.doesNotMatch(html, />JE<\/td>/);
  // The footer: the sign-up email's, why they get it, then Change how often · Unsubscribe, and the street address.
  assert.match(html, /bgcolor="#08080a"/);
  assert.match(html, /Email summary is set to Weekly/);
  assert.match(html, new RegExp(` · <a href="${SITE}/settings#notifications" style="color:#b0b0b4">Change how often</a> · <a href="${SITE}/settings#notifications" style="color:#b0b0b4">Unsubscribe</a></p>`));
  assert.match(html, />668 N\. Broad St, Studio A-7, Elizabeth, NJ 07208<\/p>/);
  // Styles on each element; one small <style>; no scripts; the only outside link is the fonts, with fallbacks named.
  assert.equal((html.match(/<style>/g) ?? []).length, 1);
  assert.doesNotMatch(html, /<script|javascript:/i);
  assert.deepEqual([...html.matchAll(/<link [^>]*href="([^"]+)"/g)].map((x) => new URL(x[1].replace(/&amp;/g, '&')).host), ['fonts.googleapis.com']);
  assert.match(html, /Georgia/);
  // Every picture has alt text; the only empty ones are the signature area's decorative icons (as on the website's email).
  for (const img of html.match(/<img [^>]*>/g) ?? []) {
    if (/ alt=""/.test(img)) assert.match(img, /assets\/email\/(c-|g-)/, img);
    else assert.match(img, / alt="[^"]+"/);
  }
  // Plain text alongside, with the same content.
  const text = m.textContent;
  assert.match(text, /^Hi Ana, we saved you a seat/);
  assert.match(text, /- Shorts night: screening\n {2}Online · Fri, Jan 15, 6:30 PM ET · Hoboken, NJ\n {2}Save your seat: https:\/\/ifc-staging\.pages\.dev\/events\/e1/);
  assert.match(text, /- Gia Demo \(Actor · Testville\): https:\/\/ifc-staging\.pages\.dev\/members\/giademo/);
  assert.match(text, /Thank you for making this a place where filmmakers lift each other up\.\n\nLights\. Camera\. Community\.\n\nWith Kindness,\n\nJoseph A\. Eulo\nFounder & Community Director\nindie film collective/);
  assert.match(text, /Unsubscribe: https:\/\/ifc-staging\.pages\.dev\/settings#notifications/);
  assert.doesNotMatch(text, /<|\*seat\*/, 'no HTML or heading marks in the plain text');
});

test('the sign-off setting is still saved and logged, but every email signs with the sign-up email’s signature area', async () => {
  const get = await w.call('/admin/email-settings', { token: admin.token });
  assert.deepEqual(get.body, { name: 'Joseph Eulo', title: 'Founder, Indie Film Collective' });
  assert.equal((await w.call('/admin/email-settings', { token: ana.token })).status, 403);
  assert.equal((await w.call('/admin/email-settings', { method: 'PUT', token: admin.token, body: { signoffName: '', signoffTitle: 'x' } })).status, 400);
  const put = await w.call('/admin/email-settings', { method: 'PUT', token: admin.token, body: { signoffName: 'Sam Host', signoffTitle: 'Community lead' } });
  assert.deepEqual(put.body, { name: 'Sam Host', title: 'Community lead' });
  assert.ok(await w.db.prepare("select 1 from audit_log where summary = 'Changed the sign-off on the branded emails' and actor_id = ?1").bind(admin.id).first());
  await setModule('email_template_v2', true);
  await queue('weekly_digest', ana.id, DIGEST);
  await run();
  // EM-SIG-001 (owner, Dec 22, 2026): every email uses the sign-up email's signature area, so the setting no longer shows.
  assert.doesNotMatch(sent.at(-1).htmlContent, /Sam Host|Community lead/);
  assert.match(sent.at(-1).htmlContent, /class="sig-name">Joseph A\. Eulo<\/p>/);
  await w.call('/admin/email-settings', { method: 'PUT', token: admin.token, body: { signoffName: 'Joseph Eulo', signoffTitle: 'Founder, Indie Film Collective' } });
});

test('queueing the summary: new members and a Rough Cut only while the switch is on; off, the queued data is as before', async () => {
  await w.db.prepare("update account_settings set email_digest = 'weekly' where profile_id = ?1").bind(ana.id).run();
  const gia = await person('Gia Newcomer');
  const eventId = crypto.randomUUID();
  await w.db.prepare("insert into events (id, title, kind, starts_at, location, online, summary, created_by, status, approval) values (?1, 'Zoom table read', 'Meetup', ?2, 'Zoom', 1, 'Bring pages', ?3, 'scheduled', 'approved')")
    .bind(eventId, new Date(Date.now() + 3 * 86400e3).toISOString(), admin.id).run().catch((e) => assert.fail(String(e)));
  const queued = async () => {
    await w.db.batch([w.db.prepare('delete from digest_runs'), w.db.prepare('delete from email_outbox')]);
    await queueWeeklyDigest({ DB: w.db, ...KEYS });
    const row = await w.db.prepare("select data from email_outbox where template = 'weekly_digest' and profile_id = ?1").bind(ana.id).first();
    return JSON.parse(row.data);
  };
  const off = await queued();
  assert.deepEqual(Object.keys(off).sort(), ['events', 'firstName', 'posts', 'weekOf']);
  assert.equal('online' in off.events.find((e) => e.id === eventId), false);
  await setModule('email_template_v2', true);
  const on = await queued();
  assert.equal(on.events.find((e) => e.id === eventId).online, true);
  assert.ok(on.newMembers.some((x) => x.name === 'Gia Newcomer' && x.handle), 'a member who joined this week');
  assert.ok(!on.newMembers.some((x) => x.name === 'Ana Reyes'), 'not the reader themselves');
  assert.ok(on.newMembers.every((x) => !('id' in x)), 'no ids in the queued email');
  assert.equal(on.featuredFilm, null, 'no Rough Cut listed this week');
  await w.db.prepare('delete from profiles where id = ?1').bind(gia.id).run().catch(() => {});
});

test('queueing the summary: the Rough Cut is featured only to members whose tier can open Rough Cuts', async () => {
  // Rough Cuts open to Filmmaker and up; Ana stays on the free tier, Fay is a Filmmaker, Pat is a Super Admin.
  const fay = await person('Fay Filmmaker');
  await w.db.batch([
    w.db.prepare("update account_settings set email_digest = 'weekly' where profile_id in (?1, ?2, ?3)").bind(ana.id, fay.id, admin.id),
    w.db.prepare("update profiles set tier = 'filmmaker' where id = ?1").bind(fay.id),
    w.db.prepare("insert or replace into community_modules (id, enabled) values ('rough_cuts', 1)"),
    w.db.prepare("insert or replace into module_access (module_id, rule) values ('rough_cuts', ?1)").bind(JSON.stringify({ kind: 'min', tier: 'filmmaker' })),
    w.db.prepare(`insert into films (id, kind, owner_id, title, logline, video_url, consent_rights, consent_people, status, listed_at)
      values (?1, 'rough_cut', ?2, 'Paper Boats', 'Two sisters, one summer.', 'https://youtu.be/dQw4w9WgXcQ', 1, 1, 'listed', ?3)`).bind(crypto.randomUUID(), fay.id, new Date().toISOString()),
    w.db.prepare("insert into events (id, title, kind, starts_at, location, online, summary, created_by, status, approval) values (?1, 'Table read', 'Meetup', ?2, 'Zoom', 1, 'Bring pages', ?3, 'scheduled', 'approved')")
      .bind(crypto.randomUUID(), new Date(Date.now() + 2 * 86400e3).toISOString(), admin.id),
  ]);
  await setModule('email_template_v2', true);
  const data = async () => {
    await w.db.batch([w.db.prepare('delete from digest_runs'), w.db.prepare('delete from email_outbox')]);
    await queueWeeklyDigest({ DB: w.db, ...KEYS });
    const rows = (await w.db.prepare("select profile_id, data from email_outbox where template = 'weekly_digest'").all()).results;
    return Object.fromEntries(rows.map((r) => [r.profile_id, JSON.parse(r.data)]));
  };
  let byId = await data();
  assert.equal(byId[fay.id].featuredFilm?.title, 'Paper Boats', 'a Filmmaker can open Rough Cuts');
  assert.equal(byId[admin.id].featuredFilm?.title, 'Paper Boats', 'the Super Admin passes everywhere');
  assert.equal(byId[ana.id].featuredFilm, null, 'the free tier cannot open Rough Cuts, so the section is left out');
  // A rule that lets the lower tiers view (below: 'view') is not 'locked': they get it too.
  await w.db.prepare("update module_access set rule = ?1 where module_id = 'rough_cuts'").bind(JSON.stringify({ kind: 'min', tier: 'filmmaker', below: 'view' })).run();
  byId = await data();
  assert.equal(byId[ana.id].featuredFilm?.title, 'Paper Boats');
  // The rendered summary for the locked member has no Rough Cut section at all.
  await w.db.prepare("update module_access set rule = ?1 where module_id = 'rough_cuts'").bind(JSON.stringify({ kind: 'min', tier: 'filmmaker' })).run();
  byId = await data();
  sent.length = 0;
  await w.db.prepare("delete from email_outbox where template = 'weekly_digest' and profile_id <> ?1").bind(ana.id).run();
  assert.equal((await run()).status, 200);
  const mail = sent.find((m) => m.to?.[0]?.email === ana.email);
  assert.ok(mail, 'the locked member still gets the summary');
  assert.doesNotMatch(mail.htmlContent, /Paper Boats|cheer them on/);
  await w.db.batch([w.db.prepare("delete from module_access where module_id = 'rough_cuts'"), w.db.prepare("delete from films where title = 'Paper Boats'"),
    w.db.prepare("update account_settings set email_digest = 'off' where profile_id in (?1, ?2)").bind(fay.id, admin.id)]);
  await setModule('email_template_v2', false);
});

test('on: a Lab email keeps its words; a link at the end of a paragraph becomes a button; required emails say why, with the settings link', async () => {
  await setModule('email_template_v2', true);
  await queue('lab_approved', ana.id, { firstName: 'Ana', message: 'Welcome aboard.' });
  await run();
  const [m] = sent;
  assert.equal(m.subject, 'You’re in: welcome to Indie Film Lab');
  assert.match(m.htmlContent, /border-left:3px solid #fcc01a[^>]*>Welcome aboard\.<\/td>/, 'Joseph’s own message set apart');
  assert.match(m.htmlContent, new RegExp(`<a href="${SITE}/lab" style="[^"]*">Open</a>`));
  assert.match(m.htmlContent, /Emails about your application are always sent/);
  assert.doesNotMatch(m.htmlContent, />Unsubscribe</, 'no unsubscribe on a required email');
  assert.match(m.htmlContent, />Email settings</);
  assert.match(m.htmlContent, />From the Indie Film Collective<\/p>/, 'the small gold line');
  assert.match(m.htmlContent, />With Kindness,</);
});

test('on: a guide email signs as the guide, and carries its one-click unsubscribe in the footer and in List-Unsubscribe', async () => {
  await setModule('email_template_v2', true);
  await w.db.prepare("insert or replace into community_modules (id, enabled) values ('community_guide', 1)").run().catch(() => {});
  await queue('guide_note', ana.id, { firstName: 'Ana', message: 'A thought for your week.' });
  await run();
  const [m] = sent;
  assert.ok(m, 'sent');
  const list = m.headers?.['List-Unsubscribe'];
  assert.match(list, /^<https:\/\/ifc-staging\.pages\.dev\/unsubscribe\?token=/);
  const url = list.slice(1, -1);
  assert.ok(m.htmlContent.includes(`<a href="${url.replace(/&/g, '&amp;')}" style="color:#b0b0b4">Unsubscribe</a>`), 'the same one-click link in the footer');
  assert.doesNotMatch(m.htmlContent, /See you on set,/, 'a guide signs as itself');
  assert.match(m.htmlContent, /class="sig-name">Joseph A\. Eulo<\/p>/, 'then the sign-up email’s signature area');
});

test('the sign-in code: off, as before; on, the dark layout with the code set apart and still no links at all', async () => {
  const start = (email) => w.call('/auth/email/start', { method: 'POST', body: { email }, headers: { 'cf-connecting-ip': '203.0.113.77' } });
  await start('kit.off@example.test');
  const off = sent.at(-1);
  assert.match(off.htmlContent, /^<p>Your sign-in code is<\/p>/);
  await setModule('email_template_v2', true);
  await start('kit.on@example.test');
  const on = sent.at(-1);
  const code = /(\d{6})/.exec(on.subject)[1];
  assert.match(on.subject, /^\d{6} is your Indie Film Collective sign-in code$/);
  assert.match(on.htmlContent, new RegExp(`letter-spacing:8px;color:#fcc01a">${code}</td>`));
  assert.match(on.htmlContent, /Your <em[^>]*>sign-in<\/em> code<\/h1>/);
  assert.match(on.htmlContent, /alt="Indie Film Collective"/);
  assert.doesNotMatch(on.htmlContent, /<a /, 'no links: the logo is not linked and there is no settings link');
  assert.doesNotMatch(on.textContent, /https?:/, 'no links in the plain text either');
  assert.match(on.textContent, new RegExp(`^Your sign-in code\\n\\n[\\s\\S]*${code}`));
  // EM-SIG-001: the sign-up email's signature area, with no links (the pictures are the website's files).
  assert.match(on.htmlContent, /class="sig-name">Joseph A\. Eulo<\/p>/);
  assert.match(on.textContent, /Lights\. Camera\. Community\./);
});

test('onboarding invite: off as before; on, the dark layout with an inviting button and the founder’s sign-off', async () => {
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
  assert.match(m.htmlContent, new RegExp(`href="${SITE}/join\\?invite=[0-9a-f]{64}" style="[^"]*">Come join us</a>`));
  assert.match(m.textContent, new RegExp(`Come join us: ${SITE}/join\\?invite=[0-9a-f]{64}`));
  assert.match(m.htmlContent, />Joseph A\. Eulo</);
});

test('the layout on its own: escaping, only https links and images, titles tidied but never reworded, no slow regexes', () => {
  const e = brandedEmail({ lang: 'es', siteUrl: 'https://example.test/', subject: 'Hola <b>',
    blocks: [{ p: 'Mira https://example.test/a, y <script>' }, { button: { href: 'javascript:alert(1)', label: 'No' } },
      { cards: { heading: 'Eventos', items: [{ kind: 'event', title: 'X', date: 'not a date', href: 'http://insecure.test', image: 'http://insecure.test/a.png' }] } },
      { members: { items: [{ name: '<i>Eve</i>', photo: 'http://insecure.test/e.png' }] } }],
    footer: { unsubscribeUrl: 'https://example.test/u?a=1&b=2' } });
  assert.match(e.html, /<html lang="es">/);
  assert.match(e.html, /Hola &lt;b&gt;/);
  assert.match(e.html, /y &lt;script&gt;/);
  assert.match(e.html, /<a href="https:\/\/example\.test\/a" style="[^"]*">https:\/\/example\.test\/a<\/a>,/);
  assert.doesNotMatch(e.html, /javascript:|insecure\.test|<i>/);
  assert.match(e.html, /href="https:\/\/example\.test\/u\?a=1&amp;b=2"[^>]*>Darte de baja<\/a>/);
  assert.match(e.html, />Cambiar la frecuencia</);
  assert.equal(emailButton('mailto:x@example.test', 'x'), '');
  assert.equal(cleanTitle('  **Big**   [launch](https://x.test)  :  screening  '), 'Big launch: screening');
  assert.equal(cleanTitle('a'.repeat(120)).length, 90);
  assert.equal(cleanTitle('challenge a title: screening'), 'challenge a title: screening', 'what a title says is left alone (Engineer 6 fixes it at its source)');
  // CodeQL js/polynomial-redos: long runs of slashes and dots stay fast.
  const t0 = Date.now();
  assert.equal(trimSlash(`https://x.test${'/'.repeat(200000)}`), 'https://x.test');
  brandedEmail({ subject: 's', siteUrl: `https://x.test${'/'.repeat(100000)}`, blocks: [{ p: `https://x.test/a${'.'.repeat(100000)}` }] });
  assert.ok(Date.now() - t0 < 2000, 'linear time');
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
  assert.match(m.htmlContent, /<meta name="color-scheme" content="dark">/);
  assert.match(m.htmlContent, /<h1 class="m-h1"[^>]*>January news<\/h1>/);
  assert.match(m.htmlContent, new RegExp(`href="${SITE}/posts/${postId}"[^>]*>Read</a>`));
  assert.match(m.htmlContent, /href="https:\/\/ifc-staging\.pages\.dev\/newsletter\/unsubscribe\?token=[^"]+"[^>]*>Unsubscribe<\/a>/);
  assert.match(m.htmlContent, new RegExp(`href="${SITE}/settings#notifications"[^>]*>Change how often</a>`));
  assert.ok(m.headers['List-Unsubscribe'], 'the one-click headers are unchanged');
  assert.match(m.textContent, /- Shot on a phone\n {2}By Ana Reyes\n {2}Read: /);
  await w.db.prepare("delete from community_modules where id = 'newsletter'").run();
});
