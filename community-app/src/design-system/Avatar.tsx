import clsx from 'clsx';
import { Link } from 'react-router';
import type { Member } from '@/core/types';
import type { LiveTarget } from '@/core/live/status';
import { UploadedPicture } from './Still';
import { LiveBadge, LiveNote, useLiveAvatar, type LiveBadgeSize } from './LiveBadge';
import { useRoleRing } from './roleRing';

// 'row' and 'feature' size member rows so the picture balances the name next to it (Joey, 2026-11-12).
const sizes = { sm: 'size-9 text-xs', md: 'size-11 text-sm', row: 'size-14 text-base', feature: 'size-16 text-lg', lg: 'size-20 text-xl', xl: 'size-28 text-3xl' } as const;
const badgeSizes: Record<keyof typeof sizes, LiveBadgeSize> = { sm: 'xs', md: 'sm', row: 'sm', feature: 'md', lg: 'md', xl: 'lg' };

type AvatarSubject = Pick<Member, 'displayName' | 'avatar'> & { id?: string; handle?: string; roles?: Member['roles']; isAi?: boolean };

/** A member (anything with an id and a handle) is live when they host a session; Spaces and events pass liveAs. */
function liveTargetOf(member: AvatarSubject, liveAs: LiveTarget | null | undefined): LiveTarget | null {
  if (liveAs !== undefined) return liveAs;
  return typeof member.id === 'string' && typeof member.handle === 'string' ? { type: 'member', id: member.id } : null;
}

/**
 * A picture with initials underneath. Members are rounded squares, the corners a fixed share of the size so small
 * pictures keep the same shape (Joey, 2026-11-15: "all the avatars for members to have the square with the rounded
 * edges"). Spaces, events and everything else that isn't a person use the site's card corners (Joey, 2026-11-12).
 * While the member or Space is live it gets the red outline and the LIVE badge, and a click opens the session
 * (Joey, 2026-11-15: "Global LIVE Avatar System"). liveAs={null} turns that off.
 */
/**
 * A picture that opens a profile when clicked (Joey, 2026-11-16: "make the avatar image clickable"). The name or
 * View profile link next to it stays the one keyboard and screen readers use, so this copy is skipped by both.
 */
/** Where a member's photo leads: a guide's page for an AI guide, otherwise the member's profile (demo people included). */
export function memberHref(m: { handle?: string | null; isAi?: boolean; isDemo?: boolean } | null | undefined): string | undefined {
  if (!m?.handle) return undefined;
  return m.isAi && !m.isDemo ? `/guides/${m.handle}` : `/members/${m.handle}`;
}

export function PhotoLink({ to, children }: { to?: string; children: React.ReactNode }) {
  if (!to) return <>{children}</>;
  return <Link to={to} tabIndex={-1} aria-hidden="true" className="contents" onClick={(e) => e.stopPropagation()}>{children}</Link>;
}

export function Avatar({ member, size = 'md', shape = 'round', className, liveAs, to }: {
  member: AvatarSubject; size?: keyof typeof sizes; shape?: 'round' | 'square'; className?: string; liveAs?: LiveTarget | null; to?: string;
}) {
  const initials = member.displayName.split(' ').map((p) => p[0]).slice(0, 2).join('');
  const live = useLiveAvatar(liveTargetOf(member, liveAs), size === 'xl');
  // Role colors (Joey, Nov 20): the outline is the primary role's color; live's red outline wins while they're live.
  const ring = useRoleRing(shape === 'round' && !live.live ? member : null, size);
  return (
    <PhotoLink to={to}>
      <span
        aria-hidden
        {...live.frame}
        title={ring?.title ?? live.frame.title}
        data-role-color={ring?.color}
        style={ring ? { boxShadow: ring.shadow } : undefined}
        className={clsx('relative inline-grid shrink-0 place-items-center font-display font-semibold text-ink', !ring && 'ring-1 ring-white/15', shape === 'round' ? 'rounded-[22%]' : 'rounded-[var(--radius-card)]', sizes[size], className, live.frame.className)}
      >
        <span className="absolute inset-0 grid place-items-center overflow-hidden" style={{ borderRadius: 'inherit', background: `linear-gradient(140deg, ${member.avatar.from}, ${member.avatar.to})` }}>
          <span className="text-white/90 drop-shadow">{initials}</span>
          {member.avatar.src && <UploadedPicture still={member.avatar} />}
        </span>
        {live.live && <LiveBadge size={badgeSizes[size]} />}
      </span>
      {live.live && <LiveNote title={live.title} />}
    </PhotoLink>
  );
}
