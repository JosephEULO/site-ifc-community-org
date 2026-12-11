/**
 * Small line icons the Studio event rows use (map pin, clock, calendar, tag) that the shared icon set doesn't have.
 * Decorative: the text next to each one says what it means.
 */
import clsx from 'clsx';

const PATHS = {
  pin: 'M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11ZM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 7v5l3 2',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v5M16 3v5M8 14h2M12 14h2M16 14h0M8 17h2M12 17h2',
  tag: 'M3 12V4h8l10 10-8 8zM7.5 8.5h.01',
} as const;

export function LineIcon({ name, className }: { name: keyof typeof PATHS; className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" className={clsx('size-4 shrink-0', className)}>
      <path d={PATHS[name]} />
    </svg>
  );
}
