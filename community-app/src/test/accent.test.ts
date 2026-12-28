import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ACCENTS, DEFAULT_ACCENT, isAccent } from '@/core/settings/accentColors';
import { DEFAULT_SETTINGS, settingsFor, settingsProblems } from '@/core/settings/settingsStore';

/**
 * Member accent colours (member_accent module, Joey 2026-11-27): every colour must read as well as the gold does, on
 * every ground of every layout, in both themes. jsdom can't measure colour, so this reads the tokens from styles.css.
 */
const css = readFileSync(resolve(process.cwd(), 'src/styles.css'), 'utf8');
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const lum = (hex: string) => {
  const [r, g, b] = rgb(hex).map((c) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05); };
const read = (block: string, name: string) => {
  const m = block.match(new RegExp(`--color-${name}:\\s*(#[0-9a-f]{6})`, 'i'));
  if (!m) throw new Error(`missing --color-${name}`);
  return m[1]!.toLowerCase();
};
const accentBlock = (id: string, light: boolean) => {
  const sel = light ? `:root\\[data-accent='${id}'\\]\\[data-theme='light'\\]\\s*\\{` : `:root\\[data-accent='${id}'\\]:not\\(\\[data-theme='light'\\]\\)[^{]*\\{`;
  const m = css.match(new RegExp(`${sel}[^}]*\\}`));
  if (!m) throw new Error(`missing accent block ${id} ${light ? 'light' : 'dark'}`);
  return m[0];
};

// Every page, card and input ground the accent can sit on: Classic/Calm dark, Studio dark, and light.
const DARK_GROUNDS = ['#0b0b0d', '#121215', '#1d1d21', '#0d0d0f', '#161618', '#202023'];
const LIGHT_GROUNDS = ['#f7f5f0', '#ffffff', '#efebe3'];
const DARK_INK = ['#0b0b0d', '#0d0d0f']; // text-ink on accent buttons, dark theme (Classic, Studio)
const LIGHT_INK = '#f7f5f0'; // text-ink on accent buttons, light theme
const ON_PICK = ['#0b0b0d', '#0d0d0f', '#17161b']; // text on the selected menu item and tab (--color-on-gold)

describe('member accent colours', () => {
  it('gold is the default, for new and existing settings', () => {
    expect(DEFAULT_ACCENT).toBe('gold');
    expect(DEFAULT_SETTINGS.accent).toBe('gold');
    expect(settingsFor({ m1: { ...DEFAULT_SETTINGS, accent: undefined } as never }, 'm1').accent).toBe('gold');
    expect(settingsFor({ m1: { ...DEFAULT_SETTINGS, accent: 'fuchsia' } as never }, 'm1').accent).toBe('gold');
    expect(settingsFor({ m1: { ...DEFAULT_SETTINGS, accent: 'blue' } }, 'm1').accent).toBe('blue');
  });

  it('only the listed colours can be saved', () => {
    expect(isAccent('violet')).toBe(true);
    expect(isAccent('#ff0000')).toBe(false);
    expect(settingsProblems({ ...DEFAULT_SETTINGS, accent: 'cyan' })).toEqual([]);
    expect(settingsProblems({ ...DEFAULT_SETTINGS, accent: 'red' as never }).length).toBe(1);
  });

  it('gold matches the brand gold tokens, and sets no block of its own', () => {
    const gold = ACCENTS.find((a) => a.id === 'gold')!;
    expect(gold.dark).toBe(css.match(/@theme \{[\s\S]*?--color-gold:\s*(#[0-9a-f]{6})/i)?.[1]);
    expect(gold.light).toBe(css.match(/@theme \{[\s\S]*?--color-gold-ink:\s*(#[0-9a-f]{6})/i)?.[1]);
    expect(css).not.toContain("data-accent='gold'");
  });

  for (const a of ACCENTS.filter((x) => x.id !== 'gold')) {
    describe(a.id, () => {
      const dark = accentBlock(a.id, false);
      const light = accentBlock(a.id, true);

      it('styles.css has the same colours as the list', () => {
        expect(read(dark, 'tungsten')).toBe(a.dark);
        expect(read(dark, 'projector')).toBe(a.dark);
        expect(read(dark, 'pick')).toBe(a.dark);
        expect(read(light, 'tungsten')).toBe(a.light);
        expect(read(light, 'projector')).toBe(a.light);
        expect(read(light, 'pick')).toBe(a.dark); // the selected tab stays bright, like the gold
      });

      it('accent text reads at 4.5:1 or more on every dark ground and its own soft tint', () => {
        for (const g of [...DARK_GROUNDS, read(dark, 'tungsten-soft'), read(dark, 'projector-soft')]) expect(ratio(a.dark, g), g).toBeGreaterThanOrEqual(4.5);
      });

      it('accent text reads at 4.5:1 or more on every light ground and its own soft tint', () => {
        for (const g of [...LIGHT_GROUNDS, read(light, 'tungsten-soft'), read(light, 'projector-soft')]) expect(ratio(a.light, g), g).toBeGreaterThanOrEqual(4.5);
      });

      it('button text and selected-tab text read at 4.5:1 or more on the accent', () => {
        for (const ink of DARK_INK) expect(ratio(ink, a.dark)).toBeGreaterThanOrEqual(4.5);
        expect(ratio(LIGHT_INK, a.light)).toBeGreaterThanOrEqual(4.5);
        for (const ink of ON_PICK) expect(ratio(ink, a.dark)).toBeGreaterThanOrEqual(4.5);
      });

      it('main text reads on the soft tint in both themes', () => {
        expect(ratio('#f2f1ee', read(dark, 'tungsten-soft'))).toBeGreaterThanOrEqual(4.5);
        expect(ratio('#17161b', read(light, 'tungsten-soft'))).toBeGreaterThanOrEqual(4.5);
      });
    });
  }

  it('the data service and the database accept exactly the same colours', () => {
    const ids = ACCENTS.map((a) => `'${a.id}'`).join(', ');
    const worker = readFileSync(resolve(process.cwd(), 'cloudflare/data/src/modules/members.js'), 'utf8');
    const migration = readFileSync(resolve(process.cwd(), 'cloudflare/data/migrations/0012_member_accent.sql'), 'utf8');
    expect(worker).toContain(`const ACCENTS = [${ids}];`);
    expect(migration).toContain(`("accent" in (${ids}))`);
    expect(migration).toContain("default 'gold'");
  });

  it('the logo, badges and passes keep the brand gold', () => {
    expect(css).not.toMatch(/data-accent[^{]*\{[^}]*--color-gold:/);
    expect(css).not.toMatch(/data-accent[^{]*\{[^}]*--color-cat-/);
  });
});
