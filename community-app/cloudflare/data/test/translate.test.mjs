// Languages and automatic translation (data-worker/src/modules/translate.js), checked against
// 20261117600000_languages.sql and the translate Edge Function. Workers AI is answered by a stand-in
// (Miniflare's outboundService), so no test reaches the internet.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { TRANSLATABLE_LANGUAGES, estimateTokens, inPieces, splitForTranslation, translateText } from '../src/modules/translate.js';

const LOUNGE = '22222222-0000-4000-8000-000000000001';
const PRIV = '22222222-0000-4000-8000-000000000002';

let w;
let n = 0;
const aiCalls = [];
let aiAnswer = (text) => ({ body: { result: { translated_text: `[es] ${text}` }, success: true } });
const outbound = async (req) => {
  const url = new URL(req.url);
  const body = await req.json().catch(() => null);
  aiCalls.push({ host: url.hostname, path: url.pathname, auth: req.headers.get('authorization'), body });
  const a = aiAnswer(body?.text ?? '', body);
  return new Response(JSON.stringify(a.body), { status: a.status ?? 200, headers: { 'Content-Type': 'application/json' } });
};

async function person({ name = 'Test Person', handle, role = 'member' } = {}) {
  const id = crypto.randomUUID();
  const token = 'tr' + String(++n).padStart(4, '0') + 'q'.repeat(40);
  handle ??= 'tp' + n;
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role) values (?1, ?2, ?3, ?4, ?5)').bind(id, `${handle}@example.test`, name, handle, role),
    w.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return { id, token, handle };
}
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const get = (who, path) => w.call(path, { token: who?.token });
const errors = (r) => r.body?.errors;
const one = (sql, ...b) => w.db.prepare(sql).bind(...b).first();

let admin; let ana; let ben;
const posts = {};

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789', CLOUDFLARE_ACCOUNT_ID: 'acct-1', CLOUDFLARE_AI_TOKEN: 'ai-token' }, outbound });
  admin = await person({ name: 'Joey Admin', handle: 'joeyadmin', role: 'super_admin' });
  ana = await person({ name: 'Ana Reyes', handle: 'anareyes' });
  ben = await person({ name: 'Ben Ito', handle: 'benito' });
  await w.db.batch([
    w.db.prepare("insert into spaces (id, slug, name, visibility, kind) values (?1, 'lounge', 'The Lounge', 'public', 'lounge')").bind(LOUNGE),
    w.db.prepare("insert into spaces (id, slug, name, visibility, kind) values (?1, 'secret', 'Secret Room', 'private', 'group')").bind(PRIV),
    w.db.prepare('insert into space_members (space_id, profile_id) values (?1, ?2)').bind(PRIV, ana.id),
  ]);
  const add = async (key, author, body, { space = null, visibility = 'public', lang = null } = {}) => {
    posts[key] = crypto.randomUUID();
    await w.db.prepare('insert into posts (id, author_id, space_id, visibility, body, lang) values (?1, ?2, ?3, ?4, ?5, ?6)').bind(posts[key], author, space, visibility, body, lang).run();
  };
  await add('english', ana.id, 'Thanks Ben Ito, the shoot was great and @benito was there. https://example.com/x', { lang: 'en' });
  await add('spanish', ben.id, 'Hola, busco alguien para el rodaje de mi cortometraje.', { lang: 'es' });
  await add('short', ben.id, 'ok!');
  await add('secret', ana.id, 'The secret plan for the shoot is here and it is good.', { space: PRIV, visibility: 'space', lang: 'en' });
});
after(() => w?.mf.dispose());

const item = (key, kind = 'post', field = 'body') => ({ kind, id: posts[key] ?? key, field });

