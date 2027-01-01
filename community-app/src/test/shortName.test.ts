import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error a plain script without types
import { findOldName, run } from '../../scripts/check-short-name.mjs';

const root = join(import.meta.dirname, '../..');
const find = (text: string, file = 'src/locales/en/x.json') => (findOldName(text, file) as unknown[]).length;

/** The short name is "tifc", in lowercase (owner, Dec 31, 2026). The old one must not come back in words people see. */
describe('the short name', () => {
  it('shows the old short name nowhere people see it', () => {
    expect(run(root)).toEqual([]);
  });

  it('finds the old name in words, in capitals or not', () => {
    expect(find('"a": "The IFC member card"')).toBe(1);
    expect(find('"a": "L’équipe de l’IFC, et IFC."')).toBe(2);
    expect(find('"a": "ifc | Community"')).toBe(1);
    expect(find('"a": "IFC-wide news"')).toBe(1);
    expect(find('<h1>IFC Super Admin</h1>', 'superadmin/src/App.tsx')).toBe(1);
    expect(find("const a = 'It\\'s IFC'; // fine", 'src/a.ts')).toBe(1);
  });

  it('leaves the new name, code names and comments alone', () => {
    expect(find('"a": "The tifc member card", "b": "indie film collective"')).toBe(0);
    expect(find("localStorage.getItem('ifc.pendingCheckIn'); const db = 'ifc-community-prod'; const h = 'X-IFC-App';", 'src/a.ts')).toBe(0);
    expect(find("// the old IFC name\n/* IFC\n IFC */ const a = 1; const url = 'https://x.test'; // IFC", 'src/a.ts')).toBe(0);
    expect(find('<!-- IFC -->', 'src/legal/a.md')).toBe(0);
  });

  it('keeps each allowed phrase to its own files', () => {
    expect(find('"1": "Create a key named IFC site, with sending access."', 'src/locales/en/admin.json')).toBe(0);
    expect(find('"1": "Create a key named IFC site, with sending access."', 'src/locales/en/home.json')).toBe(1);
    // What members may type to the Support Guide, in lowercase only; its own words still say tifc.
    expect(find('"what is ifc",', 'modules/support_guide/answers/en.json')).toBe(0);
    expect(find('"answer": "The IFC is a nonprofit."', 'modules/support_guide/answers/en.json')).toBe(1);
    expect(find('"what is ifc",', 'modules/support_guide/locales/en.json')).toBe(1);
  });

  it('runs on its own (pnpm check:name)', () => {
    expect(execFileSync(process.execPath, [join(root, 'scripts/check-short-name.mjs')], { cwd: root, encoding: 'utf8' })).toMatch(/^\n?0 place\(s\)/);
  });
});
