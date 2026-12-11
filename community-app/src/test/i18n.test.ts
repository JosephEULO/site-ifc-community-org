import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Every screen's words come from the translation files (pnpm check:i18n). New English typed straight into a screen,
 * or a key missing from a language, fails here, so CI catches it.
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
