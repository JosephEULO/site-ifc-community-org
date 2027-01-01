// LANG-015 and LANG-016: the eleven languages added on Dec 23, 2026, and Persian, in everything the data service sends (src/words/). Every phrase is
// there with its placeholders; every kind of email, push and call notice comes out whole, with nothing left in English;
// Arabic and Persian are right to left; and a phrase or a whole language that is missing falls back to English instead of breaking.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PHRASES, PHRASE_ARGS, ORIGINAL_LANGS, NEW_LANGS, SITE_LANGS, NEW_LOCALES, siteLang, sayIn, withNewLanguages } from '../src/words/index.js';
import { forScript } from '../src/words/script.js';
import { renderEmail, renderNewsletter, emailWords, newsletterWords, CLOUDFLARE_INVITE } from '../src/modules/senders.js';
import { renderConfirmEmail, CONFIRM_WORDS } from '../src/modules/outreach.js';
import { brandedEmail, layoutWords, nonprofitLine } from '../src/emailLayout.js';
import { SIG_WORDS, signatureAreaBlock } from '../src/emailSignatureArea.js';
import { PUSH_TEXT, PUSH_SIZES, pushText } from '../src/push.js';
import { CALL_WORDS } from '../src/callPush.js';
import { NOTICE_WORDS } from '../src/modules/noticeEmailWords.js';
import { renderNoticeEmail } from '../src/modules/noticeEmails.js';

const LANGS = ['zh', 'ja', 'ko', 'hi', 'it', 'de', 'tl', 'ar', 'fa', 'ru', 'vi', 'th'];
const RTL = ['ar', 'fa'];
const HTML_LANG = { zh: 'zh-Hans', tl: 'fil' };
const SCRIPT = { zh: /\p{Script=Han}/u, ja: /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u, ko: /\p{Script=Hangul}/u, hi: /\p{Script=Devanagari}/u, ar: /\p{Script=Arabic}/u, fa: /\p{Script=Arabic}/u, ru: /\p{Script=Cyrillic}/u, th: /\p{Script=Thai}/u };

// The English phrases, read from the code itself, so a phrase added there is asked of every language here.
const ENGLISH = { mail: emailWords('en'), invite: CLOUDFLARE_INVITE.en, news: newsletterWords('en').text, confirm: CONFIRM_WORDS.en, layout: layoutWords('en'), sig: SIG_WORDS.en, push: PUSH_TEXT.en, call: CALL_WORDS.en };
/** Names and settings, the same in every language: not phrases. */
const NOT_PHRASES = /^mail\.(locale|signOff|membershipSignOff|teamSignOff|tierNames\..*|invite\.defaultInviter)$|\.logoAlt$/;
const argsOf = (key) => PHRASE_ARGS[key] ?? (/^(push|call)\./.test(key) ? ['who'] : null);
const english = {};
const functionsWithoutArgs = [];
(function walk(o, path) {
  for (const [name, v] of Object.entries(o)) {
    const key = path ? `${path}.${name}` : name;
    if (NOT_PHRASES.test(key)) continue;
    if (v && typeof v === 'object') walk(v, key);
    else if (typeof v !== 'function') english[key] = v;
    else {
      const args = argsOf(key);
      if (!args) { functionsWithoutArgs.push(key); continue; }
      english[key] = v(...args.map((a) => `{{${a}}}`));
      args.forEach((a, i) => {
        const shorter = v(...args.map((b, j) => (i === j ? '' : `{{${b}}}`)));
        // A web address and a tier are always there; anything else the English words around needs its own wording.
        if (a !== 'url' && a !== 'tier' && shorter !== english[key].replace(`{{${a}}}`, '')) english[`${key}__no_${a}`] = shorter;
      });
    }
  }
})(ENGLISH, '');
// The member notice emails say more than one person's news in their own words, and count people and news by hand.
const N = NOTICE_WORDS.en;
const counted = (s, n) => s.replace(String(n), '{{n}}');
for (const group of ['heading', 'body', 'button']) for (const [kind, words] of Object.entries(N[group])) english[`notice.${group}.${kind}`] = words;
for (const [key, say] of [...Object.entries(N.line).map(([kind, f]) => [`line.${kind}`, f]), ['reachedOut', N.reachedOut], ['likedYours', N.likedYours]]) {
  english[`notice.${key}`] = say('{{who}}', false);
  if (!['line.message', 'line.connection_request'].includes(key)) english[`notice.${key}__many`] = say('{{who}}', true);
}
Object.assign(english, { 'notice.two': N.names(['{{a}}', '{{b}}']), 'notice.others': counted(N.names(['{{a}}', 'x', 'y', 'z']), 3), 'notice.kicker': N.kicker, 'notice.glad': N.glad, 'notice.footer': N.footer,
  'notice.yourPost': N.yourPost('{{t}}'), 'notice.yourComment': N.yourComment('{{t}}'), 'notice.moreOne': N.more(1), 'notice.more': counted(N.more(3), 3) });
