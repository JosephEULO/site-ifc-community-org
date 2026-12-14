/**
 * The badges a member pinned, on their profile for anyone to see (Badges, Nov 17). Nothing shows until they pin one, or
 * while the Badges switch is off. Luminary, the top badge, opens its pop-up, so anyone can read what it means.
 */
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useId, useState } from 'react';
import { isModuleOn } from '@/core/api';
import { getPinnedBadges, isFellowBadge, TOP_BADGE, type PinnedBadge } from '@/core/badges';
import { useViewer } from '@/core/auth/useViewer';
import { fmtDate, useT } from '@/core/i18n';
import { BadgeMark } from './BadgeMark';
import { FellowDialog } from './FellowDialog';
import { LuminaryDialog } from './LuminaryDialog';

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
        {data.map((b) => (b.id === TOP_BADGE || isFellowBadge(b.id) ? <li key={b.id}><PinnedLuminary badge={b} memberId={memberId} /></li> : (
          <li key={b.id} className="flex max-w-[12rem] items-center gap-2" title={t('earnedOn', { date: fmtDate(b.earnedAt, { day: 'numeric', month: 'short', year: 'numeric' }) })}>
            <BadgeMark id={b.id} className="size-9" />
            <span className="break-words text-sm leading-tight">{t(`names.${b.id}`)}</span>
          </li>
        )))}
      </ul>
    </section>
  );
}

/** A pinned Luminary (or Collective Fellow badge): its mark and name, as a button that opens its pop-up. */
function PinnedLuminary({ badge, memberId }: { badge: PinnedBadge; memberId: string }) {
  const { t } = useT('badges');
  const { viewer } = useViewer();
  const [open, setOpen] = useState(false);
  const name = t(`names.${badge.id}`);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog" aria-label={t('luminary.open', { badge: name })}
        className="flex max-w-[12rem] items-center gap-2 rounded-md text-start hover:text-tungsten focus-visible:outline focus-visible:outline-2 focus-visible:outline-tungsten">
        <BadgeMark id={badge.id} className="size-9" />
        <span className="break-words text-sm font-semibold leading-tight">{name}</span>
      </button>
      {open && (isFellowBadge(badge.id)
        ? <FellowDialog id={badge.id} earnedAt={badge.earnedAt} mine={viewer.member?.id === memberId} onClose={() => setOpen(false)} />
        : <LuminaryDialog earnedAt={badge.earnedAt} mine={viewer.member?.id === memberId} onClose={() => setOpen(false)} />)}
    </>
  );
}
