/**
 * Colour themes (THEMES-001, member_themes switch, off to start). The owner, Dec 2026: "I want to create a set of appearance
 * choices with colors that complement each other for users to choose from", then "Give me two more light options", and on
 * Dec 20 "Can we make the clapperboard in the logo change color too depending on what the user chooses?".
 *
 * The approved preview (previews/themes/index.html, its TOKENS list) is the source of these values. Three were changed
 * by the smallest step that makes them pass WCAG AA (src/test/themes.contrast.test.ts):
 *   - Script Paper accent #9a6a00 -> #936500 (it read 4.20:1 on the cream page),
 *   - Daylight accent2 #c0582b -> #b85429 (4.18:1 on the card),
 *   - Darkroom accent #e5483f -> #e7544b (4.45:1 on the card; also lifted enough to read on the raised grey and the red-tinted panels), and its text on buttons #fff -> the page colour #121212
 *     (white read 3.94:1 on the red; the app's buttons use the page colour anyway).
 * Matinee's accent2 was already darkened to #8a5a10 in the preview for the same reason.
 *
 * ONE LINE PER THEME: to drop a theme, delete its line and run `pnpm gen:modules` (it regenerates the data service's
 * copy of the id list, cloudflare/data/src/themeIds.generated.js). A member who had picked it falls back to Golden Hour.
 * The logo variants for a theme are made by scripts/themes/recolor-logo.py, which reads this file.
 *
 * Golden Hour is today's look. Its values here are the app's real dark tokens (styles.css), used only to draw its card in
 * the picker: choosing it sets nothing on the page, so it looks exactly as the site does now.
 */
export type ThemeMode = 'dark' | 'light';

export interface ThemeDef {
  id: string;
  mode: ThemeMode;
  bg: string; card: string; text: string; muted: string; line: string;
  accent: string; accent2: string; onAccent: string;
}

export const THEMES = [
  { id: 'golden_hour', mode: 'dark', bg: '#0b0b0d', card: '#121215', text: '#f2f1ee', muted: '#b0b0b4', line: '#2a2a30', accent: '#fcc01a', accent2: '#e0a94a', onAccent: '#0b0b0d' },
  { id: 'noir', mode: 'dark', bg: '#000000', card: '#101010', text: '#f5f5f5', muted: '#9a9a9a', line: '#2a2a2a', accent: '#d9d9d9', accent2: '#8f8f8f', onAccent: '#000000' },
  { id: 'technicolor', mode: 'dark', bg: '#1a0f1f', card: '#24152b', text: '#fbeef2', muted: '#c4a9b8', line: '#3a2442', accent: '#ff5a5f', accent2: '#f2c14e', onAccent: '#1a0f1f' },
  { id: 'blue_hour', mode: 'dark', bg: '#0a1224', card: '#111c33', text: '#e8f0ff', muted: '#93a3c2', line: '#1f2d4d', accent: '#5ad1e6', accent2: '#8ea7ff', onAccent: '#0a1224' },
  { id: 'darkroom', mode: 'dark', bg: '#121212', card: '#1b1918', text: '#f1e9e4', muted: '#a89a92', line: '#2c2826', accent: '#e7544b', accent2: '#c98a5b', onAccent: '#121212' },
  { id: 'neon_night', mode: 'dark', bg: '#0d0a1a', card: '#161029', text: '#f3ecff', muted: '#a99cc7', line: '#2a2047', accent: '#ff4fb3', accent2: '#4fc3ff', onAccent: '#0d0a1a' },
  { id: 'script_paper', mode: 'light', bg: '#f6f1e6', card: '#fffaf0', text: '#1c1a16', muted: '#6b6457', line: '#e4dccb', accent: '#936500', accent2: '#3d3a33', onAccent: '#ffffff' },
  { id: 'daylight', mode: 'light', bg: '#ffffff', card: '#f5f7f8', text: '#10181b', muted: '#5d6b70', line: '#e1e7ea', accent: '#00707a', accent2: '#b85429', onAccent: '#ffffff' },
  { id: 'matinee', mode: 'light', bg: '#fbf3f1', card: '#fffaf8', text: '#2a1416', muted: '#7a5d5f', line: '#eddcd8', accent: '#8c1d3a', accent2: '#8a5a10', onAccent: '#ffffff' },
  { id: 'location_scout', mode: 'light', bg: '#f1f4ee', card: '#fafcf7', text: '#18211a', muted: '#5f6b5f', line: '#dde4d6', accent: '#b04e2a', accent2: '#3f6b4e', onAccent: '#ffffff' },
] as const satisfies readonly ThemeDef[];

