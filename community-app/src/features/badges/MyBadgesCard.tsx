/**
 * The member's own badges (Joey, Nov 17: "Build badges"), on their own profile while the Badges switch is on: every
 * badge, earned or not, with how to earn the rest. Only the member sees this card; they pin the badges they want others
 * to see, and those show on their profile (PinnedBadges). Luminary, the top badge, opens its pop-up (LuminaryDialog).
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { useId, useState } from 'react';
import { isModuleOn } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { getMyBadges, isFellowBadge, pinMyBadge, TOP_BADGE, type MyBadge } from '@/core/badges';
import { fmtDate, fmtNumber, useT } from '@/core/i18n';
import { Icon } from '@/design-system';
import { StudioCard } from '../studio/kit';
import { BadgeMark } from './BadgeMark';
import { FellowDialog } from './FellowDialog';
import { LuminaryDialog } from './LuminaryDialog';

export function MyBadgesCard({ className }: { className?: string }) {
  const { viewer } = useViewer();
  const on = isModuleOn('badges') && Boolean(viewer.member);
  const { data } = useQuery({ queryKey: ['my-badges', viewer.member?.id], queryFn: () => getMyBadges(viewer), enabled: on, staleTime: 60_000 });
  if (!on || !data) return null;
  return <BadgesCard badges={data} className={className} />;
}

function BadgesCard({ badges, className }: { badges: MyBadge[]; className?: string }) {
  const { t } = useT('badges');
  const titleId = useId();
  const earned = badges.filter((b) => b.earnedAt);
  // Earned first, in order; then the ones still to earn.
  const ordered = [...earned, ...badges.filter((b) => !b.earnedAt)];
  return (
    <StudioCard aria-labelledby={titleId} className={clsx('flex flex-col gap-4 p-5', className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id={titleId} className="break-words font-display text-xl leading-tight">{t('title')}</h2>
        <span className="text-xs tabular-nums text-text/80">{t('count', { earned: fmtNumber(earned.length), total: fmtNumber(badges.length) })}</span>
      </div>
      <p className="-mt-2 flex items-start gap-1.5 text-xs text-text/80"><Icon name="lock" className="mt-px size-3.5 shrink-0" />{t('private')}</p>
      {/* One column in a narrow card, more across on a wide profile. Names and hints wrap; nothing is cut off. */}
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-3">
        {ordered.map((b) => <li key={b.id}><BadgeRow badge={b} /></li>)}
      </ul>
    </StudioCard>
  );
}

function BadgeRow({ badge: b }: { badge: MyBadge }) {
  const { t } = useT('badges');
  const { viewer } = useViewer();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const name = t(`names.${b.id}`);
  const top = b.id === TOP_BADGE;
  // Luminary and the Collective Fellow badges open a pop-up explaining them.
  const popup = top || isFellowBadge(b.id);
  const toggle = async () => {
    setBusy(true);
    setError('');
    const res = await pinMyBadge(viewer, b.id, !b.pinned);
    setBusy(false);
    if (!res.ok) return setError(res.errors[0] ?? '');
    await queryClient.invalidateQueries({ queryKey: ['my-badges'] });
    await queryClient.invalidateQueries({ queryKey: ['pinned-badges'] });
  };
  return (
    <div className={clsx('flex h-full items-start gap-3 rounded-lg border p-3', b.earnedAt ? 'border-tungsten/30 bg-tungsten/5' : 'border-line')}>
      {popup ? (
        // Luminary and Collective Fellow open their pop-up: what it means, how it's earned, when, and Pin.
        <button type="button" onClick={() => setOpen(true)} aria-label={t('luminary.open', { badge: name })} aria-haspopup="dialog"
          className="shrink-0 rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-tungsten">
          <BadgeMark id={b.id} earned={Boolean(b.earnedAt)} />
        </button>
      ) : <BadgeMark id={b.id} earned={Boolean(b.earnedAt)} />}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <h3 className={clsx('break-words text-sm font-semibold', !b.earnedAt && 'text-text/80')}>
          {popup ? <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog" className="break-words text-start underline-offset-2 hover:underline">{name}</button> : name}
        </h3>
        {b.earnedAt ? (
          <>
            <p className="text-xs text-text/80">{t('earnedOn', { date: fmtDate(b.earnedAt, { day: 'numeric', month: 'short', year: 'numeric' }) })}{b.pinned && <> · <span className="text-tungsten">{t('onProfile')}</span></>}</p>
            <button type="button" disabled={busy} onClick={toggle} aria-pressed={b.pinned} aria-label={t(b.pinned ? 'unpinLabel' : 'pinLabel', { badge: name })}
              className="mt-1 inline-flex w-fit items-center gap-1.5 rounded-md border border-line px-2.5 py-1 text-xs hover:border-tungsten hover:text-tungsten disabled:opacity-60">
              <Icon name="pin" className="size-3.5" />{b.pinned ? t('unpin') : t('pin')}
            </button>
            {error && <p role="alert" className="text-xs text-danger">{error}</p>}
          </>
        ) : (
          <p className="break-words text-xs text-text/80"><span className="sr-only">{t('notYet')}. </span>{t(`how.${b.id}`)}</p>
        )}
      </div>
      {top && open && (
        <LuminaryDialog earnedAt={b.earnedAt} mine pinned={b.pinned} onTogglePin={toggle} busy={busy} error={error} onClose={() => setOpen(false)} />
      )}
      {isFellowBadge(b.id) && open && (
        <FellowDialog id={b.id} earnedAt={b.earnedAt} mine pinned={b.pinned} onTogglePin={toggle} busy={busy} error={error} onClose={() => setOpen(false)} />
      )}
    </div>
  );
}
