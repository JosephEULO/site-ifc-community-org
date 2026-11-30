import type { ReactNode } from 'react';

/**
 * Film-style illustrated icons (Joey, 2026-11-26: "Film-style", over gold tiles): a slate, a stopwatch, a film reel,
 * a signed contract, a velvet rope, theatre masks, a director's chair, a film camera, a film strip, a ticket and the
 * Rooms stage door, plus a headshot, script pages, speech bubbles, walkie-talkies and an event pass for the SparkScore card. Drawn
 * here for the Collective in its logo gold with warm shading and a touch of velvet red, flat shapes only (no
 * gradients or ids, so many can sit on one page). Decorative: the text beside each one says what it means. Hover
 * glow comes from the card around it (see FILM_ICON_HOVER).
 */

const G = '#FCC01A'; // logo gold
const D = '#B8841B'; // gold in shadow
const C = '#FFE7A6'; // cream highlight
const K = '#16130e'; // ink
const S = '#5b5246'; // warm steel
const R = '#C8463D'; // velvet red
const RD = '#8E2D27'; // velvet in shadow

const r1 = (n: number) => Math.round(n * 10) / 10;
/** Points around a circle, starting at 12 o'clock. */
const around = (n: number, cx: number, cy: number, radius: number, offset = 0) =>
  Array.from({ length: n }, (_, i) => {
    const a = offset + (i * 2 * Math.PI) / n;
    return { x: r1(cx + radius * Math.sin(a)), y: r1(cy - radius * Math.cos(a)) };
  });
/** A five-point star. */
const star = (cx: number, cy: number, outer: number, inner = outer * 0.45) =>
  Array.from({ length: 10 }, (_, i) => {
    const a = (i * Math.PI) / 5;
    const rr = i % 2 ? inner : outer;
    return `${r1(cx + rr * Math.sin(a))},${r1(cy - rr * Math.cos(a))}`;
  }).join(' ');

const stripes = (y: number) => <path d={`M13 ${y}h6l-4 8H9zM25 ${y}h6l-4 8h-6zM37 ${y}h6l-4 8h-6zM49 ${y}h6l-4 8h-6z`} fill={C} />;
const reelHoles = (cx: number, cy: number, radius: number, hole: number, n = 5) =>
  around(n, cx, cy, radius).map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={hole} fill={K} />);

