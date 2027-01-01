#!/usr/bin/env node
/**
 * The short name is "tifc", in lowercase (owner, Dec 31, 2026; before that "ifc" or "IFC"). This check fails when the old
 * short name turns up in words people see or hear (pnpm check:name, also run by src/test/shortName.test.ts).
 *
 * It reads the words of every language, the screens, the emails and notices, Admin and the Super Admin site, the page
 * titles, the installed app's name, the sender names, the legal texts and the words read aloud on the Kindness cards.
 * Comments are skipped. So are code names, which stay as they are: anything joined to other letters by - _ . / or :
 * (ifc-community-prod, ifc.pendingCheckIn, X-IFC-App). A few whole phrases are allowed below, each with its reason.
 * It can't read pictures or sound files.
 *
 * To look at another copy of the app: node scripts/check-short-name.mjs <path to its community-app folder>.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Phrases that keep the old name for now. Remove a line when its reason is gone. */
export const ALLOWED = [
  { phrase: /\b(?:IFC (?:site|staging|newsletter)|ifc-staging)\b/g, files: /^src\/(?:core\/apiKeys\/keyHelp\.ts|locales\/[^/]+\/admin\.json)$/, why: 'names of keys and apps the owner may already have made at other services (Admin, API keys)' },
  { phrase: /To you, love, IFC/g, files: /^cloudflare\/data\/src\/modules\/senders\.js$/, why: 'describes a picture whose gift tag says IFC (public/email/gift-logo-v1.jpg)' },
  { phrase: /'ifc'/g, files: /^(?:src\/core\/profile\/handles\.ts|cloudflare\/data\/src\/rules\/profile\.js)$/, why: 'a handle nobody may take' },
  { phrase: /\bifc\b/g, files: /^modules\/support_guide\/(?:answers\/en\.json|crisis\/(?:hints|ordinary)\.txt|worker\/crisisWeights\.js|migrations\/0370_support_guide\.sql)$/, why: 'words members may still type to the Support Guide, so it understands them; it answers with tifc' },
];

// In capitals it is a name wherever it stands alone; in lowercase only when it isn't a part of a code name.
const OLD_NAME = /(?<![\w-])(?:IFC|Ifc)(?!\w)(?!-[A-Z0-9_])|(?<![\w./#@:-])ifc(?![\w-]|[.:/]\w)/g;

/** The same code with its comments blanked out (line numbers kept). Words in strings and between tags stay. */
export function withoutComments(code) {
  let out = '';
  let quote = '';
  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    const two = code.slice(i, i + 2);
    if (quote) {
      out += c;
      if (c === '\\') { out += code[i + 1] ?? ''; i++; } else if (c === quote || (c === '\n' && quote !== '`')) quote = '';
    } else if (two === '//' && code[i - 1] !== ':') {
      while (i < code.length && code[i] !== '\n') i++;
      if (i < code.length) out += '\n';
    } else if (two === '/*') {
      const end = code.indexOf('*/', i + 2);
      const stop = end < 0 ? code.length : end + 2;
      out += code.slice(i, stop).replace(/[^\n]/g, ' ');
      i = stop - 1;
    } else {
      if (c === '"' || c === '`' || (c === "'" && !/\w/.test(code[i - 1] ?? ''))) quote = c;
      out += c;
    }
  }
  return out;
}

/** Every line of `text` that shows the old short name, as { file, line, text }. */
export function findOldName(text, file) {
  let words = /\.(?:[cm]?[jt]sx?|jsonc)$/.test(file) ? withoutComments(text) : text.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '));
  for (const a of ALLOWED) if (a.files.test(file)) words = words.replace(a.phrase, (m) => ' '.repeat(m.length));
  return words.split('\n').flatMap((line, i) => [...line.matchAll(OLD_NAME)].map((m) => ({
    file, line: i + 1, text: line.slice(Math.max(0, m.index - 40), m.index + 40).trim(),
  })));
}

function walk(dir) {
  return readdirSync(dir).flatMap((f) => {
    if (f === 'node_modules' || f === 'dist') return [];
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

/** The files whose words people see: not tests, not notes for developers. */
export function filesToCheck(root = here) {
  const dirs = ['src', 'modules', 'superadmin', 'public', 'cloudflare/data/src', 'cloudflare/functions/src', 'cloudflare/media/src', 'cloudflare/scheduler/src'];
  const single = ['index.html', 'cloudflare/data/wrangler.jsonc'];
  return [...dirs.map((d) => join(root, d)).filter(existsSync).flatMap(walk), ...single.map((f) => join(root, f)).filter(existsSync)]
    .map((p) => relative(root, p).split('\\').join('/'))
    .filter((f) => /\.(?:[cm]?[jt]sx?|jsonc?|html|webmanifest|svg|txt|md|css|sql)$/.test(f))
    .filter((f) => !/\.(?:test|spec)\.|(?:^|\/)tests?\/|\/geo\/|(?:^|\/)(?:README|MODULE)\.md$|^modules\/MIGRATION/.test(f));
}

export function run(root = here) {
  return filesToCheck(root).flatMap((f) => findOldName(readFileSync(join(root, f), 'utf8'), f));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = process.argv[2] ?? here;
  const found = run(root);
  for (const f of found) console.log(`${f.file}:${f.line}  ${f.text}`);
  console.log(`\n${found.length} place(s) still show the old short name, in ${filesToCheck(root).length} files checked. It is "tifc", in lowercase.`);
  process.exit(found.length ? 1 : 0);
}
