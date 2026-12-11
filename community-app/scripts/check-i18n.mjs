#!/usr/bin/env node
/**
 * Languages module check (pnpm check:i18n, also run by src/core/i18n/checkI18n.test.ts):
 *   1. No English left hard-coded in screens: words written straight into JSX, or in user-facing props
 *      (placeholder, title, aria-label, alt, label, ...), in src/**\/*.tsx.
 *   2. Every language has every English key, with the same {{placeholders}}, and no keys English doesn't have.
 *
 * Skip a line that is genuinely not wording (a code sample, a brand mark) with an `i18n-ignore` comment on that line
 * or the line before; skip a whole file with `i18n-ignore-file` (demo-only screens). Words that are the same in
 * every language (IFC, the logo text) are listed in scripts/i18n-allow.json.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from '@babel/parser';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'src');
const locales = join(src, 'locales');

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
    else out[key] = String(v);
  }
  return out;
}

const placeholders = (s) => [...s.matchAll(/\{\{\s*([\w.]+)[^}]*\}\}/g)].map((m) => m[1]).sort().join(',');
// Plural forms differ per language: compare keys without their plural suffix.
const base = (k) => k.replace(/_(zero|one|two|few|many|other)$/, '');

export function checkLocales() {
  const problems = [];
  // A language is a folder with a _meta.json (review/ holds notes, not a language).
  const langs = readdirSync(locales).filter((d) => statSync(join(locales, d)).isDirectory() && existsSync(join(locales, d, '_meta.json')));
  const nsFiles = readdirSync(join(locales, 'en')).filter((f) => f.endsWith('.json') && f !== '_meta.json');
  for (const lang of langs) {
    if (lang === 'en') continue;
    for (const f of nsFiles) {
      let theirs = {};
      try { theirs = flatten(JSON.parse(readFileSync(join(locales, lang, f), 'utf8'))); } catch (e) {
        problems.push(`${lang}/${f}: missing or not valid JSON (${e.message.split('\n')[0]})`);
        continue;
      }
      const en = flatten(JSON.parse(readFileSync(join(locales, 'en', f), 'utf8')));
      const enBases = new Map(Object.entries(en).map(([k, v]) => [base(k), v]));
      const theirBases = new Map(Object.entries(theirs).map(([k, v]) => [base(k), v]));
      for (const [k, v] of enBases) {
        if (!theirBases.has(k)) problems.push(`${lang}/${f}: missing "${k}"`);
        else if (placeholders(v) !== placeholders(theirBases.get(k))) problems.push(`${lang}/${f}: "${k}" placeholders differ from English`);
      }
      for (const k of theirBases.keys()) if (!enBases.has(k)) problems.push(`${lang}/${f}: "${k}" isn't in English`);
    }
    for (const f of readdirSync(join(locales, lang))) if (f.endsWith('.json') && f !== '_meta.json' && !nsFiles.includes(f)) problems.push(`${lang}/${f}: no English file`);
  }
  return problems;
}

export function run() {
  const hard = walk(src).filter(isScreenFile).flatMap((p) => findHardCoded(readFileSync(p, 'utf8'), relative(root, p)));
  const locale = checkLocales();
  return { hard, locale };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { hard, locale } = run();
  for (const h of hard) console.log(`${h.file}:${h.line}  ${h.why}: "${h.text}"`);
  for (const p of locale) console.log(p);
  console.log(`\n${hard.length} hard-coded string(s), ${locale.length} translation file problem(s).`);
  process.exit(hard.length || locale.length ? 1 : 0);
}
