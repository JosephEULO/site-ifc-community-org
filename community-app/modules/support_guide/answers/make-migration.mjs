/**
 * Writes the seed at the end of migrations/0370_support_guide.sql from answers/en.json (GUIDE-001), so the drafts are
 * reviewed in one readable file. Run it only until the migration has been applied anywhere; after that, answers are changed
 * on the Support Guide page and a new file adds new ones. `node modules/support_guide/answers/make-migration.mjs`
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const here = (f) => new URL(f, import.meta.url);
const SEED = '-- Seed: the first drafts, from answers/en.json (make-migration.mjs). An answer already there is never changed.\n';
const q = (s) => `'${String(s).replaceAll("'", "''")}'`;

export function migrationText() {
  const answers = JSON.parse(readFileSync(here('en.json'), 'utf8'));
  const old = readFileSync(here('../migrations/0370_support_guide.sql'), 'utf8');
  const tables = old.split(SEED)[0].trimEnd();
  const rows = answers.map((a) => `insert or ignore into support_guide_answers (slug, topic, question, other_words, answer, source_label, source_url, is_fix, status, updated_at) values (${[a.slug, a.topic, a.question, JSON.stringify(a.other_words), a.answer, a.source_label, a.source_url].map(q).join(', ')}, ${a.is_fix ? 1 : 0}, 'draft', '2026-12-23T00:00:00.000Z');`);
  return `${tables}\n\n${SEED}${rows.join('\n')}\n`;
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) writeFileSync(here('../migrations/0370_support_guide.sql'), migrationText());
