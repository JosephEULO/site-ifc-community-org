import clsx from 'clsx';
import { Fragment } from 'react';
import { Link } from 'react-router';
import { rankedRoleLabels, showAsText } from '@/core/taxonomy';
import type { RoleSelection } from '@/core/types';
import { useT } from '@/core/i18n';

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
 * in gold for every category (Joey, 2026-11-12), using each member's own "Show as" title. Each role links to everyone with
 * that role: inside a Space, that Space's member list; anywhere else, the member directory.
 * Long lines end in an ellipsis rather than wrapping; the full list is in the tooltip.
 */
export function RoleLine({ roles, size = 'md', spaceSlug, linked = true, className }: { roles: RoleSelection[]; size?: 'sm' | 'md' | 'lg'; spaceSlug?: string; linked?: boolean; className?: string }) {
  const { t } = useT('ui');
  // Built-in role names show in the language on screen; names the Super Admin typed stay as typed.
  const ranked = rankedRoleLabels(roles).map((r) => ({ ...r, label: showAsText(r.role.id, r.label) }));
  if (!ranked.length) return null;
  const textSize = { sm: 'text-xs', md: 'text-sm', lg: 'text-base' }[size];
  const all = ranked.map((r) => r.label).join(' / ');
  const href = (roleId: string) => (spaceSlug ? `/spaces/${spaceSlug}?tab=members&role=${roleId}` : `/members?role=${roleId}`);
  return (
    <p className={clsx('block min-w-0 break-words', textSize, className)} title={all}>
      <span className="sr-only">{t('RoleLine.roles')} </span>
      {ranked.map(({ role, label }, i) => {
        const primary = i === 0;
        const cls = clsx(primary ? 'font-semibold text-tungsten' : 'text-muted');
        return (
          <Fragment key={role.id}>
            {i > 0 && <span aria-hidden className="text-muted"> / </span>}
            {linked ? (
              <Link to={href(role.id)} className={clsx(cls, 'underline-offset-2 hover:underline')} title={spaceSlug ? t('RoleLine.everyoneInSpace', { role: label }) : t('RoleLine.everyoneInCollective', { role: label })}>{label}</Link>
            ) : (
              <span className={cls}>{label}</span>
            )}
          </Fragment>
        );
      })}
    </p>
  );
}

/**
 * The "AI" tag beside the name of an AI account (the community guide, plan 2l), wherever its name shows. Screen readers
 * hear "AI account".
 */
/** Whether an account's name shows the "AI" tag: AI accounts, unless the tag is switched off for that guide. */
export const showsAiTag = (m?: { isAi?: boolean; aiTagOff?: boolean } | null): boolean => Boolean(m?.isAi && !m.aiTagOff);

export function AiBadge({ className }: { className?: string }) {
  const { t } = useT('ui');
  return (
    <span title={t('AiBadge.title')} className={clsx('ml-1.5 inline-flex items-center border border-projector/40 bg-projector-soft px-1.5 py-px align-middle text-[10px] font-semibold uppercase tracking-[0.12em] text-projector', className)}>
      {t('AiBadge.tag')}<span className="sr-only"> {t('AiBadge.account')}</span>
    </span>
  );
}