test('the site’s languages: English only while the module is off; the Super Admin changes them (language_config, set_language_settings)', async () => {
  assert.deepEqual((await get(null, '/languages/config')).body, { module: true, languages: ['en', 'es', 'fr', 'pt'], autoTranslate: true, translateOn: true });
  await w.db.prepare("insert or replace into community_modules (id, enabled) values ('languages', 0)").run();
  assert.deepEqual((await get(ana, '/languages/config')).body, { module: false, languages: ['en'], autoTranslate: true, translateOn: false });
  await w.db.prepare("update community_modules set enabled = 1 where id = 'languages'").run();

  assert.deepEqual(errors(await post(ana, '/languages/settings', { enabled: ['es'], translate: true })), ['Only the Super Admin can change the site\'s languages.']);
  assert.deepEqual(errors(await post(admin, '/languages/settings', { enabled: ['es'], translate: true, tokenCap: 400000 })),
    ['The daily limit can be 0 to 320,000 tokens, Workers AI\'s free amount.']);
  assert.deepEqual(errors(await post(admin, '/languages/settings', { enabled: ['es'], translate: true, memberTokenCap: -1 })), ['Each member\'s daily limit can be 0 to 320,000 tokens.']);
  const r = await post(admin, '/languages/settings', { enabled: ['fr', 'es', 'xx-bad', 'es'], translate: false });
  assert.deepEqual(r.body, { module: true, languages: ['en', 'es', 'fr'], autoTranslate: false, translateOn: false }, 'English always, sorted, one each, codes only');
  const audit = await one("select summary, area, before, after from audit_log where actor_id = ?1 order by id desc limit 1", admin.id);
  assert.deepEqual([audit.area, audit.summary], ['module', 'Changed the site\'s languages']);
  assert.deepEqual(JSON.parse(audit.before), { languages: ['en', 'es', 'fr', 'pt'], autoTranslate: true, dailyTokenCap: 300000, memberDailyTokenCap: 20000 });
  assert.deepEqual(JSON.parse(audit.after), { languages: ['en', 'es', 'fr'], autoTranslate: false, dailyTokenCap: 300000, memberDailyTokenCap: 20000 });
  await post(admin, '/languages/settings', { enabled: ['es', 'fr', 'pt'], translate: true, tokenCap: 300000, memberTokenCap: 20000 });
});

test('each member’s language (my_language, set_my_language)', async () => {
  assert.equal((await get(null, '/languages/mine')).body, null);
  assert.deepEqual((await get(ana, '/languages/mine')).body, { language: null, autoTranslate: true });
  assert.deepEqual(errors(await post(null, '/languages/mine', { lang: 'es' })), ['Sign in to save your language.']);
  assert.deepEqual(errors(await post(ana, '/languages/mine', { lang: 'de' })), ['That language isn\'t offered on the site.']);
  assert.deepEqual((await post(ana, '/languages/mine', { lang: 'es', auto: false })).body, { language: 'es', autoTranslate: false });
  assert.deepEqual((await post(ana, '/languages/mine', { lang: null })).body, { language: null, autoTranslate: false }, 'auto left out keeps it');
  await post(ana, '/languages/mine', { lang: null, auto: true });
});

test('a member’s translation is made once, keeps names, mentions and links, and is saved (translate)', async () => {
  aiCalls.length = 0;
  const r = await post(ana, '/translate', { to: 'es', items: [item('english')] });
  assert.equal(r.status, 200);
  const [a] = r.body.items;
  assert.equal(a.status, 'ok');
  assert.equal(a.from, 'en');
  assert.match(a.text, /@benito/);
  assert.match(a.text, /https:\/\/example\.com\/x/);
  assert.ok(aiCalls.length >= 1);
  assert.equal(aiCalls[0].host, 'api.cloudflare.com');
  assert.equal(aiCalls[0].path, '/client/v4/accounts/acct-1/ai/run/@cf/meta/m2m100-1.2b');
  assert.equal(aiCalls[0].auth, 'Bearer ai-token');
  assert.equal(aiCalls[0].body.source_lang, 'en');
  assert.equal(aiCalls[0].body.target_lang, 'es');
  for (const c of aiCalls) {
    assert.doesNotMatch(c.body.text, /Ben Ito|@benito|example\.com/, 'names, mentions and links are never sent');
  }
  const saved = await one("select body, source_lang from content_translations where kind = 'post' and item_id = ?1 and lang = 'es'", posts.english);
  assert.equal(saved.body, a.text);
  assert.equal(saved.source_lang, 'en');
  const usage = await one('select tokens, translations from translation_usage');
  assert.equal(usage.translations, 1);
  assert.ok(usage.tokens > 0);
  // Asked again: the saved copy, nothing sent.
  const calls = aiCalls.length;
  assert.deepEqual((await post(ben, '/translate', { to: 'es', items: [item('english')] })).body.items[0], { ...item('english'), status: 'ok', text: a.text, from: 'en' });
  assert.equal(aiCalls.length, calls);
});

