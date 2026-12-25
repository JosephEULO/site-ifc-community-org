import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { checkWords, compareWords, pendingFrom, pluralForms } from '../../scripts/check-i18n.mjs';

/**
 * Every screen's words come from the translation files (pnpm check:i18n). New English typed straight into a screen,
 * or a key missing from a language, fails here, so CI catches it. New English still waiting for its
 * other eleven languages is listed in src/locales/pending.json (pnpm i18n:pending).
 */
describe('translations', () => {
  it('no screen has English typed straight in, and every language has every key', () => {
    const root = join(import.meta.dirname, '../..');
    let output = '';
    let failed = false;
    try {
      output = execFileSync(process.execPath, [join(root, 'scripts/check-i18n.mjs')], { cwd: root, encoding: 'utf8' });
    } catch (e) {
      failed = true;
      output = String((e as { stdout?: string }).stdout ?? e);
    }
    expect(failed ? output : '').toBe('');
    expect(output).toMatch(/0 hard-coded string\(s\), 0 translation file problem\(s\)/);
  }, 60_000);
});

/** The rules the check follows, on made-up words (LANG-015). */
describe('the languages check', () => {
  const en = { Post: { save: 'Save {{name}}', rules: 'Read the <a>rules</a>.', hint: 'Hi <name>', likes_one: '{{count}} like', likes_other: '{{count}} likes', opened_one: 'Once', opened_other: '{{count}} times' } };
  const ar = { code: 'ar', intl: 'ar-u-ca-gregory-nu-latn' };
  const ru = { code: 'ru', intl: 'ru-RU' };
  const fr = { code: 'fr', intl: 'fr-FR' };
  const es = { code: 'es', intl: 'es' };
  const ja = { code: 'ja', intl: 'ja-JP' };
  const spanish = { save: 'Guardar {{name}}', rules: 'Lee las <a>reglas</a>.', hint: 'Hola <nombre>', likes_one: '{{count}} me gusta', likes_other: '{{count}} me gusta', opened_one: 'Una vez', opened_other: '{{count}} veces' };
  const problems = (words: object, lang = es) => compareWords(en, { Post: { ...spanish, ...words } }, lang).problems;

  it('knows which plural forms each language uses for whole numbers', () => {
    const used = (intl: string) => [...pluralForms(intl)].filter(([, n]) => n.length).map(([f]) => f).sort();
    expect(used('ar')).toEqual(['few', 'many', 'one', 'other', 'two', 'zero']);
    expect(used('ru-RU')).toEqual(['few', 'many', 'one']);
    expect(used('es')).toEqual(['one', 'other']);
    expect(used('ja-JP')).toEqual(['other']);
    expect(pluralForms('fil-PH').get('one')!.slice(0, 5)).toEqual([0, 1, 2, 3, 5]);
  });

  it('passes complete words, and `many` may be left out where it starts at a million', () => {
    expect(compareWords(en, { Post: spanish }, es)).toEqual({ missing: [], problems: [], warnings: [] });
    expect(problems({ likes_many: '{{count}} de me gusta' })).toEqual([]);
  });

  it('finds a missing plural form, one the language never uses, and a key English doesn’t have', () => {
    expect(compareWords(en, { Post: spanish }, ru).missing).toEqual(['Post.likes_few', 'Post.likes_many', 'Post.opened_few', 'Post.opened_many'].sort());
    expect(compareWords(en, { Post: spanish }, ar).missing).toHaveLength(8);
    expect(problems({}, ja)).toEqual(['"Post.likes_one" is a plural form this language never uses', '"Post.opened_one" is a plural form this language never uses']);
    expect(problems({ extra: 'Más' })).toEqual(['"Post.extra" isn\'t in English']);
  });

  it('finds a placeholder or tag lost in one form only, an empty value and broken braces', () => {
    expect(problems({ likes_one: 'un me gusta' })).toEqual(['"Post.likes_one" leaves out {{count}}']);
    expect(problems({ opened_other: 'varias veces' })).toEqual(['"Post.opened_other" leaves out {{count}}']);
    expect(problems({ save: 'Guardar {{nombre}}' })).toEqual(['"Post.save" placeholders differ from English']);
    expect(problems({ save: 'Guardar {{name}' })).toEqual(['"Post.save" has a broken placeholder ({{ and }} must pair up)']);
    expect(problems({ save: ' ' })).toEqual(['"Post.save" is empty']);
    expect(problems({ rules: 'Lee las reglas.' })).toEqual(['"Post.rules" tags differ from English (<a> </a>)']);
    expect(problems({ rules: 'Lee las <a>reglas<a>.' })[0]).toMatch(/tags differ/);
    expect(problems({ rules: 'Lee </a>las<a> reglas.' })[0]).toMatch(/out of order/);
    expect(problems({ save: '<b>Guardar</b> {{name}}' })[0]).toMatch(/tags differ from English \(none\)/);
  });

  it('lets Arabic say 0, 1 and 2 without the number, and asks for a second look where a form covers more than 1', () => {
    const forms = { likes_zero: 'لا إعجابات', likes_one: 'إعجاب واحد', likes_two: 'إعجابان', likes_few: '{{count}} إعجابات', likes_many: '{{count}} إعجابًا', likes_other: '{{count}} إعجاب' };
    const opened = Object.fromEntries(Object.entries(forms).map(([k, v]) => [k.replace('likes', 'opened'), v]));
    expect(compareWords(en, { Post: { ...spanish, ...forms, ...opened } }, ar)).toEqual({ missing: [], problems: [], warnings: [] });
    expect(compareWords(en, { Post: { ...spanish, ...forms, ...opened, likes_few: 'إعجابات' } }, ar).problems).toEqual(['"Post.likes_few" leaves out {{count}}']);
    const french = compareWords(en, { Post: spanish }, fr);
    expect(french.problems).toEqual([]);
    expect(french.warnings).toEqual(['"Post.opened_one" leaves out {{count}}, but the form is also used for 0: "Una vez"']);
  });

  describe('words still waiting (pending.json)', () => {
    let dir: string;
    beforeEach(() => {
      dir = mkdtempSync(join(tmpdir(), 'words-'));
      const put = (lang: string, intl: string, files: Record<string, object>) => {
        mkdirSync(join(dir, lang));
        writeFileSync(join(dir, lang, '_meta.json'), JSON.stringify({ name: lang, native: lang, dir: 'ltr', intl }));
        for (const [f, words] of Object.entries(files)) writeFileSync(join(dir, lang, `${f}.json`), JSON.stringify(words));
      };
      put('en', 'en-US', { feed: { like: 'Like', pin: 'Pin' }, fresh: { a: 'A new one', b: 'And another' } });
      put('es', 'es', { feed: { like: 'Me gusta', pin: 'Fijar' }, fresh: { a: 'Uno nuevo', b: 'Y otro' } });
      put('ja', 'ja-JP', { feed: { like: 'いいね' } });
    });
    afterEach(() => rmSync(dir, { recursive: true, force: true }));
    const check = (pending: Record<string, string[]>) => checkWords({ localesDir: dir, modules: join(dir, 'none'), pending });

    it('accepts a missing key only when it is listed, and counts it', () => {
      expect(check({}).problems).toEqual(['ja/feed.json: missing "pin"', 'ja/fresh.json: missing (no file)']);
      const listed = pendingFrom(check({}).missing);
      expect(listed).toEqual({ ja: ['feed:pin', 'fresh:*'] });
      expect(check(listed)).toMatchObject({ problems: [], waiting: { ja: 3 } });
    });

    it('complains about a listed key that has arrived, and about a language it doesn’t know', () => {
      expect(check({ ja: ['feed:pin', 'fresh:*', 'feed:like'] }).problems).toEqual(['pending.json: ja "feed:like" isn\'t missing any more: run pnpm i18n:pending']);
      expect(check({ ja: ['feed:pin', 'fresh:*'], xx: ['feed:pin'] }).problems).toEqual(['pending.json: "xx" is not one of the site\'s languages']);
    });

    it('never lets the original four wait', () => {
      writeFileSync(join(dir, 'es', 'feed.json'), JSON.stringify({ like: 'Me gusta' }));
      const { missing, problems } = check({ ja: ['feed:pin', 'fresh:*'], es: ['feed:pin'] });
      expect(problems).toEqual(['es/feed.json: missing "pin"', 'pending.json: es may not wait for words (en, es, fr, pt are always complete)']);
      expect(pendingFrom(missing)).toEqual({ ja: ['feed:pin', 'fresh:*'] });
    });
  });
});
