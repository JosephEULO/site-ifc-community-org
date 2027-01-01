#!/usr/bin/env node
/**
 * Languages module check (pnpm check:i18n, also run by src/test/i18n.test.ts):
 *   1. No English left hard-coded in screens: words written straight into JSX, or in user-facing props
 *      (placeholder, title, aria-label, alt, label, ...), in src/**\/*.tsx.
 *   2. Every language (a folder in src/locales with a _meta.json) has every English key, with the same {{placeholders}}
 *      and <tags>, every plural form its own grammar uses, and no keys English doesn't have (LANG-015).
 *   3. The same for each kit module (KIT-001): its screens (modules/<folder>/ui/**\/*.tsx) and its own words
 *      (modules/<folder>/i18n/<lang>.json, one per language, each with module.label and module.description).
 *
 * New English that isn't translated yet: `pnpm i18n:pending` (this file with --pending) lists it in
 * src/locales/pending.json. A listed key may be missing (the site shows its English); the check says how many wait, and
 * complains once a listed key has arrived. English, Spanish, French and Portuguese are never on that list.
 * --warnings prints the plural forms worth a second look (a count left out where the form covers more than one number).
 *
 * Skip a line that is genuinely not wording (a code sample, a brand mark) with an `i18n-ignore` comment on that line
 * or the line before; skip a whole file with `i18n-ignore-file` (demo-only screens). Words that are the same in
 * every language (tifc, the logo text) are listed in scripts/i18n-allow.json.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from '@babel/parser';
import { PENDING_FILE, readPending, writePending } from './i18n-pending.mjs';
import { COMPLETE_LANGS, siteLanguages } from './modules/manifest.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'src');
const locales = join(src, 'locales');
const modulesDir = join(root, 'modules');

const USER_PROPS = new Set([
  'placeholder', 'title', 'aria-label', 'aria-description', 'aria-valuetext', 'alt', 'label', 'description', 'hint', 'helperText',
  'helper', 'emptyText', 'emptyTitle', 'emptyMessage', 'confirmLabel', 'cancelLabel', 'submitLabel', 'heading', 'subtitle', 'caption',
  'tooltip', 'legend', 'note', 'message', 'intro', 'actionLabel', 'buttonLabel', 'srLabel', 'loadingLabel', 'doneLabel', 'errorText',
]);

const allow = new Set(JSON.parse(readFileSync(join(root, 'scripts/i18n-allow.json'), 'utf8')));
const hasWords = (s) => /[A-Za-z]{2,}/.test(s);

function walk(dir) {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

function isScreenFile(p) {
  const r = relative(src, p);
  return p.endsWith('.tsx') && !/\.test\.tsx$/.test(p) && !r.startsWith('test/') && !r.startsWith('locales/');
}

/** The literal words an expression can show: a string, a template's fixed parts, either side of a ?: or the right of && / ||. */
function literals(e) {
  if (!e) return [];
  if (e.type === 'StringLiteral') return [[e, e.value]];
  if (e.type === 'TemplateLiteral') return [[e, e.quasis.map((q) => q.value.cooked).join(' ')]];
  if (e.type === 'ConditionalExpression') return [...literals(e.consequent), ...literals(e.alternate)];
  if (e.type === 'LogicalExpression') return literals(e.right);
  return [];
}

export function findHardCoded(code, file = 'file.tsx') {
  if (code.includes('i18n-ignore-file')) return [];
  const lines = code.split('\n');
  const ignored = (line) => /i18n-ignore/.test(lines[line - 1] ?? '') || /i18n-ignore/.test(lines[line - 2] ?? '');
  const ast = parse(code, { sourceType: 'module', plugins: ['typescript', 'jsx'], errorRecovery: true });
  const out = [];
  const report = (node, text, why) => {
    const t = text.replace(/\s+/g, ' ').trim();
    if (!t || !hasWords(t) || allow.has(t) || ignored(node.loc.start.line)) return;
    out.push({ file, line: node.loc.start.line, text: t.slice(0, 80), why });
  };
  const visit = (node, parent) => {
    if (!node || typeof node.type !== 'string') return;
    if (node.type === 'JSXText') report(node, node.value, 'text');
    if (node.type === 'JSXExpressionContainer' && (parent?.type === 'JSXElement' || parent?.type === 'JSXFragment')) {
      for (const [n, text] of literals(node.expression)) report(n, text, 'text');
    }
    if (node.type === 'JSXAttribute' && node.name?.type === 'JSXIdentifier' && USER_PROPS.has(node.name.name)) {
      const v = node.value;
      if (v?.type === 'StringLiteral') report(v, v.value, `prop ${node.name.name}`);
      if (v?.type === 'JSXExpressionContainer') for (const [n, text] of literals(v.expression)) report(n, text, `prop ${node.name.name}`);
    }
    for (const key of Object.keys(node)) {
      if (key === 'loc' || key === 'start' || key === 'end' || key === 'leadingComments' || key === 'trailingComments') continue;
      const v = node[key];
      if (Array.isArray(v)) v.forEach((c) => visit(c, node));
      else if (v && typeof v === 'object') visit(v, node);
    }
  };
  visit(ast.program, null);
  return out;
}

