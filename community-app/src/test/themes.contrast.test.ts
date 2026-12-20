import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_THEME, THEMES, contrast, mixHex, themeTokens, type ThemeId } from '@/core/themes/themes';

/**
 * WCAG AA for every colour theme (THEMES-001). A theme's page is the stylesheet's dark or light tokens (for its mode) with
 * the theme's own tokens on top, exactly as ThemeController sets them, so every pair the existing contrast test checks
 * for the two built-in themes is checked here for each theme too, plus the theme's own pairs from the approved preview.
 */
const css = readFileSync(resolve(process.cwd(), 'src/styles.css'), 'utf8');
const base = (mode: 'dark' | 'light') => {
  const block = css.match(new RegExp(`\\[data-theme='${mode}'\\]\\s*\\{[^}]*\\}`))![0];
  return Object.fromEntries([...block.matchAll(/--color-([a-z0-9-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1]!, m[2]!.toLowerCase()]));
};
const tokensOf = (id: ThemeId) => {
  const def = THEMES.find((t) => t.id === id)!;
  const own = Object.fromEntries(Object.entries(themeTokens(id)).map(([k, v]) => [k.replace('--color-', ''), v]));
  return { ...base(def.mode), ...own } as Record<string, string>;
};

const grounds = ['ink', 'surface', 'surface-2', 'field', 'tungsten-soft', 'projector-soft'];
const texts = ['text', 'muted', 'tungsten', 'projector', 'danger', 'success', 'warning', 'info', 'love', 'cat-actor', 'cat-artist', 'cat-filmmaker'];

it('Golden Hour is today’s look: it sets no colours, and its picker card uses the app’s real dark tokens', () => {
  expect(themeTokens(DEFAULT_THEME)).toEqual({});
  const g = THEMES.find((t) => t.id === DEFAULT_THEME)!;
  const dark = base('dark');
  expect([g.bg, g.card, g.text, g.muted, g.line, g.accent, g.onAccent]).toEqual([dark.ink, dark.surface, dark.text, dark.muted, dark.line, dark.tungsten, dark['on-gold']]);
});

for (const def of THEMES.filter((t) => t.id !== DEFAULT_THEME)) {
  describe(`${def.id} (${def.mode}) meets WCAG AA`, () => {
    const t = tokensOf(def.id);
    const r = (a: string, b: string) => contrast(t[a] ?? a, t[b] ?? b);

    it('text, muted text and both accents (links) read at 4.5:1 on the page and on cards', () => {
      for (const fg of [def.text, def.muted, def.accent, def.accent2]) {
        for (const bg of [def.bg, def.card]) expect(contrast(fg, bg), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
      }
    });
    it('button text on the accent reads at 4.5:1 (its own on-accent colour and the page colour the buttons use)', () => {
      expect(contrast(def.onAccent, def.accent)).toBeGreaterThanOrEqual(4.5);
      expect(r('ink', 'tungsten')).toBeGreaterThanOrEqual(4.5);
      expect(r('on-pick', 'pick')).toBeGreaterThanOrEqual(4.5);
    });
    for (const fg of texts) {
      it(`${fg} reads at 4.5:1 on every ground`, () => {
        for (const g of grounds) expect(r(fg, g), `${fg} on ${g}`).toBeGreaterThanOrEqual(4.5);
      });
    }
    it('menu headings read on the side menu and the page', () => {
      for (const g of ['sidebar', 'ink', 'surface']) expect(r('menu-heading', g), g).toBeGreaterThanOrEqual(4.5);
      expect(contrast(mixHex(t.text!, t.sidebar!, 0.9), t.sidebar!)).toBeGreaterThanOrEqual(4.5);
      expect(r('muted', 'sidebar')).toBeGreaterThanOrEqual(4.5);
    });
    it('main text at 70% still reads at 4.5:1', () => {
      for (const g of grounds) expect(contrast(mixHex(t.text!, t[g]!, 0.7), t[g]!), g).toBeGreaterThanOrEqual(4.5);
    });
    it('borders and controls stand out at 3:1 (field border on cards, focus ring on every ground, score hues)', () => {
      expect(r('field-line', 'surface')).toBeGreaterThanOrEqual(3);
      for (const g of grounds) expect(r('tungsten', g), g).toBeGreaterThanOrEqual(3);
      for (const id of ['profile', 'posts', 'comments', 'connections', 'projects', 'challenges', 'events', 'checkins']) {
        for (const g of ['surface', 'surface-2']) expect(r(`score-${id}`, g), `${id} on ${g}`).toBeGreaterThanOrEqual(3);
      }
    });
    it('LIVE labels and the gold-washed job cards still read', () => {
      for (const g of [...grounds, 'sidebar']) {
        expect(r('live-text', g), g).toBeGreaterThanOrEqual(4.5);
        expect(r('live-text-strong', g), g).toBeGreaterThanOrEqual(4.5);
      }
      for (const w of ['gold-wash', 'gold-wash-2']) {
        expect(r('text', w), w).toBeGreaterThanOrEqual(4.5);
        expect(r('muted', w), w).toBeGreaterThanOrEqual(4.5);
      }
    });
  });
}
