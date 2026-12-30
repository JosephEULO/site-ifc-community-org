/** The data service's copy of the theme ids must match the app's list (themes.ts). Dropping a theme is one line there. */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { THEME_IDS } from './themes';

// Tests run from community-app (vitest's root).
const FILE = resolve(process.cwd(), 'cloudflare/data/src/themeIds.generated.js');

const themeIdsSource = () =>
  '// Generated from src/core/themes/themes.ts by `pnpm gen:modules`. Do not edit by hand.\n' +
  `export const THEME_IDS = Object.freeze(${JSON.stringify(THEME_IDS)});\n`;

describe('theme ids', () => {
  it('the data service copy matches the app (run `pnpm gen:modules` after adding or dropping a theme)', () => {
    const want = themeIdsSource();
    if (process.env.UPDATE_MODULE_CATALOG === '1') writeFileSync(FILE, want);
    expect(readFileSync(FILE, 'utf8'), 'cloudflare/data/src/themeIds.generated.js is out of date: run `pnpm gen:modules`').toBe(want);
  });
});