function flatten(obj, prefix = '', out = {}) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object') flatten(v, key, out);
    else out[key] = v;
  }
  return out;
}

const FORMS = ['zero', 'one', 'two', 'few', 'many', 'other'];
const SUFFIX = new RegExp(`_(${FORMS.join('|')})$`);
const PLACEHOLDER = /\{\{\s*([\w.]+)[^{}]*\}\}/g;
/** The placeholders that carry a counted phrase's number. */
const NUMBER = new Set(['count', 'n']);

const placeholders = (s) => [...s.matchAll(PLACEHOLDER)].map((m) => m[1]).sort();
const same = (a, b) => a.join() === b.join();
/**
 * The <tags> of a phrase and its English: only names one of the two closes, since "<name>" on its own is wording ("Hi
 * <name>", translated as "<nombre>").
 */
function tagsIn(s, names) {
  return [...s.matchAll(/<(\/?)([A-Za-z][A-Za-z0-9]*)\s*\/?>/g)].filter((m) => names.has(m[2])).map((m) => ({ text: `<${m[1]}${m[2]}>`, name: m[2], end: Boolean(m[1]) }));
}
const closedNames = (...all) => new Set(all.flatMap((s) => [...s.matchAll(/<\/([A-Za-z][A-Za-z0-9]*)\s*>/g)].map((m) => m[1])));
/** Every tag closed, in the right order. */
function closed(tags) {
  const open = [];
  for (const t of tags) {
    if (!t.end) open.push(t.name);
    else if (open.pop() !== t.name) return false;
  }
  return open.length === 0;
}
/** What is left of { and } once the placeholders are out: "{{name}", "{ {name}}" and "{name}" all show here. */
const braces = (s) => s.replace(PLACEHOLDER, '').replace(/[^{}]/g, '');

/**
 * A language's plural forms (Intl.PluralRules, what i18next asks): the numbers from 0 to 1000 each covers. A form with
 * none (Spanish `many`, first used at a million) may be left out; `other` never, since it also covers 1.5.
 */
const formsCache = new Map();
export function pluralForms(intl) {
  if (!formsCache.has(intl)) {
    const rules = new Intl.PluralRules(intl);
    const covers = new Map(rules.resolvedOptions().pluralCategories.map((c) => [c, []]));
    for (let n = 0; n <= 1000; n++) covers.get(rules.select(n)).push(n);
    formsCache.set(intl, covers);
  }
  return formsCache.get(intl);
}

/** What is wrong with one translated phrase, whatever its form: null when nothing is. */
function wrongWith(value, english) {
  if (typeof value !== 'string' || !value.trim()) return 'is empty';
  if (braces(value) !== braces(english)) return 'has a broken placeholder ({{ and }} must pair up)';
  const names = closedNames(value, english);
  const [mine, theirs] = [tagsIn(value, names), tagsIn(english, names)];
  const list = (t) => t.map((x) => x.text).sort();
  if (!same(list(mine), list(theirs))) return `tags differ from English (${theirs.map((t) => t.text).join(' ') || 'none'})`;
  if (closed(theirs) && !closed(mine)) return 'has a tag that isn’t closed, or is closed out of order';
  return null;
}

/**
 * One file's words against its English: the keys still missing, what is wrong, and the forms worth a second look.
 * `en` and `theirs` are parsed JSON; `lang` is { code, intl }.
 */
