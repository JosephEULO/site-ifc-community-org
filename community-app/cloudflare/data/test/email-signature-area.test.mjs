// EM-SIG-001 (owner, Dec 22, 2026): "I want all the emails to use the same signature area as the first email sent to people
// when they sign up" ... "All emails not just the kindness code emails moving forward". Every email the community sends ends
// with the website confirmation's signature block and dark footer (src/emailSignatureArea.js). Pure renders: no Worker,
// no network, no email sent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { brandedEmail } from '../src/emailLayout.js';
import { signatureArea, signatureAreaBlock, signatureAreaOptions, EMAIL_ASSETS } from '../src/emailSignatureArea.js';
import { renderEmail, renderNewsletter, renderInviteEmail, UPDATE_TEMPLATES } from '../src/modules/senders.js';
import { renderDigest } from '../src/modules/emailDigest.js';
import { renderStaffAlert } from '../src/staffAlert.js';

const SITE = 'https://community.example.test';
const TEMPLATES = ['lab_received', 'lab_info_requested', 'lab_approved', 'lab_declined', 'trial_ending', 'payment_failed', 'hibernation_warning',
  'member_hibernated', 'member_suspended', 'member_deleted', 'member_invite', 'bug_report', 'support_person', 'health_alert', 'weekly_digest',
  'guide_welcome', 'guide_checkin', 'guide_note', 'member_notices'];
const DATA = { firstName: 'Ana', message: 'A note.', guideName: 'Maya', posts: [], events: [], weekOf: '2026-12-14', link: `${SITE}/x`, reason: 'A reason.',
  groups: [{ kind: 'message', path: '/messages/c1', people: [{ id: 'p1', name: 'Sam Ortiz' }] }] }; // groups: member_notices (NOTICE-001)

/** The signature area is in the email: its block, its footer, its text. */
function hasArea(e, label, lang = 'en') {
  const s = signatureArea({ lang });
  assert.ok(e.html.includes('Lights. Camera. <em style="color:#fcc01a">Community.</em>'), `${label}: Lights. Camera. Community.`);
  assert.ok(e.html.includes(`<img class="sig-photo" src="${EMAIL_ASSETS}photo2.jpg"`), `${label}: photo`);
  assert.ok(e.html.includes(`src="${EMAIL_ASSETS}signature-white.png"`), `${label}: handwritten signature`);
  assert.ok(e.html.includes('class="sig-name">Joseph A. Eulo</p>'), `${label}: name`);
  assert.ok(e.html.includes('Founder &amp; Community <span class="t-full">Director</span>'), `${label}: title`);
  assert.ok(e.html.includes('joseph.eulo@theindiefilmcollective.org</'), `${label}: email row`);
  assert.ok(e.html.includes('<span class="f-co" style="color:#c8c8cc;font-weight:600">indie film collective inc.</span>'), `${label}: company`);
  assert.ok(e.html.includes('668 N. Broad St, Studio A-7, Elizabeth, NJ 07208</p>'), `${label}: address`);
  assert.ok(e.html.includes('<tr><td bgcolor="#08080a" align="center" style="background:#08080a;border-top:1px solid #2a2a30;padding:16px 20px 14px;'), `${label}: dark footer`);
  assert.ok(e.text.includes(s.signatureText), `${label}: text signature`);
  assert.ok(e.text.includes('indie film collective inc.\n'), `${label}: text footer`);
}