test('what can’t or needn’t be translated: same, unknown, missing, off, and the visitor’s saved copies (translate)', async () => {
  const r = await post(ben, '/translate', { to: 'es', items: [item('spanish'), item('short'), item('secret'), item('00000000-0000-4000-8000-000000000000')] });
  assert.deepEqual(r.body.items.map((x) => x.status), ['same', 'unknown', 'missing', 'missing']);
  assert.equal(r.body.items[0].from, 'es');
  assert.equal((await post(ana, '/translate', { to: 'nl', items: [item('english')] })).status, 400);
  // One of the newer languages (LANG-015), not switched on: off, like any language the site doesn't offer.
  assert.deepEqual((await post(ana, '/translate', { to: 'de', items: [item('english')] })).body.items.map((x) => x.status), ['off']);
  assert.deepEqual((await post(ana, '/translate', { to: 'es', items: [] })).body, { error: 'Send a language and 1 to 20 items.' });
  assert.deepEqual((await post(ana, '/translate', { to: 'es', items: [{ kind: 'post', id: posts.english, field: 'title' }] })).body, { error: 'One of the items can’t be translated.' });
  // A language the site doesn't offer (Portuguese switched off) answers off.
  await post(admin, '/languages/settings', { enabled: ['es'], translate: true });
  assert.deepEqual((await post(ana, '/translate', { to: 'pt', items: [item('spanish')] })).body.items.map((x) => x.status), ['off']);
  await post(admin, '/languages/settings', { enabled: ['es', 'fr', 'pt'], translate: true });
  // A visitor: saved copies of what they may read, nothing translated for them.
  const calls = aiCalls.length;
  const v = await post(null, '/translate', { to: 'es', items: [item('english'), item('spanish')] });
  assert.deepEqual(v.body.items.map((x) => x.status), ['ok', 'unavailable']);
  assert.equal(v.body.items[0].from, 'en');
  assert.equal(aiCalls.length, calls);
  await w.db.prepare("insert into content_translations (kind, item_id, field, lang, source_lang, body) values ('post', ?1, 'body', 'es', 'en', 'secreto')").bind(posts.secret).run();
  assert.deepEqual((await post(null, '/translate', { to: 'es', items: [item('secret')] })).body.items.map((x) => x.status), ['unavailable'], 'a saved copy of something they can\'t read stays hidden');
});