export type ThemeId = (typeof THEMES)[number]['id'];
export const DEFAULT_THEME: ThemeId = 'golden_hour';
export const THEME_IDS: readonly ThemeId[] = THEMES.map((t) => t.id);

export const isThemeId = (v: unknown): v is ThemeId => typeof v === 'string' && (THEME_IDS as readonly string[]).includes(v);
export const themeById = (id: ThemeId): ThemeDef => THEMES.find((t) => t.id === id)!;

/* ---- colour arithmetic (also used by the contrast test) ---- */
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
/** `fg` laid over `bg` at `alpha` (0..1), as a hex colour. */
export const mixHex = (fg: string, bg: string, alpha: number) => {
  const [f, b] = [rgb(fg), rgb(bg)];
  return '#' + f.map((c, i) => Math.round(c * alpha + b[i]! * (1 - alpha)).toString(16).padStart(2, '0')).join('');
};
export const luminance = (hex: string) => {
  const [r, g, b] = rgb(hex).map((c) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
export const contrast = (a: string, b: string) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05); };

/**
 * The app's colour tokens for a theme (CSS custom property name -> value), set on <html> while the theme is chosen.
 * Golden Hour returns none: the stylesheet's own dark tokens are today's look. Only the page, card, line, text and accent
 * tokens follow a theme; badges, passes, role colours, scores, and LIVE labels keep the
 * stylesheet's dark or light values for the theme's mode, as with the accent colours.
 */
export function themeTokens(id: ThemeId): Record<string, string> {
  if (id === DEFAULT_THEME) return {};
  const t: ThemeDef = themeById(id);
  const dark = t.mode === 'dark';
  // Raised elements and inputs: a touch lighter than cards on dark themes; the page colour on light ones (so the accent, set
  // to read on page and card, reads on them too).
  const surface2 = dark ? mixHex(t.text, t.card, 0.03) : t.bg;
  // The faintest muted-to-card blend that still stands out from the card at 3:1 (WCAG non-text contrast).
  let fieldLine = t.muted;
  for (let a = 0.5; a <= 1; a += 0.05) { const c = mixHex(t.muted, t.card, a); if (contrast(c, t.card) >= 3) { fieldLine = c; break; } }
  const soft = mixHex(t.accent, dark ? t.bg : t.card, dark ? 0.08 : 0.05);
  const wash = mixHex(t.accent, dark ? t.bg : t.card, dark ? 0.14 : 0.09);
  return {
    '--color-ink': t.bg,
    '--color-surface': t.card,
    '--color-surface-2': surface2,
    '--color-line': t.line,
    '--color-field': surface2,
    '--color-field-line': fieldLine,
    '--color-text': t.text,
    '--color-muted': t.muted,
    '--color-sidebar': t.bg,
    '--color-tungsten': t.accent,
    '--color-tungsten-soft': soft,
    '--color-projector': t.accent,
    '--color-projector-soft': soft,
    '--color-pick': t.accent,
    '--color-on-pick': t.onAccent,
    '--color-on-gold': t.onAccent,
    '--color-menu-heading': t.accent,
    '--color-accent-2': t.accent2,
    // The job cards' gradient, tinted with the theme's accent instead of gold.
    '--color-gold-wash': soft,
    '--color-gold-wash-2': wash,
  };
}

/** What the first-paint script in index.html reads from this browser (key THEME_BOOT_KEY). */
export interface ThemeBoot { id: ThemeId; mode: ThemeMode; vars: Record<string, string> }
export const THEME_BOOT_KEY = 'ifc-theme-v1';
