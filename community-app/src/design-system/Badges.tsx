import clsx from 'clsx';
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

/** Primary role shown prominently, in its category accent; other roles as quiet chips. */
export function RoleLine({ roles, size = 'md', showAll = true }: { roles: RoleSelection[]; size?: 'sm' | 'md' | 'lg'; showAll?: boolean }) {
  const [primary, ...rest] = rankedRoleLabels(roles);
  if (!primary) return null;
  const category = getCategory(primary.role.categoryId);
  const primarySize = { sm: 'text-xs', md: 'text-sm', lg: 'text-base' }[size];
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className={clsx('font-semibold', primarySize)} style={{ color: category ? `var(${category.accentVar})` : undefined }}>
        <span className="sr-only">Primary role: </span>
        {primary.label}
      </span>
      {showAll && rest.length > 0 && (
        <span className="flex flex-wrap gap-1" aria-label="Other roles">
          {rest.map(({ role, label }) => (
            <span key={role.id} className="border border-line px-2 py-px text-[11px] text-muted">{label}</span>
          ))}
        </span>
      )}
    </div>
  );
}
