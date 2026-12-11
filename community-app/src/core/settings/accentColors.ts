/**
 * The accent colours members can pick (see accent.ts). Kept free of imports so the settings store can use it.
 * Each has a dark-theme and a light-theme value; styles.css ([data-accent=...]) has the same values and the soft tints.
 */
export const ACCENTS = [
  { id: 'gold', dark: '#fcc01a', light: '#836102' },
  { id: 'amber', dark: '#ff9a3d', light: '#a64b00' },
  { id: 'rose', dark: '#ff7eb6', light: '#b0245f' },
  { id: 'violet', dark: '#b493ff', light: '#6a3fd0' },
  { id: 'blue', dark: '#7eaaff', light: '#2b5bd0' },
  { id: 'cyan', dark: '#46d3e6', light: '#00697b' },
  { id: 'emerald', dark: '#4fd68c', light: '#1a7240' },
  { id: 'silver', dark: '#d4d4da', light: '#4c4c55' },
] as const;

export type AccentChoice = (typeof ACCENTS)[number]['id'];
export const DEFAULT_ACCENT: AccentChoice = 'gold';
export const ACCENT_IDS: readonly AccentChoice[] = ACCENTS.map((a) => a.id);

export const isAccent = (v: unknown): v is AccentChoice => typeof v === 'string' && (ACCENT_IDS as readonly string[]).includes(v);