test('the sixteen languages: all can be switched on, and until one is, nothing is translated into it or out of it (LANG-015)', async () => {
  const all = ['ar', 'de', 'en', 'es', 'fa', 'fr', 'hi', 'it', 'ja', 'ko', 'pt', 'ru', 'th', 'tl', 'vi', 'zh'];
  assert.deepEqual([...TRANSLATABLE_LANGUAGES].sort(), all);
  const chinese = crypto.randomUUID();
  await w.db.prepare("insert into posts (id, author_id, visibility, body, lang) values (?1, ?2, 'public', '谢谢@benito的帮助，新的剪辑在这里：https://example.com/film，欢迎提意见。', 'zh')").bind(chinese, ben.id).run();
  const ask = async (to) => (await post(ana, '/translate', { to, items: [{ kind: 'post', id: chinese, field: 'body' }] })).body.items[0];
  const before = await one('select translations, refused from translation_usage');
  const model = aiAnswer;
  aiAnswer = () => ({ body: { result: { translated_text: 'Hello.' }, success: true } });
  let calls = aiCalls.length;
  assert.deepEqual(await ask('en'), { kind: 'post', id: chinese, field: 'body', status: 'off', from: 'zh' });
  assert.equal(aiCalls.length, calls, 'nothing sent');

  const r = await post(admin, '/languages/settings', { enabled: all, translate: true });
  assert.deepEqual(r.body.languages, all);
  assert.deepEqual(JSON.parse((await one('select enabled_languages from language_settings')).enabled_languages), all);
  assert.deepEqual((await post(ana, '/languages/mine', { lang: 'th' })).body, { language: 'th', autoTranslate: true });
  await post(ana, '/languages/mine', { lang: null });
  const a = await ask('en');
  assert.deepEqual([a.status, a.from], ['ok', 'zh']);
  assert.equal(a.text, 'Hello. @benito Hello. https://example.com/film Hello.', 'with the spaces Chinese leaves out');
  const sent = aiCalls.slice(calls).map((c) => c.body);
  assert.deepEqual(sent.map((b) => b.text).sort(), ['谢谢', '的帮助，新的剪辑在这里：', '，欢迎提意见。'].sort());
  assert.ok(sent.every((b) => b.source_lang === 'zh' && b.target_lang === 'en'));
  // A code the model gets is the site's own, for every one.
  for (const to of all.filter((l) => l !== 'zh' && l !== 'en')) {
    calls = aiCalls.length;
    assert.equal((await ask(to)).status, 'ok', to);
    assert.ok(aiCalls.slice(calls).every((c) => c.body.target_lang === to), to);
  }
  // Leave things as they were for the tests below.
  aiAnswer = model;
  await w.db.batch([
    w.db.prepare('delete from posts where id = ?1').bind(chinese), w.db.prepare('delete from content_translations where item_id = ?1').bind(chinese),
    w.db.prepare('update translation_usage set translations = ?1, refused = ?2').bind(before.translations, before.refused), w.db.prepare('delete from translation_member_usage'),
  ]);
  await post(admin, '/languages/settings', { enabled: ['es', 'fr', 'pt'], translate: true });
});

test('long texts without spaces go in pieces cut at 。！？, ؟, । or Thai’s spaces; between the original four a part still goes whole (LANG-015)', async () => {
  const long = {
    zh: '我们下个月在上海拍一部短片，正在找美术指导。你有空吗？', ja: '来月、京都で短編映画を撮影します。手伝ってくれませんか？', ko: '다음 달에 단편 영화를 찍습니다. 도와주실 분 계신가요? ',
    hi: 'हम अगले महीने एक फ़िल्म शूट कर रहे हैं। क्या कोई मदद कर सकता है? ', ar: 'نصور فيلما قصيرا الشهر القادم. هل يمكن لأحد المساعدة؟ ', fa: 'ماه آینده یک فیلم کوتاه می‌سازیم. کسی می‌تواند کمک کند؟ ', ru: 'Мы снимаем короткометражку в марте. Кто может помочь? ',
    th: 'เดือนหน้าเราจะถ่ายหนังสั้นที่เชียงใหม่ กำลังหาคนช่วยครับ ',
  };
  for (const [lang, line] of Object.entries(long)) {
    const text = line.repeat(40).trim();
    const pieces = inPieces(text);
    assert.equal(pieces.join(''), text, `${lang}: nothing lost`);
    assert.ok(pieces.length > 1 && pieces.length <= 40, `${lang}: ${pieces.length} pieces`);
    assert.ok(pieces.every((p) => estimateTokens(p) <= 200), lang);
    if (lang !== 'th') assert.ok(pieces.every((p) => /[。？！.?؟।]\s*$/u.test(p)), `${lang}: cut after a sentence`);
    else assert.ok(pieces.slice(0, -1).every((p) => p.endsWith(' ')), 'th: cut at a space');
  }
  // No sentence end and no space at all: still cut, and never between a letter and its marks.
  assert.ok(inPieces('字'.repeat(900)).every((p) => p.length <= 200));
  assert.ok(inPieces('ที่'.repeat(400)).slice(1).every((p) => p.startsWith('ท')));
  const sent = [];
  const echo = async (t) => { sent.push(t); return 'Done.'; };
  assert.equal(await translateText('我们在上海拍短片。'.repeat(60), 'zh', 'en', echo), Array(sent.length).fill('Done.').join(' '), 'the spaces Chinese leaves out');
  sent.length = 0;
  const spanish = 'Buscamos a alguien para el rodaje. '.repeat(57).trim();
  await translateText(spanish, 'es', 'en', echo);
  assert.deepEqual(sent, [spanish], 'Spanish to English is sent as it always was');
  // Counting: about 3.5 letters to a token in Latin letters, as before; a whole token for each Chinese character.
  assert.deepEqual([estimateTokens('a'.repeat(350)), estimateTokens('字'.repeat(350)), estimateTokens('ก'.repeat(350))], [100, 350, 140]);
});

