/**
 * A badge's look (Badges, Nov 17): a small clapperboard in the logo's gold (the same #e8b94f to #c9952f gradient as the
 * logo and the buttons), with the badge's own icon on the slate. A badge not earned yet is the same clapper in grey.
 */
import clsx from 'clsx';
import { useId } from 'react';
import { BADGE_ICON, type BadgeId } from '@/core/badges';
import { Icon } from '@/design-system';

export function BadgeMark({ id, earned = true, className = 'size-12' }: { id: BadgeId; earned?: boolean; className?: string }) {
  const gradient = useId();
  return (
    <span aria-hidden className={clsx('relative inline-block shrink-0', className)}>
      <svg viewBox="0 0 48 48" className="absolute inset-0 size-full">
        <defs>
          <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#e8b94f" />
            <stop offset="1" stopColor="#c9952f" />
          </linearGradient>
        </defs>
        {/* The clapstick, tipped open, with its stripes. */}
        <g transform="rotate(-12 6 15)">
          <rect x="5" y="7" width="38" height="8" rx="1.5" className={earned ? undefined : 'fill-surface-2 stroke-line'} fill={earned ? `url(#${gradient})` : undefined} strokeWidth={earned ? 0 : 1.5} />
          <path d="M12 7l-4 8M21 7l-4 8M30 7l-4 8M39 7l-4 8" className={earned ? 'stroke-ink/70' : 'stroke-line'} strokeWidth="2.5" />
        </g>
        {/* The slate. */}
        <rect x="5" y="17" width="38" height="27" rx="3" className={earned ? undefined : 'fill-surface-2 stroke-line'} fill={earned ? `url(#${gradient})` : undefined} strokeWidth={earned ? 0 : 1.5} />
      </svg>
      <span className="absolute inset-x-0 bottom-[4%] top-[36%] grid place-items-center">
        <Icon name={BADGE_ICON[id]} className={clsx('size-[62%] [&_path]:stroke-[2.2]', earned ? 'text-ink' : 'text-muted')} />
      </span>
    </span>
  );
}
