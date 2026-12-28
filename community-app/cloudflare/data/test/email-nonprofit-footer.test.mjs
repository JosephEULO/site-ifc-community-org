// The organisation's status in every community email's footer (owner, Dec 20, 2026), word for word as the website's
// footer says it: "Incorporated nonprofit · Federal 501(c)(3) recognition pending", under the name, in html and text, in
// each language, on no switch. Never "tax-deductible". Pure renders: no Worker, no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { brandedEmail, NONPROFIT_LINE, nonprofitLine } from '../src/emailLayout.js';
import { renderInviteEmail } from '../src/modules/senders.js';

const EN = 'Incorporated nonprofit · Federal 501(c)(3) recognition pending';

test('the line is the website footer’s exact wording, with translations, and never says tax-deductible', () => {
  assert.equal(NONPROFIT_LINE.en, EN);
  for (const l of ['es', 'fr', 'pt']) assert.match(NONPROFIT_LINE[l], /501\(c\)\(3\)/, l);
  for (const v of Object.values(NONPROFIT_LINE)) assert.doesNotMatch(v, /deductib|deducib|déductib|dedutív/i);
  assert.equal(nonprofitLine('xx'), EN, 'unknown language falls back to English');
});

test('the branded layout: under the company name in the footer, above the address, html and text, in each language', () => {
  // Since EM-SIG-001 the footer is the sign-up email's: "indie film collective inc.", the nonprofit line, then the address.
  for (const lang of ['en', 'es', 'fr', 'pt']) {
    const e = brandedEmail({ lang, siteUrl: 'https://example.test', subject: 'Hi', blocks: [{ p: 'Hello' }], footer: { unsubscribeUrl: 'https://example.test/u' } });
    const co = e.html.indexOf('>indie film collective inc.</span>');
    const at = e.html.indexOf(`<p class="f-np" style="margin:0;color:#8e8e94">${NONPROFIT_LINE[lang]}</p>`);
    assert.ok(co > e.html.indexOf('Hello') && at > co, `${lang}: in the footer, after the body, under the name`);
    assert.ok(e.html.indexOf('668 N. Broad St, Studio A-7, Elizabeth, NJ 07208', at) > at, `${lang}: above the address`);
    assert.ok(e.text.includes(`indie film collective inc.\n${NONPROFIT_LINE[lang]}\n668 N. Broad St`), `${lang}: text`);
  }
});

test('the invite email: the branded and the plain version both carry it', () => {
  for (const v2 of [true, false]) {
    const e = renderInviteEmail('Alex', 'https://example.test/join?invite=x', { v2, siteUrl: 'https://example.test' });
    assert.ok(e.html.includes(EN), `v2=${v2} html`);
    assert.ok(e.text.includes(`indie film collective inc.\n${EN}`), `v2=${v2} text`);
  }
});