test('names stay as written in the newer languages too (LANG-015)', () => {
  const kept = (text, names, from) => splitForTranslation(text, names, from).filter((p) => !p.translate).map((p) => p.text);
  assert.deepEqual(kept('谢谢Maya的帮助，李小明也来了', ['Maya', '李小明'], 'zh'), ['Maya', '李小明']);
  assert.deepEqual(kept('maya-okafor님, @benito에게 물어보세요', [], 'ko'), ['@benito']);
  // German capitalises its nouns, so two capitals in a row aren't a name there; a known name still is.
  assert.deepEqual(kept('Wir suchen ein Berliner Filmteam mit Maya Okafor', ['Maya Okafor'], 'de'), ['Maya Okafor']);
  assert.deepEqual(kept('We met the Berliner Filmteam', [], 'en'), ['Berliner Filmteam']);
});

test('the free allowance: the reader’s share and the site’s day, failures counted, usage for the Super Admin (translation_take_budget, translation_failed, translation_usage_today)', async () => {
  assert.deepEqual(errors(await get(ana, '/languages/usage')), ['Only the Super Admin can see this.']);
  await w.db.prepare('update language_settings set member_daily_token_cap = 1').run();
  const refused = await post(ben, '/translate', { to: 'fr', items: [item('english')] });
  assert.deepEqual(refused.body.items.map((x) => x.status), ['unavailable']);
  assert.equal((await one('select refused from translation_usage')).refused, 1);
  await w.db.prepare('update language_settings set member_daily_token_cap = 20000, daily_token_cap = 1').run();
  assert.deepEqual((await post(ben, '/translate', { to: 'fr', items: [item('english')] })).body.items.map((x) => x.status), ['unavailable']);
  assert.equal((await one('select tokens from translation_member_usage where profile_id = ?1', ben.id)).tokens, 0, 'the member\'s share is given back');
  await w.db.prepare('update language_settings set daily_token_cap = 300000').run();
  aiAnswer = () => ({ status: 500, body: { success: false } });
  assert.deepEqual((await post(ben, '/translate', { to: 'fr', items: [item('english')] })).body.items.map((x) => x.status), ['unavailable']);
  const u = (await get(admin, '/languages/usage')).body;
  assert.equal(u.failures, 1);
  assert.equal(u.refused, 2);
  assert.equal(u.translations, 2);
  assert.equal(u.cap, 300000);
  assert.equal(u.memberCap, 20000);
  assert.equal(u.saved, 2);
});

test('with no Workers AI set up, a fresh translation answers unavailable (translate, workersAiTranslator)', async () => {
  const w2 = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' }, outbound });
  try {
    const id = crypto.randomUUID();
    const tok = 'noai' + 'z'.repeat(40);
    const p = crypto.randomUUID();
    await w2.db.batch([
      w2.db.prepare("insert into profiles (id, email, display_name, handle) values (?1, 'x@example.test', 'Xia Lo', 'xialo')").bind(id),
      w2.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(tok), id, new Date(Date.now() + 86400e3).toISOString()),
      w2.db.prepare("insert into posts (id, author_id, visibility, body, lang) values (?1, ?2, 'public', 'The film we shot was about the sea and it is done.', 'en')").bind(p, id),
    ]);
    const calls = aiCalls.length;
    const r = await w2.call('/translate', { method: 'POST', token: tok, body: { to: 'es', items: [{ kind: 'post', id: p, field: 'body' }] } });
    assert.deepEqual(r.body.items, [{ kind: 'post', id: p, field: 'body', status: 'unavailable', from: 'en' }]);
    assert.equal(aiCalls.length, calls);
  } finally { await w2.mf.dispose(); }
});
