import type { PatternId } from './types';

const F = 'fill="rgba(0,0,0,0.38)"';
const S = 'stroke="rgba(0,0,0,0.42)" fill="none" stroke-width="1.6"';
const tile = (w: number, h: number, inner: string) =>
  `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${inner}</svg>`)}")`;

/** Each group's pattern, laid over its color on passes and swatches so Blue and Purple never rely on color alone. */
export const PATTERNS: Record<PatternId, string> = {
  solid: 'none',
  dots: tile(12, 12, `<circle cx="6" cy="6" r="2.2" ${F}/>`),
  stars: tile(16, 16, `<path d="M8 2.5l1.6 3.4 3.7.4-2.8 2.5.8 3.7L8 10.6 4.7 12.5l.8-3.7L2.7 6.3l3.7-.4z" ${F}/>`),
  bars: tile(12, 12, `<rect width="12" height="3.5" ${F}/>`),
  stripes: tile(12, 12, '<path d="M-3 3l6-6M0 12L12 0M9 15l6-6" stroke="rgba(0,0,0,0.42)" stroke-width="3"/>'),
  checks: tile(12, 12, `<rect width="6" height="6" ${F}/><rect x="6" y="6" width="6" height="6" ${F}/>`),
  waves: tile(20, 10, `<path d="M0 5 Q5 0 10 5 T20 5" ${S}/>`),
  sound: tile(16, 16, `<rect x="1" y="6" width="2" height="4" ${F}/><rect x="5" y="3" width="2" height="10" ${F}/><rect x="9" y="1" width="2" height="14" ${F}/><rect x="13" y="5" width="2" height="6" ${F}/>`),
  triangles: tile(14, 12, `<path d="M7 2l5 8H2z" ${F}/>`),
  zigzag: tile(16, 8, `<path d="M0 6l4-4 4 4 4-4 4 4" ${S}/>`),
};

export const PATTERN_IDS = Object.keys(PATTERNS) as PatternId[];