const ART = {
  /** Workshops: a clapperboard slate. */
  clapper: (
    <>
      <rect x="8" y="27" width="48" height="29" rx="3" fill={G} />
      <path d="M8 47h48v6a3 3 0 0 1-3 3H11a3 3 0 0 1-3-3z" fill={D} />
      <path d="M14 35h22M14 41h28M44 31v12" stroke={K} strokeWidth="2" strokeLinecap="round" opacity=".55" />
      <rect x="8" y="20" width="48" height="8" rx="1.5" fill={K} />
      {stripes(20)}
      <g transform="rotate(-12 9 20)">
        <rect x="8" y="11" width="48" height="8" rx="1.5" fill={K} />
        {stripes(11)}
      </g>
      <circle cx="10" cy="20" r="2.6" fill={G} />
    </>
  ),
  /** Monthly Challenges: a stopwatch with the first minutes gone. */
  stopwatch: (
    <>
      <rect x="28" y="4" width="8" height="5" rx="1.5" fill={D} />
      <rect x="30" y="8.5" width="4" height="6" fill={S} />
      <rect x="45" y="10" width="5" height="7" rx="1.5" fill={D} transform="rotate(40 47.5 13.5)" />
      <circle cx="32" cy="37" r="22" fill={D} />
      <circle cx="31" cy="36" r="21" fill={G} />
      <circle cx="32" cy="37" r="16" fill={C} />
      <path d="M32 37V22a15 15 0 0 1 13 7.5Z" fill={G} opacity=".6" />
      {around(12, 32, 37, 14).map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={i % 3 ? 0.9 : 1.4} fill={K} />)}
      <path d="M32 37 43.3 30.5" stroke={R} strokeWidth="2.5" strokeLinecap="round" />
      <circle cx="32" cy="37" r="2.4" fill={K} />
    </>
  ),
  /** Rough Cuts: a film reel with its film running out. */
  reel: (
    <>
      <rect x="34" y="49" width="29" height="10" fill={S} />
      <path d="M38 50.5h3v2h-3zM45 50.5h3v2h-3zM52 50.5h3v2h-3zM59 50.5h3v2h-3zM38 55.5h3v2h-3zM45 55.5h3v2h-3zM52 55.5h3v2h-3zM59 55.5h3v2h-3z" fill={C} />
      <circle cx="30" cy="31" r="23" fill={D} />
      <circle cx="29" cy="30" r="22" fill={G} />
      {reelHoles(30, 31, 12.5, 5.5)}
      <circle cx="30" cy="31" r="4.5" fill={C} />
      <circle cx="30" cy="31" r="1.8" fill={K} />
    </>
  ),
  /** Member Resources: a signed agreement with a seal. */
  contract: (
    <>
      <path d="M14 5h26l11 11v43H14z" fill={C} />
      <path d="M40 5v11h11z" fill={D} />
      <path d="M20 23h20M20 29h24M20 35h24M20 41h14" stroke={S} strokeWidth="2" strokeLinecap="round" />
      <path d="M20 51c2-4 4-4 5 0s3 4 5-1" stroke={K} strokeWidth="1.8" fill="none" strokeLinecap="round" />
      <path d="M38.5 50 35 60l4.5-2.5 2 4.5 2.5-10zM45.5 50 49 60l-4.5-2.5-2 4.5-2.5-10z" fill={R} />
      <circle cx="42" cy="48" r="7.5" fill={G} />
      <circle cx="42" cy="48" r="5" fill="none" stroke={D} strokeWidth="1.5" />
    </>
  ),
  /** Members-only Lab discussions: brass stanchions and a velvet rope. */
  velvetRope: (
    <>
      {[14, 50].map((cx) => (
        <g key={cx}>
          <ellipse cx={cx} cy="55" rx="9" ry="3.5" fill={D} />
          <rect x={cx - 3} y="20" width="6" height="35" rx="2" fill={G} />
          <rect x={cx + 0.5} y="20" width="2.5" height="35" fill={D} opacity=".6" />
          <circle cx={cx} cy="17" r="5.5" fill={G} />
          <circle cx={cx - 1.8} cy="15.2" r="1.6" fill={C} />
        </g>
      ))}
      <path d="M17 26Q32 47 47 26" stroke={RD} strokeWidth="6" fill="none" strokeLinecap="round" />
      <path d="M17 25Q32 44 47 25" stroke={R} strokeWidth="3.5" fill="none" strokeLinecap="round" />
      <circle cx="17" cy="25" r="2.2" fill={S} />
      <circle cx="47" cy="25" r="2.2" fill={S} />
    </>
  ),
  /** Actors: comedy and tragedy masks. */
  masks: (
    <>
      <g transform="translate(22 12) rotate(10 16 22)">
        <path d="M4 6Q16 1 28 6v16q0 14-12 18Q4 36 4 22z" fill={D} />
        <path d="M8 14l5 2M24 14l-5 2" stroke={K} strokeWidth="1.8" strokeLinecap="round" />
        <ellipse cx="11" cy="18" rx="2.8" ry="2" fill={K} />
        <ellipse cx="21" cy="18" rx="2.8" ry="2" fill={K} />
        <path d="M11 31q5-5 10 0" stroke={K} strokeWidth="2.2" fill="none" strokeLinecap="round" />
      </g>
      <g transform="translate(9 5) rotate(-8 16 22)">
        <path d="M4 6Q16 1 28 6v16q0 14-12 18Q4 36 4 22z" fill={G} />
        <ellipse cx="11" cy="16" rx="3" ry="2.2" fill={K} />
        <ellipse cx="21" cy="16" rx="3" ry="2.2" fill={K} />
        <path d="M10 26q6 8 12 0" stroke={K} strokeWidth="2.2" fill="none" strokeLinecap="round" />
        <circle cx="8" cy="23" r="1.8" fill={C} opacity=".8" />
      </g>
    </>
  ),
  /** Above-the-Line: a director's chair. */
  chair: (
    <>
      <rect x="13" y="8" width="38" height="12" rx="2" fill={G} />
      <polygon points={star(32, 14, 4.2)} fill={K} />
      <path d="M15 6v31M49 6v31" stroke={D} strokeWidth="4" strokeLinecap="round" />
      <path d="M10 27h12M42 27h12" stroke={D} strokeWidth="4" strokeLinecap="round" />
      <rect x="12" y="33" width="40" height="6" rx="2" fill={G} />
      <path d="M17 41l30 17M47 41 17 58" stroke={D} strokeWidth="4" strokeLinecap="round" />
      <path d="M13 59h10M41 59h10" stroke={D} strokeWidth="4" strokeLinecap="round" />
    </>
  ),
  /** Below-the-Line: a film camera with its two reels. */
  camera: (
    <>
      <circle cx="19" cy="20" r="10" fill={D} />
      <circle cx="18.5" cy="19.5" r="9" fill={G} />
      {reelHoles(19, 20, 5, 1.9, 3)}
      <circle cx="38" cy="17" r="12" fill={D} />
      <circle cx="37.5" cy="16.5" r="11" fill={G} />
      {reelHoles(38, 17, 6.2, 2.3, 3)}
      <rect x="24" y="26" width="10" height="5" rx="1.5" fill={S} />
      <rect x="7" y="30" width="36" height="22" rx="3" fill={G} />
      <path d="M7 45h36v4a3 3 0 0 1-3 3H10a3 3 0 0 1-3-3z" fill={D} />
      <path d="M43 36l15-6v26l-15-6z" fill={D} />
      <rect x="43" y="36" width="4" height="14" fill={S} />
      <circle cx="13" cy="36" r="2.2" fill={R} />
      <path d="M25 52l-8 10M25 52v10M25 52l8 10" stroke={S} strokeWidth="3" strokeLinecap="round" />
    </>
  ),
  /** Projects: a strip of film frames. */
  filmstrip: (
    <g transform="rotate(-10 32 32)">
      <rect x="2" y="18" width="60" height="28" rx="2" fill={G} />
      <path d="M5 20.5h4v3H5zM13 20.5h4v3h-4zM21 20.5h4v3h-4zM29 20.5h4v3h-4zM37 20.5h4v3h-4zM45 20.5h4v3h-4zM53 20.5h4v3h-4zM5 40.5h4v3H5zM13 40.5h4v3h-4zM21 40.5h4v3h-4zM29 40.5h4v3h-4zM37 40.5h4v3h-4zM45 40.5h4v3h-4zM53 40.5h4v3h-4z" fill={K} />
      {[6, 25, 44].map((x) => (
        <g key={x}>
          <rect x={x} y="26" width="15" height="12" rx="1" fill={S} />
          <path d={`M${x} 38l5-6 4 4 3-3 3 5z`} fill={D} />
          <circle cx={x + 11} cy="29.5" r="1.6" fill={C} />
        </g>
      ))}
    </g>
  ),
  /** Events: an admit-one ticket. */
  ticket: (
    <g transform="rotate(-12 32 32)">
      <path d="M10 18h44a4 4 0 0 1 4 4v6a4 4 0 0 0 0 8v6a4 4 0 0 1-4 4H10a4 4 0 0 1-4-4v-6a4 4 0 0 0 0-8v-6a4 4 0 0 1 4-4z" fill={G} />
      <path d="M44 21v22" stroke={D} strokeWidth="2" strokeDasharray="2 3" />
      <path d="M13 27h22M13 33h18M13 39h12" stroke={D} strokeWidth="2.5" strokeLinecap="round" />
      <polygon points={star(51, 32, 4.5)} fill={R} />
    </g>
  ),
  /** SparkScore Check-ins and the Engagement Card: an event pass on a lanyard, its QR code scanned at the door. */
  pass: (
    <>
      <path d="M20 4l9 17M44 4l-9 17" stroke={R} strokeWidth="4" strokeLinecap="round" />
      <path d="M20 4l9 17" stroke={RD} strokeWidth="1.5" strokeLinecap="round" transform="translate(1.5 0)" />
      <rect x="27" y="18" width="10" height="7" rx="2" fill={S} />
      <rect x="14" y="23" width="36" height="37" rx="5" fill={G} />
      <rect x="14" y="23" width="36" height="8" rx="4" fill={D} />
      <rect x="28" y="25.5" width="8" height="2.5" rx="1.2" fill={K} />
      <rect x="21" y="34" width="22" height="22" rx="2" fill={C} />
      <path d="M23 36h6v6h-6zM35 36h6v6h-6zM23 48h6v6h-6z" fill={K} />
      <path d="M25 38h2v2h-2zM37 38h2v2h-2zM25 50h2v2h-2z" fill={C} />
      <path d="M31 36h2v2h-2zM31 40h2v4h-2zM35 44h2v2h-2zM39 44h2v4h-2zM31 48h4v2h-4zM37 50h4v2h-4zM31 52h2v2h-2zM35 52h2v2h-2zM39 54h2v-2" fill={K} />
    </>
  ),
  /** Casting Calls: a megaphone. */
  megaphone: (
    <>
      <rect x="8" y="25" width="8" height="14" rx="2" fill={D} />
      <path d="M15 26 44 12v40L15 38z" fill={G} />
      <rect x="22" y="38" width="5" height="12" rx="2" fill={S} transform="rotate(-10 24.5 44)" />
      <ellipse cx="44" cy="32" rx="5" ry="20" fill={D} />
      <ellipse cx="44" cy="32" rx="3" ry="16" fill={K} />
      <path d="M53 24q4 8 0 16M57 19q7 13 0 26" stroke={C} strokeWidth="2.2" fill="none" strokeLinecap="round" />
    </>
  ),
  /** Job Board: a call sheet on a clipboard. */
  callSheet: (
    <>
      <rect x="12" y="8" width="40" height="52" rx="4" fill={D} />
      <rect x="16" y="14" width="32" height="42" rx="1" fill={C} />
      <rect x="24" y="5" width="16" height="9" rx="2" fill={S} />
      <rect x="27" y="7" width="10" height="4" rx="1" fill={G} />
      {[22, 31, 40].map((y) => (
        <g key={y}>
          <rect x="20" y={y} width="5" height="5" rx="1" fill={G} />
          <path d={`M29 ${y + 2.5}h14`} stroke={S} strokeWidth="2" strokeLinecap="round" />
        </g>
      ))}
      <path d="M20.8 24.5l1.4 1.4 2.4-2.8" stroke={K} strokeWidth="1.4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  /** Rooms (Joey picked C, 2026-11-28): a dressing-room door with a star and a frame of bulbs. */
  stageDoor: (
    <>
      <rect x="15" y="9" width="34" height="50" rx="2" fill={D} />
      <rect x="19" y="13" width="26" height="46" fill={G} />
      <polygon points={star(32, 28, 8)} fill={R} />
      <circle cx="40" cy="41" r="2" fill={K} />
      {[13, 21, 29, 37, 45, 53].map((y) => (
        <g key={y}>
          <circle cx="11" cy={y} r="2.2" fill={C} />
          <circle cx="53" cy={y} r="2.2" fill={C} />
        </g>
      ))}
      {[19, 26, 32, 38, 45].map((x) => <circle key={x} cx={x} cy="5" r="2.2" fill={C} />)}
      <rect x="6" y="59" width="52" height="3" rx="1" fill={S} />
    </>
  ),
  /** SparkScore, Profile: a signed 8x10 headshot with a gold star. */
  headshot: (
    <>
      <g transform="rotate(-6 32 32)">
        <rect x="12" y="7" width="40" height="51" rx="2" fill={D} />
        <rect x="10" y="5" width="40" height="51" rx="2" fill={C} />
        <rect x="14" y="9" width="32" height="34" fill={G} />
        <circle cx="30" cy="22" r="7" fill={K} />
        <path d="M17 43c1.2-8.5 6.5-12 13-12s11.8 3.5 13 12z" fill={K} />
        <path d="M16 48h20M16 52h12" stroke={S} strokeWidth="2" strokeLinecap="round" />
      </g>
      <polygon points={star(49, 11, 7.5)} fill={R} />
    </>
  ),
  /** SparkScore, Posts: script pages with brass brads and a pencil. */
  script: (
    <>
      <path d="M18 9h26l8 8v42H18z" fill={D} />
      <path d="M14 6h26l8 8v42H14z" fill={C} />
      <path d="M40 6v8h8z" fill={D} />
      {[16, 31, 46].map((y) => <circle key={y} cx="19" cy={y} r="2" fill={G} />)}
      <path d="M28 18h10M29 31h8" stroke={K} strokeWidth="2.2" strokeLinecap="round" />
      <path d="M25 23h16M25 27h13M25 35h16M25 39h11" stroke={S} strokeWidth="2" strokeLinecap="round" />
      <g transform="rotate(38 47 42)">
        <rect x="43.5" y="22" width="7" height="27" fill={G} />
        <rect x="47" y="22" width="3.5" height="27" fill={D} />
        <rect x="43.5" y="18" width="7" height="5" rx="1" fill={R} />
        <path d="M43.5 49h7l-3.5 8z" fill={C} />
        <path d="M46.2 54h1.6l-.8 3z" fill={K} />
      </g>
    </>
  ),
  /** SparkScore, Comments: two speech bubbles, a reply over a post. */
  speech: (
    <>
      <path d="M22 7h30a5 5 0 0 1 5 5v16a5 5 0 0 1-5 5h-3v8l-9-8H22a5 5 0 0 1-5-5V12a5 5 0 0 1 5-5z" fill={C} />
      {[30, 37.5, 45].map((cx) => <circle key={cx} cx={cx} cy="20" r="2.4" fill={S} />)}
      <path d="M12 26h26a5 5 0 0 1 5 5v14a5 5 0 0 1-5 5H24l-9 8v-8h-3a5 5 0 0 1-5-5V31a5 5 0 0 1 5-5z" fill={D} />
      <path d="M11 25h26a5 5 0 0 1 5 5v14a5 5 0 0 1-5 5H23l-9 8v-8h-3a5 5 0 0 1-5-5V30a5 5 0 0 1 5-5z" fill={G} />
      <path d="M13 33h21M13 40h14" stroke={K} strokeWidth="2.4" strokeLinecap="round" opacity=".55" />
    </>
  ),
  /** SparkScore, Connections: a pair of crew walkie-talkies, one calling the other. */
  walkie: (
    <>
      <rect x="45" y="6" width="3.5" height="16" rx="1.5" fill={S} />
      <rect x="34" y="19" width="18" height="34" rx="4" fill={S} />
      <rect x="37" y="25" width="12" height="9" rx="1.5" fill={K} />
      <path d="M38 39h10M38 43h10M38 47h10" stroke={K} strokeWidth="1.8" strokeLinecap="round" opacity=".6" />
      <rect x="14" y="9" width="4" height="16" rx="1.5" fill={D} />
      <rect x="12" y="23" width="20" height="36" rx="4" fill={D} />
      <rect x="11" y="22" width="20" height="36" rx="4" fill={G} />
      <rect x="14" y="28" width="14" height="10" rx="1.5" fill={K} />
      <path d="M16 33h6" stroke={C} strokeWidth="1.6" strokeLinecap="round" />
      <path d="M15 43h12M15 47h12M15 51h12" stroke={D} strokeWidth="2" strokeLinecap="round" />
      <circle cx="26" cy="25.5" r="1.8" fill={R} />
      <path d="M24 10q6-5 12 0M21 5q9-7 18 0" stroke={C} strokeWidth="2.2" fill="none" strokeLinecap="round" />
    </>
  ),
} satisfies Record<string, ReactNode>;

export type FilmArt = keyof typeof ART;

/** Classes for the card or button around a FilmIcon (it carries `group`): a soft gold glow and a small lift on hover. */
export const FILM_ICON_HOVER =
  'transition duration-200 group-hover:drop-shadow-[0_0_12px_rgba(252,193,26,0.45)] group-focus-visible:drop-shadow-[0_0_12px_rgba(252,193,26,0.45)] motion-safe:group-hover:-translate-y-0.5 motion-reduce:transition-none';

export function FilmIcon({ name, className = 'size-14' }: { name: FilmArt; className?: string }) {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" focusable="false" className={className}>
      {ART[name]}
    </svg>
  );
}