test('the signature block is the website confirmation’s, word for word and picture for picture', () => {
  const s = signatureArea({ lang: 'en', reason: 'Why.', links: [{ href: `${SITE}/u`, label: 'Unsubscribe' }] });
  for (const f of ['photo2.jpg', 'signature-white.png', 'c-email.png', 'c-community.png', 's-instagram.png', 'g-imdb.png']) assert.ok(s.signatureHtml.includes(EMAIL_ASSETS + f), f);
  assert.equal(EMAIL_ASSETS, 'https://www.theindiefilmcollective.org/assets/email/');
  assert.doesNotMatch(s.signatureHtml + s.footerHtml, /data:|cid:/, 'no embedded or attached pictures');
  for (const u of (s.signatureHtml + s.footerHtml).match(/(?:src|href)="([^"]+)"/g) ?? []) assert.match(u, /"(https:|mailto:|tel:)/, u);
  assert.match(s.footerHtml, /Follow the collective: <a target="_blank" rel="noopener" href="https:\/\/www\.facebook\.com\/groups\/IndieFilmCollective"[^>]*>Facebook group<\/a><\/p>/);
  assert.match(s.footerHtml, /<p style="margin:0;color:#8e8e94">Why\. · <a href="https:\/\/community\.example\.test\/u" style="color:#b0b0b4">Unsubscribe<\/a><\/p>/);
  assert.match(s.signatureText, /^Lights\. Camera\. Community\.\n\nWith Kindness,\n\nJoseph A\. Eulo\nFounder & Community Director\nindie film collective\njoseph\.eulo@theindiefilmcollective\.org\ntheindiefilmcollective\.org$/);
  assert.doesNotMatch(s.signatureText + s.footerText + s.signatureHtml + s.footerHtml, /[—–]/, 'no dashes in what members read');
});

test('phone, WhatsApp and the contact card come only from the Worker settings; this Worker has none, so they are left out', () => {
  const none = signatureArea({});
  assert.doesNotMatch(none.signatureHtml + none.footerHtml + none.signatureText + none.footerText, /tel:|c-phone\.png|WhatsApp|Save my contact/);
  assert.deepEqual(signatureAreaOptions({}), { senderPhone: undefined, whatsappUrl: undefined, vcardUrl: undefined, postal: undefined });
  const env = { SENDER_PHONE: '(555) 010-0100', WHATSAPP_FOUNDING_URL: 'https://example.test/wa', CONTACT_CARD_URL: 'https://example.test/contact.vcf' };
  const set = signatureArea(signatureAreaOptions(env));
  assert.ok(set.signatureHtml.includes('<a href="tel:+15550100100" style="color:#ffffff;text-decoration:none">(555) 010-0100</a>'));
  assert.ok(set.footerHtml.includes('href="https://example.test/wa"') && set.signatureHtml.includes('href="https://example.test/contact.vcf"'));
  assert.doesNotMatch(signatureArea({ whatsappUrl: 'javascript:alert(1)', vcardUrl: 'http://insecure.test/x' }).footerHtml + signatureArea({ vcardUrl: 'http://insecure.test/x' }).signatureHtml, /javascript:|insecure/);
  // No phone number or WhatsApp invite is written in the code.
  const code = readFileSync(new URL('../src/emailSignatureArea.js', import.meta.url), 'utf8').split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*\*)/.test(l)).join('\n');
  assert.doesNotMatch(code, /chat\.whatsapp\.com\/[A-Za-z0-9]|\(\d{3}\) \d{3}-\d{4}|\+1\d{10}/);
});

test('noLinks (the sign-in code): the same area with no anchor and no address in the text', () => {
  const b = signatureAreaBlock({ noLinks: true, reason: 'Someone asked.', links: [{ href: `${SITE}/settings`, label: 'Settings' }], whatsappUrl: 'https://example.test/wa', vcardUrl: 'https://example.test/v' });
  assert.doesNotMatch(b.html, /<a\b|href=/);
  assert.doesNotMatch(b.text, /https?:/);
  assert.ok(b.html.includes('class="sig-name">Joseph A. Eulo</p>') && b.html.includes('Follow the collective: Facebook group</p>'));
});

test('every branded email (email_template_v2 on) ends with the area, in every language, keeping its own links', () => {
  for (const lang of ['en', 'es', 'fr', 'pt']) {
    const e = brandedEmail({ lang, siteUrl: SITE, subject: 'Hi', blocks: [{ p: 'Hello' }], footer: { note: 'A note.', unsubscribeUrl: `${SITE}/u?t=1`, settingsUrl: `${SITE}/settings` } });
    hasArea(e, `branded ${lang}`, lang);
    assert.ok(e.html.indexOf('class="sig-name"') > e.html.indexOf('Hello'), `${lang}: after the body`);
    assert.ok(e.html.includes(`href="${SITE}/u?t=1" style="color:#b0b0b4"`) && e.text.includes(`${SITE}/u?t=1`), `${lang}: unsubscribe kept`);
  }
});

