import clsx from 'clsx';
import { PATTERNS, type RoleColorGroup } from '@/core/roleColors';

/** A group's color with its pattern on top, as on the pass band. */
export function Swatch({ group, className }: { group: Pick<RoleColorGroup, 'color' | 'pattern'> | null; className?: string }) {
  return (
    <span
      aria-hidden
      className={clsx('relative inline-block shrink-0 overflow-hidden border border-black/30', className)}
      style={{ background: group?.color ?? '#8A8A8A', backgroundImage: group ? PATTERNS[group.pattern] : 'none', backgroundSize: '12px' }}
    />
  );
}