Object.assign(english, { 'extra.nonprofit': nonprofitLine('en'), 'extra.someone': 'Someone', 'extra.aiTag': ' (AI)' });

const holes = (s) => (s.match(/\{\{\w+\}\}/g) ?? []).sort().join(' ');
const count = (s, re) => (s.match(re) ?? []).length;
const wordsIn = (s) => count(s.replace(/\{\{\w+\}\}/g, ' '), /[A-Za-z’']{2,}/g);

test('sixteen languages, and any other code is English', () => {
  assert.deepEqual([...NEW_LANGS].sort(), [...LANGS].sort());
  assert.deepEqual([...SITE_LANGS].sort(), [...ORIGINAL_LANGS, ...LANGS].sort());
  for (const [asked, got] of [['zh-Hans', 'zh'], ['zh_CN', 'zh'], ['fil', 'tl'], ['fil-PH', 'tl'], ['AR', 'ar'], ['fa-IR', 'fa'], ['pt_BR', 'pt'], ['nl', 'en'], ['', 'en'], [null, 'en'], ['constructor', 'en']]) assert.equal(siteLang(asked), got, String(asked));
  assert.deepEqual(Object.keys(NEW_LOCALES).sort(), [...LANGS].sort());
});

test('every phrase that takes arguments says which (words/index.js PHRASE_ARGS)', () => {
  assert.deepEqual(functionsWithoutArgs, []);
  assert.deepEqual(Object.keys(PHRASE_ARGS).filter((k) => !(k in english)), []);
});

for (const lang of LANGS) {
  test(`${lang}: every phrase, with its placeholders, spaces, lines and gold word`, () => {
    const mine = PHRASES[lang];
    assert.deepEqual(Object.keys(english).filter((k) => !(k in mine)), [], 'missing');
    assert.deepEqual(Object.keys(mine).filter((k) => !(k in english)), [], 'not a phrase in the English');
    for (const [key, en] of Object.entries(english)) {
      const t = mine[key];
      assert.equal(holes(t), holes(en), `${key}: placeholders`);
      assert.equal(count(t, /\n/g), count(en, /\n/g), `${key}: lines`);
      assert.equal(count(t, /\*[^*\n]+\*/g), count(en, /\*[^*\n]+\*/g), `${key}: the gold word`);
      assert.equal(count(t, /\*/g), count(en, /\*/g), `${key}: stars`);
      assert.equal(/^\s/.test(t), /^\s/.test(en), `${key}: starts with a space`);
      if (/\s$/.test(en)) assert.match(t, /[\s：]$/, `${key}: ends with a space`);
      if (wordsIn(en) >= 3) {
        assert.notEqual(t, en, `${key}: still English`);
        if (SCRIPT[lang]) assert.match(t, SCRIPT[lang], `${key}: not in its own letters`);
      }
    }
  });
}

// Runs of three or more English words around the placeholders: none may show in another language's email.
const NAMES = /Indie Film (Collective|Lab)|Joseph Eulo/g;
const ENGLISH_RUNS = [...new Set(Object.values(english).flatMap((s) => s.replace(/\*/g, '').split(/\{\{\w+\}\}|\n/)).map((s) => s.trim()).filter((s) => wordsIn(s.replace(NAMES, '')) >= 3))];
function whole(text, what) {
  assert.ok(typeof text === 'string' && text.trim() !== '', `${what}: empty`);
  const said = text.replace(/<style>[\s\S]*?<\/style>/g, '');
  assert.equal(/\{\{|\}\}|undefined|\bnull\b|NaN|Invalid Date|\[object/.exec(said)?.[0], undefined, what);
  const plain = said.replace(/&#39;/g, "'").replace(/&amp;/g, '&');
  for (const run of ENGLISH_RUNS) assert.ok(!plain.includes(run), `${what}: English left over: ${run}`);
}
const KINDS = ['lab_received', 'lab_info_requested', 'lab_approved', 'lab_declined', 'trial_ending', 'payment_failed', 'hibernation_warning', 'member_hibernated', 'member_suspended', 'member_deleted',
  'member_invite', 'bug_report', 'support_person', 'health_alert', 'weekly_digest', 'guide_welcome', 'guide_checkin', 'guide_note'];
const ON = '2026-11-21T00:00:00Z'; // Friday, November 20, 7:00 PM in New York
const SITE = 'https://community.example';
const FULL = { firstName: 'Ana', tier: 'filmmaker', trialEnd: ON, graceUntil: ON, until: ON, on: ON, days: 7, reason: 'threats', appealUrl: `${SITE}/appeal?token=abc`, message: 'Q1', inviterName: 'Joe', reporterName: 'Rae', whereSeen: 'Feed', what: 'W1',
  memberName: 'Mo', subject: 'Dues', alerts: ['a1'], unsubscribeUrl: `${SITE}/unsubscribe?token=t`, weekOf: '2026-11-16', posts: [{ id: '1', excerpt: 'P1' }], events: [{ id: '2', title: 'E1', startsAt: ON, location: 'Hall', online: true }],
  newMembers: [{ name: 'Li', handle: 'li' }], featuredFilm: { id: '9', title: 'F1', by: 'Q' } };
const DATA = [FULL, {}, { ...FULL, again: true, wasApproved: true, signInWith: 'email_code', guideAiTag: false, reporterName: '', memberName: '' }, { firstName: 'there', whereSeen: 'Feed', subject: 'Dues' }, { ...FULL, whereSeen: '', subject: '', tier: '' }];
const hrefs = (html) => [...html.matchAll(/<a [^>]*href="([^"]*)"/g)].map((m) => m[1]);

for (const lang of LANGS) {
  test(`${lang}: every email renders whole, in both layouts`, () => {
    const tag = HTML_LANG[lang] ?? lang;
    const page = `<html lang="${tag}"${RTL.includes(lang) ? ' dir="rtl"' : ''}>`;
    const direction = (html, what) => {
      if (!RTL.includes(lang)) return assert.doesNotMatch(html, /dir="/, what);
      assert.match(html, /dir="rtl"/, what);
      assert.match(html, /<table dir="ltr"[^>]*>(?=[\s\S]{0,200}Lights\. Camera\.|<tr><td[^>]*>\s*<p class="sig-lcc")/, `${what}: the signature block stays left to right`);
      return undefined;
    };
    for (const v2 of [false, true]) {
      for (const kind of KINDS) {
        DATA.forEach((d, i) => {
          const what = `${lang} ${kind} data ${i} ${v2 ? 'branded' : 'plain'}`;
          const e = renderEmail(kind, { ...d, lang }, { siteUrl: SITE, v2 });
          for (const part of ['subject', 'text', 'html']) whole(e[part], `${what} ${part}`);
          assert.doesNotMatch(e.text, /\bthere\b/, what);
          direction(e.html, what);
          assert.ok(v2 ? e.html.includes(page) : e.html.startsWith(`<div lang="${tag}"${RTL.includes(lang) ? ' dir="rtl"' : ''} `), what);
          // Every link is an address and nothing more: no full stop or next word caught in it.
          for (const h of hrefs(e.html)) assert.match(h, /^(https:\/\/[A-Za-z0-9./?=&;#_%:+-]*[A-Za-z0-9/]|mailto:\S+)$/, `${what}: ${h}`);
          for (const m of e.text.matchAll(/https:\/\/\S+/g)) assert.match(m[0], /^[\x21-\x7e]+$/, `${what}: ${m[0]}`);
          if (e.listUnsubscribe) assert.ok(e.html.includes('/unsubscribe') || e.html.includes('/settings'), what);
        });
      }
      const w = newsletterWords(lang);
      assert.equal(w.lang, lang);
      assert.equal(w.locale, NEW_LOCALES[lang]);
      for (const kind of ['member', 'visitor']) {
        for (const isTest of [true, false]) {
          const n = renderNewsletter({ v2, kind, isTest, intro: true, subject: 'S1', body: 'B1', unsubscribeUrl: `${SITE}/u?token=1`, siteUrl: SITE, text: w.text, locale: w.locale, lang: w.lang,
            cards: [{ kind: 'post', title: 'P', by: 'Al', date: ON, link: '/posts/1' }, { kind: 'event', title: 'E', date: ON, where: 'Hall', link: '/events/1' }] });
          for (const part of ['subject', 'text', 'html']) whole(n[part], `${lang} newsletter ${kind} ${part}`);
          assert.ok(n.html.includes(page));
          direction(n.html, `${lang} newsletter`);
        }
      }
    }
    const c = renderConfirmEmail(`${SITE}/newsletter/confirm?token=1`, CONFIRM_WORDS[lang], lang, {});
    for (const part of ['subject', 'text', 'html']) whole(c[part], `${lang} confirm ${part}`);
    assert.ok(c.html.includes(page));
    direction(c.html, `${lang} confirm`);
  });

  test(`${lang}: the emails to a member who was away, one kind and several, in both looks`, () => {
    const w = NOTICE_WORDS[lang];
    const people = ['Sam', 'Lee', 'Zed', 'Kim'].map((name) => ({ id: name, name }));
    const group = (kind, n = 1) => ({ kind, path: '/posts/p1', excerpt: 'My cut', people: people.slice(0, n) });
    const kinds = Object.keys(N.line);
    const news = [...kinds.flatMap((kind) => [1, 2, 4].map((n) => [group(kind, n)])), [group('reaction'), group('comment_like', 2)], kinds.map((k) => group(k)), [...kinds, ...kinds].map((k) => group(k, 4))];
    for (const v2 of [false, true]) {
      for (const [i, groups] of news.entries()) {
        for (const firstName of ['Maya', '']) {
          const what = `${lang} notice ${i} ${v2 ? 'branded' : 'plain'}`;
          const e = renderNoticeEmail({ lang, firstName, groups, unsubscribeUrl: `${SITE}/unsubscribe/notices?token=t` }, { siteUrl: SITE, v2 });
          for (const part of ['subject', 'text', 'html']) whole(e[part], `${what} ${part}`);
          assert.ok(e.subject.includes('Sam') && !e.subject.includes('*'), what);
          if (v2) assert.ok(e.html.includes(`<html lang="${HTML_LANG[lang] ?? lang}"${RTL.includes(lang) ? ' dir="rtl"' : ''}>`), what);
          else assert.ok(e.html.startsWith(`<div lang="${HTML_LANG[lang] ?? lang}"${RTL.includes(lang) ? ' dir="rtl"' : ''} `), what);
        }
      }
    }
    assert.ok(w.names(['Sam', 'Lee']).includes('Lee') && w.names(['Sam', 'Lee', 'Zed']).includes('2'));
    assert.ok(w.more(4).includes('4') && w.more(1) && !w.more(1).includes('{'));
  });

  test(`${lang}: every push and call notice`, () => {
    for (const kind of [...Object.keys(PUSH_TEXT.en), 'something_new']) {
      for (const actor of [null, { display_name: 'Zed', is_ai: 0 }, { display_name: 'Zed', is_ai: 1 }]) {
        const t = pushText(kind, actor, lang);
        whole(t, `${lang} push ${kind}`);
        assert.ok([...t].length <= 120);
        if (actor && PUSH_TEXT.en[kind]?.('Zed').includes('Zed')) assert.ok(t.includes(actor.is_ai ? `Zed${PHRASES[lang]['extra.aiTag']}` : 'Zed'), `${lang} ${kind}: who it was`);
      }
    }
    for (const what of ['ring', 'missed']) { whole(CALL_WORDS[lang][what]('Zed'), what); assert.ok(CALL_WORDS[lang][what]('Zed').includes('Zed')); }
  });

  test(`${lang}: dates are this calendar's, with the figures 0 to 9`, () => {
    const { html, text } = brandedEmail({ lang, siteUrl: SITE, subject: 'S', blocks: [{ cards: { items: [{ kind: 'event', title: 'E', date: ON, href: SITE }] } }] });
    assert.match(html, />20<\/td>/, 'the day is a figure alone');
    assert.match(html, />2026<\/td>/);
    assert.match(text, /(7:00|19:00)/);
    assert.match(html, /· [^<]*(7:00|19:00)/, 'the hour under the tile says the minutes');
  });
}

for (const rtl of RTL) test(`${rtl}: the layout is turned round, and everything people wrote is left alone`, () => {
  const mail = (lang) => brandedEmail({ lang, siteUrl: SITE, subject: 'S', heading: 'A *b*', blocks: [{ quote: 'padding-left:5px style="x" <table align="left">' }, { members: { items: [{ name: 'Zed' }] } }] }).html;
  assert.match(mail('en'), /border-left:3px solid/);
  assert.match(mail(rtl), /border-right:3px solid #fcc01a;padding:4px 14px 4px 0/);
  assert.match(mail(rtl), /padding:10px 0 10px 12px/);
  assert.ok(mail(rtl).includes('padding-left:5px style=&quot;x&quot; &lt;table align=&quot;left&quot;&gt;'));
  assert.doesNotMatch(mail(rtl).split('sig-lcc')[0], /letter-spacing:[1-9.]/, 'spaced letters would break the joins');
  assert.ok(mail(rtl).includes('<p class="f-addr" dir="ltr"'), 'the address reads left to right');
});

test('the four original languages pass through untouched', () => {
  const original = { en: { a: 'x' }, es: { a: 'y' }, fr: { a: 'z' }, pt: { a: 'w' } };
  const all = withNewLanguages(original, 'nothing');
  for (const l of ORIGINAL_LANGS) {
    assert.equal(all[l], original[l]);
    const html = '<table style="padding:1px 2px 3px 4px;letter-spacing:2px;line-height:1.1">';
    assert.equal(forScript(html, l), html);
    assert.doesNotMatch(renderEmail('weekly_digest', { ...FULL, lang: l }, { siteUrl: SITE, v2: true }).html + signatureAreaBlock({ lang: l }).html, / dir=/);
  }
});

test('a missing phrase is English, a missing wording never breaks, and an address never runs into the next word', () => {
  const en = { hi: (name) => `Hi ${name || 'there'},`, bug: { reported: (r, where) => `${r || 'A member'} reported a problem${where ? ` (where: ${where})` : ''}:` }, footer: 'F', guide: { community: (url) => `The community: ${url}` } };
  const none = sayIn({}, 'mail', en);
  assert.equal(none.hi('Ana'), 'Hi Ana,');
  assert.equal(none.footer, 'F');
  assert.equal(none.bug.reported(null, null), 'A member reported a problem:');
  const some = sayIn({ 'mail.bug.reported': '{{reporter}} 报告（{{where}}）：', 'mail.bug.reported__no_reporter': '成员报告（{{where}}）：', 'mail.bug.reported__no_where': '{{reporter}} 报告：', 'mail.guide.community': '前往{{url}}查看' }, 'mail', en);
  assert.equal(some.bug.reported('$& {{where}}', 'X'), '$& {{where}} 报告（X）：', 'a name is only ever a name');
  assert.equal(some.bug.reported(null, 'X'), '成员报告（X）：');
  assert.equal(some.bug.reported(null, null), '成员报告：', 'both missing at once');
  assert.equal(some.guide.community('https://a.example/b'), '前往https://a.example/b 查看');
  assert.equal(some.hi(''), 'Hi there,');
});

test('the push statement and its words stay well inside D1’s limits (100 KB a statement, 2 MB a value)', () => {
  assert.ok(PUSH_SIZES.sql() < 10_000, `${PUSH_SIZES.sql()} characters of SQL`);
  assert.ok(PUSH_SIZES.words() < 60_000, `${PUSH_SIZES.words()} bytes of words`);
});
