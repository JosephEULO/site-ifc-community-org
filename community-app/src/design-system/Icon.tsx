import clsx from 'clsx';
import type { IconName } from '@/core/modules/registry';

type Name = IconName | 'play' | 'chevron' | 'search' | 'plus' | 'lock' | 'globe' | 'users' | 'spark' | 'card' | 'comment' | 'applause' | 'heart' | 'insight' | 'cc' | 'arrow' | 'gear' | 'sun' | 'moon' | 'monitor' | 'film' | 'mic' | 'speaker' | 'link' | 'list' | 'listOrdered' | 'quote' | 'image' | 'bell' | 'more' | 'pin' | 'clapper' | 'calendar' | 'camera' | 'bulb' | 'scissors' | 'palette' | 'stunt' | 'dance' | 'walkie' | 'brush' | 'hanger' | 'clipboard' | 'pen' | 'creator' | 'dollar' | 'script' | 'podium' | 'cube' | 'roomsDoor' | 'trash' | 'envelope' | 'envelopeCheck' | 'envelopeOpen' | 'clock' | 'send' | 'cursorClick' | 'warning' | 'check' | 'archive' | 'user';

const paths: Record<Name, string> = {
  // Email status indicators (admin_card_v2; the owner's status table, Dec 18, 2026).
  envelope: 'M3.5 6h17v12h-17zM3.5 6.5l8.5 6.5 8.5-6.5',
  envelopeCheck: 'M20.5 12.5V6h-17v12h9M3.5 6.5l8.5 6.5 8.5-6.5M15.5 18l2 2 3.5-4',
  envelopeOpen: 'M3.5 10v10h17V10L12 4zM3.5 10l8.5 6 8.5-6',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 7v5l-2.5 2.5',
  send: 'M21 3 10.5 13.5M21 3l-6.5 18-4-7.5L3 9.5z',
  cursorClick: 'M10 10l10 4-4.2 1.8L14 20zM4.5 4.5 6.5 6.5M9 3v2.5M3 9h2.5M6 12.5l-1.8 1.8',
  warning: 'M12 3.5 2.5 20h19zM12 10v4.5M12 17.5h.01',
  check: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM8 12.3l2.7 2.7L16 9.7',
  archive: 'M3.5 4.5h17v4h-17zM5 8.5V19.5h14V8.5M10 12.5h4',
  // Delete (delete_notifications_messages): a bin with a lid.
  trash: 'M4 7h16M9 7V4.5h6V7M6 7l1 13h10l1-13M10 11v6M14 11v6',
  // Rooms: a dressing-room door with a star (Joey picked C, 2026-11-28), behind the film_icons switch.
  roomsDoor: 'M7 21V3.5h10V21M4.5 21h15M14.6 13.5h.01M12 6.6l1 2 2.2.3-1.6 1.5.4 2.2-2-1.1-2 1.1.4-2.2-1.6-1.5 2.2-.3z',
  home: 'M3 11.5 12 4l9 7.5M5.5 9.5V20h13V9.5',
  spaces: 'M4 5h7v7H4zM13 5h7v7h-7zM4 14h7v6H4zM13 14h7v6h-7z',
  lounge: 'M5 11V8a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v3M3 11h4v3h10v-3h4v6H3zM5 17v2M19 17v2',
  lab: 'M9 3h6M10 3v6l-5.5 9.5A1.7 1.7 0 0 0 6 21h12a1.7 1.7 0 0 0 1.5-2.5L14 9V3M7.5 15h9',
  members: 'M8.5 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM2.5 20c.6-3.4 3-5.5 6-5.5s5.4 2.1 6 5.5M16 4.5a3.3 3.3 0 0 1 0 6.4M18 14.8c2 .7 3.2 2.5 3.5 5.2',
  projects: 'M3 7h18v13H3zM3 7l3-3h4l2 3M8 12h8M8 16h5',
  events: 'M4 6h16v14H4zM4 10h16M8 3v5M16 3v5',
  talent: 'M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.4 6.7 19.4l1.2-6L3.4 9.3l6-.7z',
  messages: 'M4 5h16v11H9l-5 4z',
  admin: 'M12 3l8 3v6c0 4.5-3.3 7.8-8 9-4.7-1.2-8-4.5-8-9V6zM9 12l2 2 4-4',
  moderation: 'M5 21V4M5 4h11l-2 4 2 4H5',
  help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17.5h.01',
  support: 'M4 13v-1a8 8 0 0 1 16 0v1M4 13h3v5H4zM17 13h3v5h-3zM20 18c0 1.7-2 3-5 3h-2',
  saved: 'M6 3h12v18l-6-4.5L6 21z',
  discover: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM15.5 8.5l-2 5-5 2 2-5z',
  resources: 'M3 6h6l2 2h10v11H3zM3 10h18',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0',
  // The phone tab bar's Me tab: one person (MOBILE-TABBAR-001), drawn like Members.
  user: 'M12 11.5a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4.5 20.5c.8-4 3.8-6.5 7.5-6.5s6.7 2.5 7.5 6.5',
  more: 'M4.5 12a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0 -3 0M10.5 12a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0 -3 0M16.5 12a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0 -3 0',
  play: 'M8 5v14l11-7z',
  chevron: 'M6 9l6 6 6-6',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM20 20l-3.5-3.5',
  plus: 'M12 5v14M5 12h14',
  lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  globe: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3Z',
  users: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM3 20c.6-3.4 3-5.5 6-5.5s5.4 2.1 6 5.5M16.5 11a3 3 0 1 0 0-6M17.5 14.6c1.9.6 3.1 2.4 3.5 5.4',
  spark: 'M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6',
  /** A headshot on a card: the Profile part of the SparkScore. */
  card: 'M5 3.5h14v17H5zM12 12a2.6 2.6 0 1 0 0-5.2 2.6 2.6 0 0 0 0 5.2ZM8 17.5c.5-2 2-3.1 4-3.1s3.5 1.1 4 3.1',
  comment: 'M4 5h16v11H9l-5 4z',
  applause: 'M7 11l4-6 1.5 1-2 5h6.5a1.5 1.5 0 0 1 1.5 1.8l-1.3 6A2 2 0 0 1 15.2 20H7zM3 11h4v9H3z',
  heart: 'M12 20s-7.5-4.6-7.5-10A4.2 4.2 0 0 1 12 7.6 4.2 4.2 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10Z',
  insight: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3Z',
  cc: 'M3 6h18v12H3zM10.5 10.2a2.3 2.3 0 1 0 0 3.6M17 10.2a2.3 2.3 0 1 0 0 3.6',
  arrow: 'M5 12h14M13 6l6 6-6 6',
  gear: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6ZM19.4 13a7.6 7.6 0 0 0 0-2l2-1.5-2-3.5-2.4 1a7.4 7.4 0 0 0-1.7-1L15 3.5h-4l-.4 2.5a7.4 7.4 0 0 0-1.7 1l-2.4-1-2 3.5 2 1.5a7.6 7.6 0 0 0 0 2l-2 1.5 2 3.5 2.4-1c.5.4 1.1.7 1.7 1l.4 2.5h4l.4-2.5c.6-.3 1.2-.6 1.7-1l2.4 1 2-3.5Z',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  moon: 'M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5Z',
  monitor: 'M3 4h18v12H3zM8 20h8M12 16v4',
  film: 'M3 5h18v14H3zM7 5v14M17 5v14M3 9h4M3 15h4M17 9h4M17 15h4',
  pin: 'M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11ZM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z',
  camera: 'M3 7.5h11.5v9H3zM14.5 10.5 21 7v10l-6.5-3.5M6 10.5h2',
  bulb: 'M9.5 18h5M10.5 21h3M12 3a6 6 0 0 0-3.7 10.7c.8.7 1.2 1.5 1.2 2.4v.9h5v-.9c0-.9.4-1.7 1.2-2.4A6 6 0 0 0 12 3Z',
  scissors: 'M6 9.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM6 20.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM8.4 8 20 18M8.4 16 20 6',
  palette: 'M12 3a9 9 0 1 0 0 18c1 0 1.7-.8 1.7-1.7 0-.5-.2-.9-.5-1.2-.3-.3-.5-.7-.5-1.2 0-.9.8-1.7 1.7-1.7H16a5 5 0 0 0 5-5C21 6.6 17 3 12 3ZM7.5 12h.01M9 7.8h.01M13.5 6.5h.01M17 9.5h.01',
  stunt: 'M21 6.5a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM16.8 8.6 10 11M15.4 9.1l4.8 3.2M10 11 5 7.8M10 11l-4.5 2.2M3 16.5h6M6.5 19.5h7',
  dance: 'M14.5 3.5a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM12.5 6.5l-1.5 7M12.3 8l5.7-4.5M12 8.5l-6.5 2M11 13.5l5 3-1 5M11 13.5l-3.5 5-3.5 1',
  walkie: 'M9 8h6a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1ZM10 8V2.5M10.5 11h3M10.5 13.5h3M10.5 16h3',
  brush: 'M14 10l6.5-6.5M12.5 8.5l3 3M12.5 8.5c-2 0-4 1-5.5 2.5C5 13 4 16.5 3.5 20.5c4-.5 7.5-1.5 9.5-3.5 1.5-1.5 2.5-3.5 2.5-5.5',
  hanger: 'M12 7.5a2 2 0 1 1 2-2c0 1-1 1.5-2 2.2V9M12 9l-9 7.5h18L12 9Z',
  clipboard: 'M8 4.5H6a1 1 0 0 0-1 1V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V5.5a1 1 0 0 0-1-1h-2M9 3h6v3H9zM8.5 11h7M8.5 14.5h7M8.5 18h4',
  pen: 'M4 20l3.5-1L18 8.5 15.5 6 5 16.5zM13.5 8l2.5 2.5M15.5 6l1.8-1.8a1.4 1.4 0 0 1 2 0l.5.5a1.4 1.4 0 0 1 0 2L18 8.5',
  creator: 'M8 2.5h8a1 1 0 0 1 1 1v17a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1v-17a1 1 0 0 1 1-1ZM11 9.5v5l4-2.5zM11 18.5h2',
  dollar: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM14.8 8.8c-.5-.9-1.6-1.4-2.8-1.4-1.6 0-2.8.8-2.8 2.1 0 3 5.8 1.6 5.8 4.6 0 1.3-1.3 2.2-3 2.2-1.3 0-2.5-.6-3-1.6M12 5.8v1.6M12 16.4V18',
  script: 'M7 3h7l4 4v14H7zM14 3v4h4M9.5 11h6M9.5 14h6M9.5 17h4',
  podium: 'M5.5 10.5h13l-1.2 3H6.7zM9.5 13.5l1 7.5h3l1-7.5M8 21h8M13.5 10.5V7.8l2.2-2.2M15 4.2l1.8 1.8',
  cube: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12 4 7.5',
  clapper: 'M4 10h16v10H4zM4 10l1.4-4.6 14.3-2.2.9 3.8L4 10ZM8.6 4.9 10.4 9M13.6 4.1l1.8 4.3M4 14h16',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v5M16 3v5M8 13.5h.01M12 13.5h.01M16 13.5h.01M8 17h.01M12 17h.01',
  /** A host's loudspeaker, so Hosts no longer shares Voice's mic (Joey, Nov 16). */
  speaker: 'M4 9.5v5h3.5l5 4v-13l-5 4H4ZM15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11',
  mic: 'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3ZM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M9 21h6',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  list: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01',
  listOrdered: 'M10 6h10M10 12h10M10 18h10M4 4.5h1.5V9M4 9h3M4 14.5c.4-.6 2.6-.9 2.6.6 0 1-2.6 2-2.6 3.4h3',
  quote: 'M5 17c2.5-1 3.5-3 3.5-6H5V6h5v5c0 4-2 6.8-5 8M14 17c2.5-1 3.5-3 3.5-6H14V6h5v5c0 4-2 6.8-5 8',
  image: 'M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6M15.5 9.5h.01',
  casting: 'M3 10v4h3l7 5V5L6 10zM16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11',
  jobs: 'M3 8h18v12H3zM8 8V5h8v3M3 13h18',
  screening: 'M3 5h18v14H3zM7 5v14M17 5v14M3 9h4M3 15h4M17 9h4M17 15h4',
  challenges: 'M8 4h8v5a4 4 0 0 1-8 0zM8 6H4a3 3 0 0 0 4 4M16 6h4a3 3 0 0 1-4 4M12 13v4M8 21h8M9 17h6',
  // Actors and Above-the-Line in the Studio menu and on Discover (Joey's mockup, 2026-11-16).
  masks: 'M3.5 4h9v6a4.5 4.5 0 0 1-9 0zM12.5 8.5h8v6a4.5 4.5 0 0 1-8.6 1.9M6 7.5h.01M10 7.5h.01M6 11c.6.7 1.3 1 2 1s1.4-.3 2-1M14.8 12h.01M18.2 12h.01M14.6 16c.7-.6 1.3-.8 1.9-.8s1.2.2 1.9.8',
  chair: 'M6.5 3.5v9M17.5 3.5v9M6.5 5.5h11M6.5 9h11M4.5 12.5h15M7 12.5l10 8M17 12.5l-10 8',
  // Report a Bug in the menu (Joey, 2026-11-28).
  bug: 'M9 6.5a3 3 0 0 1 6 0M8 9h8v5.5a4 4 0 0 1-8 0zM12 9v9.5M4 12.5h4M16 12.5h4M5 7.5l3 1.8M19 7.5l-3 1.8M5 18.5l3.2-2M19 18.5l-3.2-2',
  roughcuts: 'M6 4.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5ZM6 14.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5ZM8 8.5 20 18M8 15.5 20 6',
};

/** Icons that point the reading way, so they turn round in a right-to-left language (LANG-015). */
const TURNS: ReadonlySet<Name> = new Set<Name>(['arrow', 'send', 'list']);

/** `solid` fills the shape in its color as well as outlining it (the Love heart once liked). */
export function Icon({ name, className = 'size-5', label, solid = false }: { name: Name; className?: string; label?: string; solid?: boolean }) {
  const filled = name === 'play';
  return (
    <svg
      viewBox="0 0 24 24"
      className={clsx(className, TURNS.has(name) && 'rtl:-scale-x-100')}
      fill={filled || solid ? 'currentColor' : 'none'}
      stroke={filled ? 'none' : 'currentColor'}
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <path d={paths[name]} />
    </svg>
  );
}