export function compareWords(en, theirs, lang) {
  const E = flatten(en);
  const T = flatten(theirs);
  const covers = pluralForms(lang.intl);
  const missing = [];
  const problems = [];
  const warnings = [];
  // A counted phrase has _one and _other in English; anything else that merely ends in _other is an ordinary key.
  const counted = new Set(Object.keys(E).filter((k) => k.endsWith('_other') && `${k.slice(0, -6)}_one` in E).map((k) => k.slice(0, -6)));
  const countedBase = (k) => (SUFFIX.test(k) && counted.has(k.replace(SUFFIX, '')) ? k.replace(SUFFIX, '') : null);

  for (const [k, english] of Object.entries(E)) {
    if (countedBase(k)) continue;
    if (!(k in T)) { missing.push(k); continue; }
    const wrong = wrongWith(T[k], english) ?? (same(placeholders(T[k]), placeholders(english)) ? null : 'placeholders differ from English');
    if (wrong) problems.push(`"${k}" ${wrong}`);
  }

  for (const base of counted) {
    const one = E[`${base}_one`];
    const other = E[`${base}_other`];
    const rest = (s) => placeholders(s).filter((p) => !NUMBER.has(p));
    const number = (s) => placeholders(s).filter((p) => NUMBER.has(p));
    for (const [form, numbers] of covers) {
      const k = `${base}_${form}`;
      if (!(k in T)) { if (numbers.length || form === 'other') missing.push(k); continue; }
      const english = form === 'one' ? one : other;
      const wrong = wrongWith(T[k], english);
      if (wrong) { problems.push(`"${k}" ${wrong}`); continue; }
      const want = number(other);
      const got = number(T[k]);
      if (!same(rest(T[k]), rest(english))) problems.push(`"${k}" placeholders differ from English`);
      else if (!same(got, want)) {
        // Arabic's zero, one and two are said by the noun itself; elsewhere only a form for exactly 1 may drop the
        // number, and only where English's own does ("Once"). A form for 1 and 21, or 0 and 1, needs a person's eye.
        const saidByNoun = lang.code === 'ar' && ['zero', 'one', 'two'].includes(form);
        const englishDrops = form === 'one' && !number(one).length;
        if (got.length || !(saidByNoun || englishDrops)) problems.push(`"${k}" ${got.length ? 'placeholders differ from English' : `leaves out {{${want[0]}}}`}`);
        else if (!saidByNoun && numbers.some((n) => n !== 1)) warnings.push(`"${k}" leaves out {{${want[0]}}}, but the form is also used for ${numbers.filter((n) => n !== 1).slice(0, 3).join(', ')}: "${T[k]}"`);
      }
    }
  }

  for (const k of Object.keys(T)) {
    const base = countedBase(k);
    if (base && !covers.has(SUFFIX.exec(k)[1])) problems.push(`"${k}" is a plural form this language never uses`);
    else if (!base && !(k in E)) problems.push(`"${k}" isn't in English`);
  }
  return { missing, problems, warnings };
}

/** Kit modules' folders (modules/<folder>/ with a module.json; _template too, so the starting point stays clean). */
const moduleFolders = (dir) => (existsSync(dir) ? readdirSync(dir).filter((f) => existsSync(join(dir, f, 'module.json'))).sort() : []);

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const oneLine = (e) => e.message.split('\n')[0];

/**
 * Every language's words against the English, the site's and the kit modules'.
 *   problems   what fails the check       warnings   what a person should read once
 *   missing    code -> the keys not there yet, named as pending.json names them: "feed:Post.like",
 *              "modules/<folder>:screen.title", and "feed:*" for a whole file
 *   waiting    code -> how many of them are allowed to wait (listed in pending.json)
 */