test('every email the Worker builds carries the area: each template, on and off, the newsletter, the invite and the digest', () => {
  // module_email (src/moduleEmail.js) goes as its kit module drew it, with brandedEmail and the area (beta_emails' send.test.mjs).
  assert.deepEqual([...UPDATE_TEMPLATES].sort(), ['guide_checkin', 'guide_note', 'guide_welcome', 'member_notices', 'module_email', 'weekly_digest'], 'the template list below is complete');
  for (const v2 of [true, false]) {
    for (const t of TEMPLATES) {
      for (const lang of v2 ? ['en', 'es', 'fr', 'pt'] : ['en', 'pt']) {
        const e = renderEmail(t, { ...DATA, lang, unsubscribeUrl: `${SITE}/unsubscribe?token=abc` }, { siteUrl: SITE, v2 });
        hasArea(e, `${t} v2=${v2} ${lang}`, lang);
        if (t.startsWith('guide_') || t === 'member_notices') assert.ok(e.html.includes(`href="${SITE}/unsubscribe?token=abc"`), `${t}: one-click unsubscribe kept`);
      }
    }
    for (const kind of ['member', 'visitor']) {
      const n = renderNewsletter({ v2, kind, subject: 'News', body: 'Hello all', unsubscribeUrl: `${SITE}/newsletter/unsubscribe?t=1`, siteUrl: SITE, cards: [] });
      hasArea(n, `newsletter ${kind} v2=${v2}`);
      assert.ok(n.html.includes(`href="${SITE}/newsletter/unsubscribe?t=1"`) && n.text.includes(`${SITE}/newsletter/unsubscribe?t=1`), `newsletter ${kind} v2=${v2}: unsubscribe kept`);
    }
    hasArea(renderInviteEmail('Gia', `${SITE}/join?invite=x`, { v2, siteUrl: SITE }), `invite v2=${v2}`);
    hasArea(renderDigest([{ series: 's1', number: 1, name: 'Invite', sent: 1, delivered: 1, opened: 0, clicked: 0, bounced: 0, complained: 0 }], { day: '2026-12-22', siteUrl: SITE, v2 }), `digest v2=${v2}`);
  }
});

test('the alert to Super Admins (staffAlert.js) ends with the area and keeps its words and its link', () => {
  const e = renderStaffAlert('Words & more.', `${SITE}/admin?tab=x`, { siteUrl: SITE });
  hasArea(e, 'staff alert');
  assert.ok(e.html.includes('Words &amp; more.') && e.html.includes(`href="${SITE}/admin?tab=x"`));
  assert.ok(e.text.startsWith(`Words & more.\n\n${SITE}/admin?tab=x\n\n`));
});

