/**
 * src/locales/pending.json (LANG-015): the English still waiting for a translation, language by language, so new wording
 * can ship before all fifteen languages have it. `pnpm i18n:pending` writes it, `pnpm check:i18n` reads it, and
 * `pnpm new:module` adds a new module to it. Node only, no dependencies.
 *
 *   { "ja": ["feed:Post.pinned", "feed:Post.likes_other", "modules/mentorship:*"] }
 *
 * A key is "<file>:<key>", with its plural form; "<file>:*" is a whole file that isn't there yet.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LOCALES } from './modules/manifest.mjs';

export const PENDING_FILE = join(LOCALES, 'pending.json');

export function readPending(file = PENDING_FILE) {
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
}

/** Sorted, one key a line, languages with nothing waiting left out: so the file reads well and merges cleanly. */
export function writePending(list, file = PENDING_FILE) {
  const out = Object.fromEntries(Object.keys(list).sort().filter((lang) => list[lang].length).map((lang) => [lang, [...new Set(list[lang])].sort()]));
  writeFileSync(file, JSON.stringify(out, null, 2) + '\n');
}