export function checkWords({ localesDir = locales, modules = modulesDir, pending = readPending(join(localesDir, 'pending.json')) } = {}) {
  const problems = [];
  const warnings = [];
  const missing = {};
  const waiting = {};
  const langs = siteLanguages(localesDir);
  const metas = Object.fromEntries(langs.map((code) => [code, { code, ...readJson(join(localesDir, code, '_meta.json')) }]));

  // One English file and where each language keeps its own.
  const sources = readdirSync(join(localesDir, 'en')).filter((f) => f.endsWith('.json') && f !== '_meta.json')
    .map((f) => ({ id: f.replace(/\.json$/, ''), path: (lang) => join(localesDir, lang, f), name: (lang) => `${lang}/${f}` }));
  for (const lang of langs) {
    for (const f of readdirSync(join(localesDir, lang))) {
      if (f.endsWith('.json') && f !== '_meta.json' && !sources.some((s) => `${s.id}.json` === f)) problems.push(`${lang}/${f}: no English file`);
    }
  }
  for (const folder of moduleFolders(modules)) {
    const dir = join(modules, folder, 'i18n');
    const where = `modules/${folder}/i18n`;
    sources.push({ id: `modules/${folder}`, path: (lang) => join(dir, `${lang}.json`), name: (lang) => `${where}/${lang}.json`, module: true });
    for (const f of existsSync(dir) ? readdirSync(dir) : []) if (f.endsWith('.json') && !langs.includes(f.replace(/\.json$/, ''))) problems.push(`${where}/${f}: not one of the site's languages`);
  }

  for (const s of sources) {
    let en;
    try { en = readJson(s.path('en')); } catch (e) { problems.push(`${s.name('en')}: missing or not valid JSON (${oneLine(e)})`); continue; }
    if (s.module && (!en.module?.label || !en.module?.description)) problems.push(`${s.name('en')}: needs module.label and module.description`);
    for (const lang of langs) {
      if (lang === 'en') continue;
      const listed = new Set(pending[lang] ?? []);
      const lack = (key, phrases, words) => {
        (missing[lang] ??= []).push(key);
        if (listed.has(key) && !COMPLETE_LANGS.includes(lang)) waiting[lang] = (waiting[lang] ?? 0) + phrases;
        else problems.push(`${s.name(lang)}: missing${words}`);
      };
      if (!existsSync(s.path(lang))) { lack(`${s.id}:*`, Object.keys(flatten(en)).length, ' (no file)'); continue; }
      let theirs;
      try { theirs = readJson(s.path(lang)); } catch (e) { problems.push(`${s.name(lang)}: not valid JSON (${oneLine(e)})`); continue; }
      const r = compareWords(en, theirs, metas[lang]);
      for (const k of r.missing) lack(`${s.id}:${k}`, 1, ` "${k}"`);
      problems.push(...r.problems.map((p) => `${s.name(lang)}: ${p}`));
      warnings.push(...r.warnings.map((w) => `${s.name(lang)}: ${w}`));
    }
  }

  for (const [lang, keys] of Object.entries(pending)) {
    if (!langs.includes(lang)) { problems.push(`pending.json: "${lang}" is not one of the site's languages`); continue; }
    if (COMPLETE_LANGS.includes(lang)) { if (keys.length) problems.push(`pending.json: ${lang} may not wait for words (${COMPLETE_LANGS.join(', ')} are always complete)`); continue; }
    const gone = new Set(missing[lang] ?? []);
    for (const k of keys) if (!gone.has(k)) problems.push(`pending.json: ${lang} "${k}" isn't missing any more: run pnpm i18n:pending`);
  }
  return { problems, warnings, missing, waiting };
}

/** The list pnpm i18n:pending writes: everything missing now, except from the four languages that must be complete. */
export const pendingFrom = (missing) => Object.fromEntries(Object.entries(missing).filter(([lang]) => !COMPLETE_LANGS.includes(lang)));

/** Kit modules' screens. */
const moduleScreens = () => moduleFolders(modulesDir).flatMap((f) => (existsSync(join(modulesDir, f, 'ui')) ? walk(join(modulesDir, f, 'ui')) : []))
  .filter((p) => p.endsWith('.tsx') && !/\.test\.tsx$/.test(p));

export function run() {
  const hard = [...walk(src).filter(isScreenFile), ...moduleScreens()].flatMap((p) => findHardCoded(readFileSync(p, 'utf8'), relative(root, p)));
  return { hard, words: checkWords() };
}

const tally = (counts) => Object.entries(counts).sort().map(([lang, n]) => `${lang} ${n}`).join(', ');

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--pending')) {
    const { missing } = checkWords();
    const list = pendingFrom(missing);
    writePending(list);
    console.log(`${relative(root, PENDING_FILE)}: ${tally(Object.fromEntries(Object.entries(list).map(([l, k]) => [l, k.length]))) || 'nothing is waiting'}`);
    const owed = Object.keys(missing).filter((l) => COMPLETE_LANGS.includes(l));
    if (owed.length) console.log(`Not listed, because they can't wait: ${tally(Object.fromEntries(owed.map((l) => [l, missing[l].length])))}. Translate these now (pnpm check:i18n names them).`);
    process.exit(0);
  }
  const { hard, words } = run();
  for (const h of hard) console.log(`${h.file}:${h.line}  ${h.why}: "${h.text}"`);
  for (const p of words.problems) console.log(p);
  if (process.argv.includes('--warnings')) for (const w of words.warnings) console.log(`warning: ${w}`);
  else if (words.warnings.length) console.log(`\n${words.warnings.length} plural form(s) worth a second look (--warnings lists them).`);
  if (Object.keys(words.waiting).length) console.log(`\nWaiting for translation (shown in English until then): ${tally(words.waiting)}.`);
  console.log(`\n${hard.length} hard-coded string(s), ${words.problems.length} translation file problem(s).`);
  process.exit(hard.length || words.problems.length ? 1 : 0);
}
