/**
 * A badge's look (Badges, Nov 17): a small clapperboard in the logo's gold (--color-gold, the logo's own yellow since Nov 26,
 * the same as the buttons), with the badge's own icon on the slate. A badge not earned yet is the same clapper in grey.
 * Luminary, the top badge, has its own art instead: the festival laurel (LuminaryMark).
 */
import clsx from 'clsx';
import { BADGE_ICON, FELLOW_LEVEL, isFellowBadge, TOP_BADGE, type BadgeId } from '@/core/badges';
import { Icon } from '@/design-system';
import { LuminaryMark } from './LuminaryMark';

export function BadgeMark({ id, earned = true, className = 'size-12' }: { id: BadgeId; earned?: boolean; className?: string }) {
  if (id === TOP_BADGE) return <LuminaryMark earned={earned} className={className} />;
  return (
    <span aria-hidden className={clsx('relative inline-block shrink-0', className)}>
      <svg viewBox="0 0 48 48" className="absolute inset-0 size-full">
        {/* The clapstick, tipped open, with its stripes. */}
        <g transform="rotate(-12 6 15)">
          <rect x="5" y="7" width="38" height="8" rx="1.5" className={earned ? 'fill-gold' : 'fill-surface-2 stroke-line'} strokeWidth={earned ? 0 : 1.5} />
          <path d="M12 7l-4 8M21 7l-4 8M30 7l-4 8M39 7l-4 8" className={earned ? 'stroke-ink/70' : 'stroke-line'} strokeWidth="2.5" />
        </g>
        {/* The slate. */}
        <rect x="5" y="17" width="38" height="27" rx="3" className={earned ? 'fill-gold' : 'fill-surface-2 stroke-line'} strokeWidth={earned ? 0 : 1.5} />
      </svg>
      <span className="absolute inset-x-0 bottom-[4%] top-[36%] grid place-items-center">
        <Icon name={BADGE_ICON[id]} className={clsx('size-[62%] [&_path]:stroke-[2.2]', earned ? 'text-ink' : 'text-muted')} />
      </span>
      {/* Collective Fellow's level, I to IV, in the slate's corner. */}
      {isFellowBadge(id) && FELLOW_LEVEL[id] && (
        <span className={clsx('absolute bottom-0 end-0 rounded-sm px-0.5 font-display text-[0.6rem] font-bold leading-none', earned ? 'bg-ink text-gold' : 'bg-surface-2 text-muted')}>{FELLOW_LEVEL[id]}</span>
      )}
    </span>
  );
}
