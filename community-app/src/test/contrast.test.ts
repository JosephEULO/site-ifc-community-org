import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/** WCAG contrast checks on the design tokens, since jsdom can't measure colour contrast. */
const css = readFileSync(resolve(process.cwd(), 'src/styles.css'), 'utf8');
const token = (name: string) => {
  const m = css.match(new RegExp(`--color-${name}:\\s*(#[0-9a-f]{6})`, 'i'));
  if (!m) throw new Error(`missing token ${name}`);
  return m[1]!;
};
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const mix = (fg: string, bg: string, alpha: number) => {
  const [f, b] = [rgb(fg), rgb(bg)];
  return '#' + f.map((c, i) => Math.round(c * alpha + b[i]! * (1 - alpha)).toString(16).padStart(2, '0')).join('');
};
const lum = (hex: string) => {
  const [r, g, b] = rgb(hex).map((c) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05); };

const grounds = ['ink', 'surface', 'surface-2', 'tungsten-soft', 'projector-soft'];
const texts = ['text', 'muted', 'tungsten', 'projector', 'danger', 'success', 'cat-actor', 'cat-artist', 'cat-filmmaker'];

describe('colour contrast (WCAG AA)', () => {
  for (const t of texts) {
    it(`${t} text reads at 4.5:1 or more on every ground`, () => {
      for (const g of grounds) expect(ratio(token(t), token(g)), `${t} on ${g}`).toBeGreaterThanOrEqual(4.5);
    });
  }

  it('dark text on gold buttons reads at 4.5:1 or more', () => {
    expect(ratio(token('ink'), token('tungsten'))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(token('ink'), token('projector'))).toBeGreaterThanOrEqual(4.5);
  });

  it('placeholder text (muted at 70%) reads at 4.5:1 or more on inputs', () => {
    for (const g of ['surface', 'surface-2']) expect(ratio(mix(token('muted'), token(g), 0.7), token(g)), g).toBeGreaterThanOrEqual(4.5);
  });

  it('the focus ring stands out at 3:1 or more on every ground', () => {
    for (const g of grounds) expect(ratio(token('tungsten'), token(g)), g).toBeGreaterThanOrEqual(3);
  });
});

describe('no faded text below the checked levels', () => {
  it('placeholders and secondary text never drop under 70% of the muted colour', async () => {
    const { execSync } = await import('node:child_process');
    const hits = execSync(`grep -rnoE "text-muted/[0-6][0-9]\\b" src --include=*.tsx || true`, { cwd: process.cwd() }).toString().trim();
    expect(hits).toBe('');
  });
});
