import clsx from 'clsx';
import { Fragment } from 'react';
import { Link } from 'react-router';
import { getCategory, rankedRoleLabels } from '@/core/taxonomy';
import type { RoleSelection } from '@/core/types';

/** Marks anything simulated in the prototype so it is never mistaken for a working backend. */
export function MockBadge({ children = 'Mock', className }: { children?: React.ReactNode; className?: string }) {
  return (
    <span className={clsx('inline-flex items-center border border-dashed border-tungsten/60 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-tungsten', className)}>
      {children}
    </span>
  );
}

export function Pill({ children, tone = 'neutral', className }: { children: React.ReactNode; tone?: 'neutral' | 'lab' | 'tungsten'; className?: string }) {
  const tones = {
    neutral: 'bg-surface-2 text-muted border-line',
    lab: 'bg-projector-soft text-projector border-projector/30',
    tungsten: 'bg-tungsten-soft text-tungsten border-tungsten/30',
  };
  return <span className={clsx('inline-flex items-center gap-1.5 border px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.14em]', tones[tone], className)}>{children}</span>;
}

/**
 * A member's roles on one line under their name: "Director / Editor / Actress", primary first in
 * its category colour, using each member's own "Show as" title. Each role links to everyone with
 * that role: inside a Space, that Space's member list; anywhere else, the member directory.
 * Long lines end in an ellipsis rather than wrapping; the full list is in the tooltip.
 */
export function RoleLine({ roles, size = 'md', spaceSlug, linked = true, className }: { roles: RoleSelection[]; size?: 'sm' | 'md' | 'lg'; spaceSlug?: string; linked?: boolean; className?: string }) {
  const ranked = rankedRoleLabels(roles);
  if (!ranked.length) return null;
  const category = getCategory(ranked[0]!.role.categoryId);
  const textSize = { sm: 'text-xs', md: 'text-sm', lg: 'text-base' }[size];
  const all = ranked.map((r) => r.label).join(' / ');
  const href = (roleId: string) => (spaceSlug ? `/spaces/${spaceSlug}?tab=members&role=${roleId}` : `/members?role=${roleId}`);
  return (
    <p className={clsx('block min-w-0 truncate', textSize, className)} title={all}>
      <span className="sr-only">Roles: </span>
      {ranked.map(({ role, label }, i) => {
        const primary = i === 0;
        const style = primary && category ? { color: `var(${category.accentVar})` } : undefined;
        const cls = clsx(primary ? 'font-semibold' : 'text-muted');
        return (
          <Fragment key={role.id}>
            {i > 0 && <span aria-hidden className="text-muted"> / </span>}
            {linked ? (
              <Link to={href(role.id)} style={style} className={clsx(cls, 'underline-offset-2 hover:underline')} title={spaceSlug ? `Everyone in this Space who is a ${label}` : `Every ${label} in the Collective`}>{label}</Link>
            ) : (
              <span style={style} className={cls}>{label}</span>
            )}
          </Fragment>
        );
      })}
    </p>
  );
}
