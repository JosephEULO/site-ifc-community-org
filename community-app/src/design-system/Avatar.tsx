import clsx from 'clsx';
import type { Member } from '@/core/types';
import type { LiveTarget } from '@/core/live/status';
import { UploadedPicture } from './Still';
import { LiveBadge, LiveNote, useLiveAvatar, type LiveBadgeSize } from './LiveBadge';

// 'row' and 'feature' size member rows so the picture balances the name next to it (Joey, 2026-11-12).
const sizes = { sm: 'size-9 text-xs', md: 'size-11 text-sm', row: 'size-14 text-base', feature: 'size-16 text-lg', lg: 'size-20 text-xl', xl: 'size-28 text-3xl' } as const;
const badgeSizes: Record<keyof typeof sizes, LiveBadgeSize> = { sm: 'xs', md: 'sm', row: 'sm', feature: 'md', lg: 'md', xl: 'lg' };

type AvatarSubject = Pick<Member, 'displayName' | 'avatar'> & { id?: string; handle?: string };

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
export function Avatar({ member, size = 'md', shape = 'round', className, liveAs }: {
  member: AvatarSubject; size?: keyof typeof sizes; shape?: 'round' | 'square'; className?: string; liveAs?: LiveTarget | null;
}) {
  const initials = member.displayName.split(' ').map((p) => p[0]).slice(0, 2).join('');
  const live = useLiveAvatar(liveTargetOf(member, liveAs), size === 'xl');
  return (
    <>
      <span
        aria-hidden
        {...live.frame}
        className={clsx('relative inline-grid shrink-0 place-items-center font-display font-semibold text-ink ring-1 ring-white/15', shape === 'round' ? 'rounded-[22%]' : 'rounded-[var(--radius-card)]', sizes[size], className, live.frame.className)}
      >
        <span className="absolute inset-0 grid place-items-center overflow-hidden" style={{ borderRadius: 'inherit', background: `linear-gradient(140deg, ${member.avatar.from}, ${member.avatar.to})` }}>
          <span className="text-white/90 drop-shadow">{initials}</span>
          {member.avatar.src && <UploadedPicture still={member.avatar} />}
        </span>
        {live.live && <LiveBadge size={badgeSizes[size]} />}
      </span>
      {live.live && <LiveNote title={live.title} />}
    </>
  );
}
