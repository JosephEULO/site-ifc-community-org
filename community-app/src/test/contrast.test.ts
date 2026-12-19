import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/** WCAG contrast checks on the design tokens of both themes, since jsdom can't measure colour contrast. */
const css = readFileSync(resolve(process.cwd(), 'src/styles.css'), 'utf8');
const block = (selector: RegExp) => {
  const m = css.match(selector);
  if (!m) throw new Error(`missing block ${selector}`);
  return m[0];
};
const themes = {
  dark: block(/\[data-theme='dark'\]\s*\{[^}]*\}/),
  light: block(/\[data-theme='light'\]\s*\{[^}]*\}/),
};
const token = (theme: keyof typeof themes, name: string) => {
  const m = themes[theme].match(new RegExp(`--color-${name}:\\s*(#[0-9a-f]{6})`, 'i'));
  if (!m) throw new Error(`missing token ${name} in ${theme}`);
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

const grounds = ['ink', 'surface', 'surface-2', 'field', 'tungsten-soft', 'projector-soft'];
const texts = ['text', 'muted', 'tungsten', 'projector', 'danger', 'success', 'warning', 'info', 'love', 'cat-actor', 'cat-artist', 'cat-filmmaker'];

it('the dark theme block matches the default tokens', () => {
  for (const name of [...grounds, ...texts, 'line', 'field-line', 'menu-heading']) {
    const def = css.match(new RegExp(`@theme \\{[\\s\\S]*?--color-${name}:\\s*(#[0-9a-f]{6})`, 'i'))?.[1];
    expect(token('dark', name), name).toBe(def);
  }
});

for (const theme of ['dark', 'light'] as const) {
  describe(`colour contrast, ${theme} theme (WCAG AA)`, () => {
    for (const t of texts) {
      it(`${t} text reads at 4.5:1 or more on every ground`, () => {
        for (const g of grounds) expect(ratio(token(theme, t), token(theme, g)), `${t} on ${g}`).toBeGreaterThanOrEqual(4.5);
      });
    }

    it('page-colour text on gold buttons reads at 4.5:1 or more', () => {
      expect(ratio(token(theme, 'ink'), token(theme, 'tungsten'))).toBeGreaterThanOrEqual(4.5);
      expect(ratio(token(theme, 'ink'), token(theme, 'projector'))).toBeGreaterThanOrEqual(4.5);
    });

    it('the side menu section headings (gold) read at 4.5:1 or more on the side menu and the page', () => {
      for (const g of ['sidebar', 'ink', 'surface']) expect(ratio(token(theme, 'menu-heading'), token(theme, g)), g).toBeGreaterThanOrEqual(4.5);
    });

    it('main text at 70% opacity still reads at 4.5:1 or more', () => {
      for (const g of grounds) expect(ratio(mix(token(theme, 'text'), token(theme, g), 0.7), token(theme, g)), g).toBeGreaterThanOrEqual(4.5);
    });

    it('the post box’s border stands out from the card at 3:1 or more (WCAG non-text contrast)', () => {
      expect(ratio(token(theme, 'field-line'), token(theme, 'surface'))).toBeGreaterThanOrEqual(3);
    });

    it('the focus ring stands out at 3:1 or more on every ground', () => {
      for (const g of grounds) expect(ratio(token(theme, 'tungsten'), token(theme, g)), g).toBeGreaterThanOrEqual(3);
    });

    it('each SparkScore row hue stands out at 3:1 or more on the card and its bar track (WCAG non-text contrast)', () => {
      for (const id of ['profile', 'posts', 'comments', 'connections', 'projects', 'challenges', 'events', 'checkins']) {
        for (const g of ['surface', 'surface-2']) expect(ratio(token(theme, `score-${id}`), token(theme, g)), `${id} on ${g}`).toBeGreaterThanOrEqual(3);
      }
    });
  });
}

it('on the dark theme the post box is lighter than cards and inputs, so it no longer looks black (Joey, Nov 27)', () => {
  expect(lum(token('dark', 'field'))).toBeGreaterThan(lum(token('dark', 'surface-2')));
  expect(ratio(token('dark', 'field'), token('dark', 'surface'))).toBeGreaterThanOrEqual(1.3);
});

describe('no faded text below the checked levels', () => {
  it('secondary text and placeholders always use the full muted colour', () => {
    const hits = execSync(`grep -rnoE "text-muted/[0-9]+" src --include=*.tsx || true`, { cwd: process.cwd() }).toString().trim();
    expect(hits).toBe('');
  });

  it('main text is never faded below 70%', () => {
    const hits = execSync(`grep -rnoE "text-text/[0-6][0-9]\\b" src --include=*.tsx || true`, { cwd: process.cwd() }).toString().trim();
    expect(hits).toBe('');
  });
});

describe('one brand gold, the logo’s yellow (Joey, Nov 26: "make all the gold colors match")', () => {
  const gold = css.match(/@theme \{[\s\S]*?--color-gold:\s*(#[0-9a-f]{6})/i)?.[1];
  const goldInk = css.match(/@theme \{[\s\S]*?--color-gold-ink:\s*(#[0-9a-f]{6})/i)?.[1];

  it('is the yellow sampled from Joey’s logo file', () => {
    expect(gold).toBe('#fcc01a');
  });

  it('every gold token on a dark ground is that yellow, and on the light theme the same hue darkened to read on white', () => {
    for (const name of ['tungsten', 'projector', 'cat-filmmaker']) {
      expect(token('dark', name), name).toBe(gold);
      expect(token('light', name), name).toBe(goldInk);
    }
    expect(block(/\[data-layout='studio'\]\[data-theme='dark'\][^{]*\{[^}]*\}/)).toContain(`--color-tungsten: ${gold}`);
  });

  it('no component paints its own gold: the old gradient and stray gold hex codes are gone', () => {
    const hits = execSync(`grep -rniE "#(e8b94f|c9952f|e0ae45|c8a14a|e0c47e|fcc11a)\\b|rgba\\((224, ?174, ?69|224, ?196, ?126)" src --include=*.tsx --include=*.ts --include=*.css || true`, { cwd: process.cwd() }).toString().trim();
    expect(hits).toBe('');
  });
});

/* Light-theme pass (Nov 27): the colours that used to be written straight into components. */
describe('light-theme pass tokens', () => {
  const gold = css.match(/@theme \{[\s\S]*?--color-gold:\s*(#[0-9a-f]{6})/i)![1]!;
  const studioInk = css.match(/\[data-layout='studio'\]\[data-theme='dark'\][^{]*\{[^}]*--color-ink:\s*(#[0-9a-f]{6})/i)![1]!;

  for (const theme of ['dark', 'light'] as const) {
    it(`${theme}: menu text reads on the side menu, and text on the bright gold reads`, () => {
      expect(ratio(mix(token(theme, 'text'), token(theme, 'sidebar'), 0.9), token(theme, 'sidebar'))).toBeGreaterThanOrEqual(4.5);
      expect(ratio(token(theme, 'muted'), token(theme, 'sidebar'))).toBeGreaterThanOrEqual(4.5);
      expect(ratio(token(theme, 'on-gold'), gold)).toBeGreaterThanOrEqual(4.5);
    });
    it(`${theme}: LIVE labels read on every ground`, () => {
      for (const g of [...grounds, 'sidebar']) {
        expect(ratio(token(theme, 'live-text'), token(theme, g)), `live on ${g}`).toBeGreaterThanOrEqual(4.5);
        expect(ratio(token(theme, 'live-text-strong'), token(theme, g)), `live strong on ${g}`).toBeGreaterThanOrEqual(4.5);
      }
    });
    it(`${theme}: text reads on the gold-washed job cards`, () => {
      for (const w of ['gold-wash', 'gold-wash-2']) {
        expect(ratio(token(theme, 'text'), token(theme, w)), w).toBeGreaterThanOrEqual(4.5);
        expect(ratio(token(theme, 'muted'), token(theme, w)), w).toBeGreaterThanOrEqual(4.5);
      }
    });
  }

  it('dark mode keeps the old colours exactly', () => {
    for (const [name, hex] of [['sidebar', '#0b0b0c'], ['on-gold', '#0b0b0d'], ['live-text', '#ff8a8d'], ['live-text-strong', '#ffb3b5'], ['live-text-hover', '#ffffff'], ['gold-wash', '#2a2010'], ['gold-wash-2', '#3a2a14']] as const) {
      expect(token('dark', name), name).toBe(hex);
      expect(css.match(new RegExp(`@theme \\{[\\s\\S]*?--color-${name}:\\s*(#[0-9a-f]{6})`, 'i'))?.[1], name).toBe(hex);
    }
    // Studio's dark selected item keeps its old text colour, the Studio page ink.
    expect(css.match(/\[data-layout='studio'\]\[data-theme='dark'\][^{]*\{[^}]*--color-on-gold:\s*(#[0-9a-f]{6})/i)?.[1]).toBe(studioInk);
  });

  it('no component writes the old dark-only colours straight in any more', () => {
    const out = execSync(`grep -rnE "bg-\\[#0b0b0c\\]|#ff8a8d|#ffb3b5|from-\\[#2a2010\\]|from-\\[#3a2a14\\]|bg-gold font-semibold text-ink|Wordmark alwaysDark" src --include=*.tsx || true`, { cwd: process.cwd(), encoding: 'utf8' });
    expect(out.trim()).toBe('');
  });
});
