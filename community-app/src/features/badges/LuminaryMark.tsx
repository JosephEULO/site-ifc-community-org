/**
 * The Luminary badge's art (Joey, Nov 30: "I lke B", the festival laurel): the laurel from festival posters around a gold
 * star, in the logo's gold (--color-gold, with the --color-luminary-* tones around it). Not earned yet, it's the same laurel and star as a grey outline. Drawn from
 * ifc-phase2/sparkscore-look/luminary-badge-gen.py (laurel()), so it matches the preview Joey picked from.
 */
import clsx from 'clsx';
import { useId } from 'react';

/** Each leaf: centre x, centre y and its turn, on a 64 x 64 grid. Six pairs a side, rising from the stem. */
const LEAVES: readonly (readonly [number, number, number])[] = [
  [21.35, 55.84, 143], [21.49, 48.59, 96], [13.57, 50.19, 165], [16.41, 43.51, 118],
  [8.47, 42.03, 187], [13.61, 36.91, 140], [6.8, 32.56, 209], [13.49, 29.74, 162],
  [8.8, 23.15, 231], [16.06, 23.04, 184], [14.18, 15.18, 253], [20.95, 17.79, 206],
  [42.65, 55.84, 217], [42.51, 48.59, 264], [50.43, 50.19, 195], [47.59, 43.51, 242],
  [55.53, 42.03, 173], [50.39, 36.91, 220], [57.2, 32.56, 151], [50.51, 29.74, 198],
  [55.2, 23.15, 129], [47.94, 23.04, 176], [49.82, 15.18, 107], [43.05, 17.79, 154],
];
const STEM = 'M26.31 54.25 A22 22 0 0 1 17.86 16.15 M37.69 54.25 A22 22 0 0 0 46.14 16.15';
const STAR = '32.0,22.0 34.47,28.6 41.51,28.91 35.99,33.3 37.88,40.09 32.0,36.2 26.12,40.09 28.01,33.3 22.49,28.91 29.53,28.6';
const STAR_SHINE = '32.0,27.5 33.12,30.46 36.28,30.61 33.81,32.59 34.65,35.64 32.0,33.9 29.35,35.64 30.19,32.59 27.72,30.61 30.88,30.46';

export function LuminaryMark({ earned = true, className = 'size-12' }: { earned?: boolean; className?: string }) {
  // One gradient per drawing, so two badges on a page never share (or lose) each other's gold.
  const gold = `lum-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const leaves = LEAVES.map(([x, y, turn]) => <ellipse key={`${x}-${y}`} cx={x} cy={y} rx="1.9" ry="4.6" transform={`rotate(${turn} ${x} ${y})`} />);
  return (
    <svg viewBox="0 0 64 64" aria-hidden className={clsx('shrink-0', className)}>
      {earned ? (
        <>
          <defs>
            <linearGradient id={gold} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" style={{ stopColor: 'var(--color-luminary-light)' }} />
              <stop offset="0.35" style={{ stopColor: 'var(--color-gold)' }} />
              <stop offset="0.7" style={{ stopColor: 'var(--color-luminary-deep)' }} />
              <stop offset="1" style={{ stopColor: 'var(--color-luminary-shadow)' }} />
            </linearGradient>
          </defs>
          <path d={STEM} fill="none" stroke={`url(#${gold})`} strokeWidth="1.2" strokeLinecap="round" />
          <g fill={`url(#${gold})`}>{leaves}</g>
          <circle cx="32" cy="32" r="12" className="fill-gold" opacity="0.12" />
          <polygon points={STAR} fill={`url(#${gold})`} />
          <polygon points={STAR_SHINE} style={{ fill: 'var(--color-luminary-light)' }} opacity="0.6" />
        </>
      ) : (
        <>
          <g fill="none" className="stroke-line" strokeWidth="1">
            {leaves}
            <path d={STEM} strokeWidth="1.2" strokeLinecap="round" />
          </g>
          <polygon points={STAR} fill="none" className="stroke-muted" strokeWidth="1.4" strokeLinejoin="round" />
        </>
      )}
    </svg>
  );
}
