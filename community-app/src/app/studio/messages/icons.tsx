/**
 * A few line icons the Studio messages panel and user menu need that the design system's Icon set doesn't have yet
 * (phone, video, expand, send, pencil...). Same 24px grid, stroke and rounding as '@/design-system' Icon.
 */
import clsx from 'clsx';

const paths = {
  phone: 'M5 4h3l2 5-2.5 1.5a11 11 0 0 0 6 6L15 14l5 2v3a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2Z',
  video: 'M3 7h12v10H3zM15 10.5l6-3.5v10l-6-3.5',
  expand: 'M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7',
  send: 'M4 12 20 4l-4 16-4-7zM12 13l8-9',
  pencil: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4.5 21c.8-4 3.8-6.5 7.5-6.5s6.7 2.5 7.5 6.5',
  layers: 'M12 3 3 8l9 5 9-5zM3 12.5l9 5 9-5M3 16.5l9 5 9-5',
  folder: 'M3 6h6l2 2h10v11H3z',
  clapper: 'M3 10h18v10H3zM3 10l2-5 16 1-1 4M8 5.5 7 10M13.5 6 12.5 10',
  logout: 'M14 4h5v16h-5M10 8l-4 4 4 4M6 12h10',
  external: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
  idCard: 'M3 5h18v14H3zM9 11a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM5.5 16c.6-1.8 1.9-2.8 3.5-2.8s2.9 1 3.5 2.8M14.5 9h4M14.5 12.5h3',
  back: 'M15 5l-7 7 7 7',
} as const;

export type StudioIconName = keyof typeof paths;

/** Icons that point the reading way, so they turn round in a right-to-left language (LANG-015). */
const TURNS: ReadonlySet<StudioIconName> = new Set<StudioIconName>(['back', 'send', 'logout', 'external']);

export function StudioIcon({ name, className = 'size-5' }: { name: StudioIconName; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={clsx(className, TURNS.has(name) && 'rtl:-scale-x-100')} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={paths[name]} />
    </svg>
  );
}
