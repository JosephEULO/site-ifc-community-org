/**
 * A badge's look (BADGE-001; owner, Dec 23, 2026: "more visually appealing and lest cartoony"): a medallion like a cinema
 * lens, dark glass in a slim gold rim with focus marks round it, and the badge's own line icon in gold. It matches the
 * SparkScore's countdown ring. Not earned yet, it is the same shape as a quiet outline. Luminary, the top badge, keeps its
 * own art, the festival laurel (LuminaryMark).
 */
import clsx from 'clsx';
import { useId } from 'react';
import { BADGE_ICON, FELLOW_LEVEL, isFellowBadge, TOP_BADGE, type BadgeId } from '@/core/badges';
import { Icon } from '@/design-system';
import { LuminaryMark } from './LuminaryMark';

export function BadgeMark({ id, earned = true, className = 'size-12' }: { id: BadgeId; earned?: boolean; className?: string }) {
  // One gradient per drawing, so two badges on a page never share (or lose) each other's gold.
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  if (id === TOP_BADGE) return <LuminaryMark earned={earned} className={className} />;
  return (
    <span aria-hidden className={clsx('relative inline-block shrink-0', className)}>
      <svg viewBox="0 0 64 64" className="absolute inset-0 size-full">
        {earned ? (
          <>
            <defs>
              <linearGradient id={`rim-${uid}`} x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" style={{ stopColor: 'var(--color-luminary-light)' }} />
                <stop offset="0.3" style={{ stopColor: 'var(--color-gold)' }} />
                <stop offset="0.65" style={{ stopColor: 'var(--color-luminary-deep)' }} />
                <stop offset="1" style={{ stopColor: 'var(--color-luminary-shadow)' }} />
              </linearGradient>
              <radialGradient id={`glass-${uid}`} cx="0.36" cy="0.28" r="0.85">
                <stop offset="0" stopColor="#5a4312" />
                <stop offset="0.5" stopColor="#241b0d" />
                <stop offset="1" stopColor="#0f0c07" />
              </radialGradient>
            </defs>
            <circle cx="32" cy="32" r="29.5" fill={`url(#glass-${uid})`} stroke={`url(#rim-${uid})`} strokeWidth="3" />
            {/* The lens's focus marks: 36 short ticks. */}
            <circle cx="32" cy="32" r="25" fill="none" className="stroke-gold" strokeOpacity="0.55" strokeWidth="2" strokeDasharray="0.7 3.663" />
            <circle cx="32" cy="32" r="21.5" fill="none" className="stroke-gold" strokeOpacity="0.35" strokeWidth="0.8" />
          </>
        ) : (
          <>
            <circle cx="32" cy="32" r="30" className="fill-surface-2/60 stroke-line" strokeWidth="1.5" />
            <circle cx="32" cy="32" r="21.5" fill="none" className="stroke-line" strokeWidth="0.8" />
          </>
        )}
      </svg>
      <span className="absolute inset-0 grid place-items-center">
        <Icon name={BADGE_ICON[id]} className={clsx('size-[40%] [&_path]:stroke-[1.7]', earned ? 'text-gold' : 'text-muted')} />
      </span>
      {/* Collective Fellow's level, I to IV, on the rim. */}
      {isFellowBadge(id) && FELLOW_LEVEL[id] && (
        <span className={clsx('absolute bottom-0 left-1/2 -translate-x-1/2 translate-y-1/4 rounded-full px-1 font-display text-[0.65rem] font-bold leading-tight', earned ? 'bg-gold text-ink' : 'border border-line bg-surface text-muted')}>{FELLOW_LEVEL[id]}</span>
      )}
    </span>
  );
}
