/**
 * The badges a member pinned, on their profile for anyone to see (Badges, Nov 17). Nothing shows until they pin one, or
 * while the Badges switch is off.
 */
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useId } from 'react';
import { isModuleOn } from '@/core/api';
import { getPinnedBadges } from '@/core/badges';
import { fmtDate, useT } from '@/core/i18n';
import { BadgeMark } from './BadgeMark';

export function PinnedBadges({ memberId, className }: { memberId: string; className?: string }) {
  const { t } = useT('badges');
  const headingId = useId();
  const on = isModuleOn('badges');
  const { data } = useQuery({ queryKey: ['pinned-badges', memberId], queryFn: () => getPinnedBadges(memberId), enabled: on, staleTime: 60_000 });
  if (!on || !data?.length) return null;
  return (
    <section aria-labelledby={headingId} className={clsx('flex flex-col gap-2', className)}>
      <h2 id={headingId} className="text-xs font-semibold uppercase tracking-[0.14em] text-text/80">{t('profileHeading')}</h2>
      <ul className="flex flex-wrap gap-x-4 gap-y-3">
        {data.map((b) => (
          <li key={b.id} className="flex max-w-[12rem] items-center gap-2" title={t('earnedOn', { date: fmtDate(b.earnedAt, { day: 'numeric', month: 'short', year: 'numeric' }) })}>
            <BadgeMark id={b.id} className="size-9" />
            <span className="break-words text-sm leading-tight">{t(`names.${b.id}`)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
