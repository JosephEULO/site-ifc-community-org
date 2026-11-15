import clsx from 'clsx';
import type { Member } from '@/core/types';
import { UploadedPicture } from './Still';

// 'row' and 'feature' size member rows so the picture balances the name next to it (Joey, 2026-11-12).
const sizes = { sm: 'size-9 text-xs', md: 'size-11 text-sm', row: 'size-14 text-base', feature: 'size-16 text-lg', lg: 'size-20 text-xl', xl: 'size-28 text-3xl' } as const;

/**
 * A picture with initials underneath. Members are rounded squares, the corners a fixed share of the size so small
 * pictures keep the same shape (Joey, 2026-11-15: "all the avatars for members to have the square with the rounded
 * edges"). Spaces, events and everything else that isn't a person use the site's card corners (Joey, 2026-11-12).
 */
export function Avatar({ member, size = 'md', shape = 'round', className }: { member: Pick<Member, 'displayName' | 'avatar'>; size?: keyof typeof sizes; shape?: 'round' | 'square'; className?: string }) {
  const initials = member.displayName.split(' ').map((p) => p[0]).slice(0, 2).join('');
  return (
    <span
      aria-hidden
      className={clsx('relative inline-grid shrink-0 place-items-center overflow-hidden font-display font-semibold text-ink ring-1 ring-white/15', shape === 'round' ? 'rounded-[22%]' : 'rounded-[var(--radius-card)]', sizes[size], className)}
      style={{ background: `linear-gradient(140deg, ${member.avatar.from}, ${member.avatar.to})` }}
    >
      <span className="text-white/90 drop-shadow">{initials}</span>
      {member.avatar.src && <UploadedPicture still={member.avatar} />}
    </span>
  );
}
