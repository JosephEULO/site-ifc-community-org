/**
 * Small pieces the Studio Discover and Studio profile pages share: the little line icons from Joey's mockups
 * (a map pin, a calendar, a clock, an "opens elsewhere" arrow) that the main icon set doesn't have, a member's
 * photo as a large tile, and a few text helpers.
 */
import clsx from 'clsx';
import type { Member } from '@/core/types';
import { LiveBadge, LiveNote, OnlineCornerDot, PhotoLink, UploadedPicture, useLiveAvatar } from '@/design-system';
import { fmtNumber } from '@/core/i18n';

const MINI = {
  pin: 'M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11ZM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v5M16 3v5',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 7v5l3 2',
  external: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
  person: 'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4.5 21c.7-4 3.7-6.5 7.5-6.5s6.8 2.5 7.5 6.5',
  chevronLeft: 'M15 5l-7 7 7 7',
  chevronRight: 'M9 5l7 7-7 7',
} as const;
export type MiniIconName = keyof typeof MINI;

/** Icons that point the reading way, so they turn round in a right-to-left language (LANG-015). */
const TURNS: ReadonlySet<MiniIconName> = new Set<MiniIconName>(['external', 'chevronLeft', 'chevronRight']);

/** A small line icon, always decorative (the words next to it carry the meaning). */
export function MiniIcon({ name, className = 'size-4' }: { name: MiniIconName; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" className={clsx('shrink-0', className, TURNS.has(name) && 'rtl:-scale-x-100')} fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
      <path d={MINI[name]} />
    </svg>
  );
}

/**
 * A member's own picture as a tile (their avatar, or their initials on their colour when they have none).
 * Never a face from the mockups. Decorative: the member's name is always written next to it. Shows LIVE while the
 * member is live (Joey, 2026-11-15); `liveInside` keeps the outline and badge inside the tile, for tiles in clipped cards.
 */
export function MemberPhoto({ member, className, initialsClass = 'text-4xl', liveInside = false, to, ownBadge = false, dot = 'corner', dotClass = 'size-4', dotPlace }: {
  member: Pick<Member, 'displayName' | 'avatar'> & { id?: string }; className?: string; initialsClass?: string; liveInside?: boolean; to?: string;
  /** The card draws its own (bigger, tappable) LIVE badge, so the photo keeps only the red outline. */
  ownBadge?: boolean;
  /**
   * The online dot (online_dots switch): on the rounded corner, tucked inside a big flat-edged card photo, or none
   * where the screen shows its own Online sign on the photo.
   */
  dot?: 'corner' | 'inside' | false;
  /** The dot's size. */
  dotClass?: string;
  /** Where the dot sits, for a photo whose corner needs it nudged (the big profile photo). */
  dotPlace?: string;
}) {
  const initials = member.displayName.split(' ').map((p) => p[0]).slice(0, 2).join('');
  const live = useLiveAvatar(member.id ? { type: 'member', id: member.id } : null, true);
  return (
    <PhotoLink to={to}>
      <span aria-hidden {...live.frame} {...(live.live && liveInside ? { 'data-live-inside': '' } : {})} className={clsx('relative grid place-items-center font-display font-semibold', className, live.frame.className)}>
        <span className="absolute inset-0 grid place-items-center overflow-hidden" style={{ borderRadius: 'inherit', background: `linear-gradient(140deg, ${member.avatar.from}, ${member.avatar.to})` }}>
          <span className={clsx('text-white drop-shadow', initialsClass)}>{initials}</span>
          {member.avatar.src && <UploadedPicture still={member.avatar} />}
        </span>
        {live.live && !ownBadge && <LiveBadge size="md" />}
        {dot && !live.live && <OnlineCornerDot memberId={member.id} className={dotClass} place={dotPlace ?? (dot === 'inside' ? 'bottom-2 end-2' : '-bottom-0.5 -end-0.5')} />}
      </span>
      {live.live && <LiveNote title={live.title} />}
    </PhotoLink>
  );
}

/** "16204" as "16K", "1844" as "1.8K" (in the language on screen). */
export function compactCount(n: number): string {
  return fmtNumber(n, { notation: 'compact', maximumFractionDigits: 1 });
}

/** Rich text as one plain line, for short excerpts on cards. */
export function plainText(text: string): string {
  return text.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_#>`~]/g, '').replace(/\s+/g, ' ').trim();
}

/** A gold filled button sized for cards (the mockup's RSVP). */
export const smallGold = 'inline-flex items-center justify-center gap-1.5 rounded-md bg-tungsten px-3 py-1.5 text-xs font-semibold text-ink transition hover:brightness-110 disabled:opacity-50';
/** The text link with an arrow used on cards ("View Project ->"). */
export const arrowLink = 'inline-flex items-center gap-1 text-xs font-medium text-tungsten hover:underline';
