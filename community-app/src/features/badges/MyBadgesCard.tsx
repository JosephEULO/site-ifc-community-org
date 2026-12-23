/**
 * The member's own badges (Joey, Nov 17: "Build badges"), on their Home while the Badges switch is on (moved from their
 * profile, BADGE-001; owner, Dec 23, 2026: "Move it ... to HOME. make the section collaspasabe"). Shut, it is one row with
 * the badges they've earned; open, every badge, with how to earn the rest. Only the member sees it; they pin the badges
 * they want others to see, and those show on their profile (PinnedBadges). Luminary, the top badge, opens its pop-up.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { useId, useState, type ReactNode } from 'react';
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

const OPEN_KEY = 'ifc-badges-open';
const readOpen = () => { try { return localStorage.getItem(OPEN_KEY) === '1'; } catch { return false; } };

function BadgesCard({ badges, className }: { badges: MyBadge[]; className?: string }) {
  const { t } = useT('badges');
  const titleId = useId();
  const bodyId = useId();
  // Shut to start, so Home stays short; the member's choice is remembered on this device.
  const [open, setOpen] = useState(readOpen);
  const toggle = () => {
    setOpen(!open);
    try { localStorage.setItem(OPEN_KEY, open ? '0' : '1'); } catch { /* private browsing: it just isn't remembered */ }
  };
  const earned = badges.filter((b) => b.earnedAt);
  const toEarn = badges.filter((b) => !b.earnedAt);
  return (
    <StudioCard aria-labelledby={titleId} className={clsx('overflow-hidden', className)}>
      <h2>
        <button type="button" onClick={toggle} aria-expanded={open} aria-controls={bodyId}
          className="flex w-full flex-wrap items-center gap-x-4 gap-y-3 p-5 text-start focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-tungsten">
          <span id={titleId} className="title-serif min-w-0 break-words font-display text-[1.6rem] leading-tight">{t('title')}</span>
          {!open && earned.length > 0 && (
            <span aria-hidden className="order-last flex w-full flex-wrap gap-2 sm:order-none sm:w-auto">
              {earned.slice(0, 6).map((b) => <BadgeMark key={b.id} id={b.id} className="size-10" />)}
              {earned.length > 6 && <span className="grid size-10 place-items-center rounded-full border border-line text-xs font-semibold tabular-nums text-text/80">+{fmtNumber(earned.length - 6)}</span>}
            </span>
          )}
          <span className="ms-auto flex items-center gap-3">
            <span className="text-xs font-normal tabular-nums text-text/80">{t('count', { earned: fmtNumber(earned.length), total: fmtNumber(badges.length) })}</span>
            <Icon name="chevron" className={clsx('size-5 shrink-0 text-tungsten transition motion-reduce:transition-none', open && 'rotate-180')} />
          </span>
        </button>
      </h2>
      <div id={bodyId} hidden={!open}>
        {open && (
          <div className="flex flex-col gap-6 border-t border-line p-5">
            <p className="flex items-start gap-1.5 text-xs text-text/80"><Icon name="lock" className="mt-px size-3.5 shrink-0" />{t('private')}</p>
            {earned.length > 0 && <Group title={t('earnedHeading')} badges={earned} />}
            {toEarn.length > 0 && <Group title={t('toEarnHeading')} badges={toEarn} />}
          </div>
        )}
      </div>
    </StudioCard>
  );
}

function Group({ title, badges }: { title: ReactNode; badges: MyBadge[] }) {
  return (
    <div className="flex flex-col gap-4">
      <h3 className="text-sm font-semibold">{title}</h3>
      {/* One column in a narrow card, more across on a wide one. Names and hints wrap; nothing is cut off. */}
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-x-6 gap-y-5">
        {badges.map((b) => <li key={b.id}><BadgeRow badge={b} /></li>)}
      </ul>
    </div>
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
    <div className="flex h-full items-start gap-4">
      {popup ? (
        // Luminary and Collective Fellow open their pop-up: what it means, how it's earned, when, and Pin.
        <button type="button" onClick={() => setOpen(true)} aria-label={t('luminary.open', { badge: name })} aria-haspopup="dialog"
          className="shrink-0 rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-tungsten">
          <BadgeMark id={b.id} earned={Boolean(b.earnedAt)} className="size-14" />
        </button>
      ) : <BadgeMark id={b.id} earned={Boolean(b.earnedAt)} className="size-14" />}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <h4 className={clsx('break-words text-sm font-semibold', !b.earnedAt && 'text-text/80')}>
          {popup ? <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog" className="break-words text-start underline-offset-2 hover:underline">{name}</button> : name}
        </h4>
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