test('every file that sends email builds it with the shared area', () => {
  const src = new URL('../src/', import.meta.url);
  const walk = (dir) => readdirSync(dir).flatMap((f) => { const p = new URL(f, dir); return statSync(p).isDirectory() ? walk(new URL(`${f}/`, dir)) : [p]; });
  const senders = walk(src).filter((p) => p.pathname.endsWith('.js'))
    .filter((p) => /sendTransactionalEmail\(env|htmlContent:/.test(readFileSync(p, 'utf8')) && !p.pathname.endsWith('/src/email.js'));
  const names = senders.map((p) => p.pathname.replace(/.*\/src\//, '')).sort();
  assert.deepEqual(names, ['auth/accounts.js', 'modules/emailDigest.js', 'modules/outreach.js', 'modules/senders.js', 'staffAlert.js'], 'a new sender must use the area too');
  for (const p of senders) assert.match(readFileSync(p, 'utf8'), /from '\.\.?\/emailSignatureArea\.js'/, p.pathname);
});

test('XMAS-001: the invitation wears the gift logo through January 6, then the usual logo', () => {
  const at = (d) => renderInviteEmail('Gia', `${SITE}/join?invite=x`, { v2: true, siteUrl: SITE, at: d }).html;
  assert.ok(at('2026-12-25T14:00:00Z').includes(`${SITE}/email/gift-logo-v1.jpg`));
  assert.ok(at('2027-01-07T07:59:00Z').includes('gift-logo-v1.jpg'));
  assert.ok(!at('2027-01-07T08:00:00Z').includes('gift-logo-v1.jpg'));
  assert.ok(!at('2026-12-22T12:00:00Z').includes('gift-logo-v1.jpg'));
});

test('XMAS-001: titles, numbers, bullets and *words* in the approved message are gold, in the html and plain in the text', () => {
  const body = 'One, the *gold badge*.\n\n*What you do*\n• Report a bug. Tell us.\n• <b>Ideas</b>\n\n*How*\n1. Tap it.\n2. Confirm. Use a code.\n\nLast.';
  const wording = { id: 'v', version: 1, subject: 'S', blocks: { heading: 'H', greeting: 'Hi {{first_name}},', body, button: 'Go', small: '{{link_days}} days' } };
  const e = renderInviteEmail('Gia', `${SITE}/join?invite=x`, { v2: true, siteUrl: SITE, wording });
  assert.match(e.html, /<h2[^>]*color:#fcc01a[^>]*>What you do<\/h2>/i);
  assert.equal((e.html.match(/&bull;/g) ?? []).length, 2);
  assert.match(e.html, />1<\/td>[\s\S]*Tap it\.[\s\S]*>2<\/td>[\s\S]*<b[^>]*>Confirm\.<\/b> Use a code\./);
  assert.match(e.html, /<b style="color:#fcc01a">gold badge<\/b>/i);
  assert.ok(!e.html.includes('<b>Ideas</b>') && e.html.includes('&lt;b&gt;Ideas'), 'typed html stays text');
  assert.ok(e.text.includes('What you do') && e.text.includes('• Report a bug. Tell us.\n') && e.text.includes('2. Confirm. Use a code.') && !e.text.includes('*'));
});

test('XMAS-001: a first name typed in small letters or capitals is tidied in the greeting, nothing else is', () => {
  for (const [typed, shown] of [['maria', 'Maria'], ['MARIA', 'Maria'], ['ana-lucía', 'Ana-Lucía'], ['McKay', 'McKay'], ['JP', 'JP'], ['Q', 'Q'], ['DeShawn', 'DeShawn']]) {
    assert.ok(renderInviteEmail(typed, `${SITE}/join?invite=x`, { v2: true, siteUrl: SITE }).text.includes(`Hi ${shown},`), typed);
  }
});

test('EM-SIG-002: With Kindness, then a blank line; the photo beside the signature; everything under the name, with no line between', () => {
  const s = signatureArea({ reason: 'x' }).signatureHtml;
  const at = ['Community.</em>', '>With Kindness,</td>', 'class="sig-photo"', 'class="sig-sig"', '>indie film collective</p>', 'class="sig-rows"', '>Follow my work</p>', 'class="sig-soctbl"'].map((t) => s.indexOf(t));
  assert.ok(at.every((n, i) => n > 0 && (i === 0 || n > at[i - 1])), String(at));
  assert.match(s, /class="sig-kind" style="padding:0 0 26px;/);
  assert.match(s, /<td class="sig-photo-td" width="89\.5" valign="top"/);
  assert.doesNotMatch(s, /#e6e6e6/, 'the white line is gone');
  for (const [lang, words] of [['es', 'Con amabilidad,'], ['fr', 'Avec bienveillance,'], ['pt', 'Com gentileza,']]) assert.ok(signatureArea({ lang, reason: 'x' }).signatureHtml.includes(`>${words}</td>`), lang);
});

test('XMAS-002: the invitation writes the name in lowercase: its footer line and the gift logo (owner, Dec 23, 2026)', () => {
  const e = renderInviteEmail('Gia', `${SITE}/join?invite=x`, { v2: true, siteUrl: SITE, at: '2026-12-25T14:00:00Z' });
  assert.ok(e.html.includes('you signed up on the indie film collective’s site.'));
  assert.ok(e.text.includes('you signed up on the indie film collective’s site.'));
  assert.ok(e.html.includes('alt="The indie film collective logo tied with a red bow'));
});
