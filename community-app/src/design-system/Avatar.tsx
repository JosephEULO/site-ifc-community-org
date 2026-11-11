import clsx from 'clsx';
import type { Member } from '@/core/types';
import { UploadedPicture } from './Still';

const sizes = { sm: 'size-9 text-xs', md: 'size-11 text-sm', lg: 'size-20 text-xl', xl: 'size-28 text-3xl' } as const;

export function Avatar({ member, size = 'md', className }: { member: Pick<Member, 'displayName' | 'avatar'>; size?: keyof typeof sizes; className?: string }) {
  const initials = member.displayName.split(' ').map((p) => p[0]).slice(0, 2).join('');
  return (
    <span
      aria-hidden
      className={clsx('relative inline-grid shrink-0 place-items-center overflow-hidden rounded-full font-display font-semibold text-ink ring-1 ring-white/10', sizes[size], className)}
      style={{ background: `linear-gradient(140deg, ${member.avatar.from}, ${member.avatar.to})` }}
    >
      <span className="text-white/90 drop-shadow">{initials}</span>
      {member.avatar.src && <UploadedPicture still={member.avatar} />}
    </span>
  );
}
