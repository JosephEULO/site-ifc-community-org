/**
 * Badges on the profile banner v2 (owner-approved, Dec 13, 2026): one featured badge as a pill, "+N badges" for the rest,
 * and the full badge sheet. Only badges the member shows are here: Ambassador (while they are one) and the badges they
 * earned and pinned; their private badges stay in My badges. The member chooses the featured one from the ⋯ menu or the
 * sheet; the data service checks the choice.
 */
import * as Dialog from '@radix-ui/react-dialog';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useId, useState } from 'react';
import { getPinnedBadges, isBadgeId } from '@/core/badges';
import { fmtDate, useT } from '@/core/i18n';
import type { BannerBadgeId, BannerBadges } from '@/core/profileBanner';
import { BadgeMark } from '../../badges/BadgeMark';

export function useBadgeName() {
  const { t } = useT('profiles');
  return (id: BannerBadgeId) => (id === 'ambassador' ? t('billing:AmbassadorBadge.label') : t(`badges:names.${id}`));
}

function Star({ className }: { className?: string }) {
  return <svg aria-hidden viewBox="0 0 24 24" className={className} fill="currentColor"><path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" /></svg>;
}

/** A badge's mark at any size: Ambassador's gold star medal, or the badge's own art. `row`: the blended banner's badge row. */
export function Medal({ id, size }: { id: BannerBadgeId; size: 'sm' | 'row' | 'lg' }) {
  if (id === 'ambassador') {
    return (
      <span aria-hidden className={clsx('relative grid shrink-0 place-items-center rounded-full bg-[#EAB308] text-[#422006]',
        size === 'lg' ? 'size-28 border-[6px] border-[#FDE68A] shadow-[0_10px_24px_rgba(0,0,0,0.35)]' : size === 'row' ? 'size-9 border-2 border-white/80 sm:size-[42px]' : 'size-8 border-2 border-white/80')}>
        {size === 'lg' && <span className="absolute inset-2 rounded-full border-[1.5px] border-dashed border-white/55" />}
        <Star className={size === 'lg' ? 'size-12' : size === 'row' ? 'size-5' : 'size-4'} />
      </span>
    );
  }
  return isBadgeId(id) ? <BadgeMark id={id} className={size === 'lg' ? 'size-28' : size === 'row' ? 'size-9 sm:size-[42px]' : 'size-8'} /> : null;
}

/** The featured pill and "+N badges", side by side next to the name. */
/** `compact`: the phone's smaller pills (24px, iPhone.dc.html), each with a 44px-tall hit area. */
export function BadgePills({ badges, onOpen, compact = false }: { badges: BannerBadges; onOpen: () => void; compact?: boolean }) {
  const { t } = useT('profiles');
  const name = useBadgeName();
  if (!badges.featured) return null;
  const more = badges.all.length - 1;
  return (
    <div className="flex items-center gap-2">
      <button type="button" onClick={onOpen} aria-haspopup="dialog" aria-label={t('BannerV2.featuredBadge', { badge: name(badges.featured) })}
        className={clsx(compact ? 'relative h-6 gap-[5px] px-2.5 text-xs after:absolute after:-inset-y-2.5 after:inset-x-0 after:content-[""]' : 'h-[30px] gap-1.5 px-3 text-[13px] tracking-[0.02em]', 'inline-flex items-center rounded-full bg-[#EAB308] font-bold text-[#422006] hover:brightness-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current')}>
        {badges.featured === 'ambassador' ? <span aria-hidden>★</span> : <BadgeMark id={badges.featured} className={compact ? 'size-3.5' : 'size-4'} />}
        {name(badges.featured)}
      </button>
      {more > 0 && (
        <button type="button" onClick={onOpen} aria-haspopup="dialog" aria-label={t('BannerV2.seeAllBadges', { count: badges.all.length })}
          className={clsx(compact ? 'relative h-6 border-line px-[9px] text-xs after:absolute after:-inset-y-2.5 after:inset-x-0 after:content-[""]' : 'h-[30px] border-current/50 px-2.5 text-[13px] opacity-90 hover:opacity-100', 'inline-flex items-center rounded-full border font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current')}>
          {t('BannerV2.moreBadges', { count: more })}
        </button>
      )}
    </div>
  );
}

/** The full badge sheet. The owner can choose the featured badge from it; `choosing` opens it in that mode. */
export function BadgeSheet({ memberId, memberName, badges, isOwner, choosing: startChoosing = false, onChoose, onClose, busy, errors, summary, more }: {
  memberId: string; memberName: string; badges: BannerBadges; isOwner: boolean; choosing?: boolean;
  onChoose: (id: BannerBadgeId) => Promise<boolean>; onClose: () => void; busy?: boolean; errors?: readonly string[];
  /** The blended banner's own line under the title, and what it shows besides badges (Founding Member, laurels). */
  summary?: string; more?: React.ReactNode;
}) {
  const { t } = useT('profiles');
  const name = useBadgeName();
  const groupId = useId();
  const [choosing, setChoosing] = useState(startChoosing);
  const [pick, setPick] = useState<BannerBadgeId | null>(badges.featured);
  const { data: pinned } = useQuery({ queryKey: ['pinned-badges', memberId], queryFn: () => getPinnedBadges(memberId), staleTime: 60_000 });
  const earned = new Map((pinned ?? []).map((b) => [b.id as string, b.earnedAt]));
  const about = (id: BannerBadgeId) => (id === 'ambassador' ? t('BannerV2.ambassadorAbout') : t(`badges:how.${id}`));
  const first = memberName.split(' ')[0] ?? memberName;
  return (
    <Dialog.Root open onOpenChange={(o) => { if (!o) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70" />
        <Dialog.Content className="fixed inset-x-0 bottom-0 z-50 flex max-h-[92dvh] flex-col gap-5 overflow-y-auto border-t border-line bg-surface p-5 text-text sm:inset-auto sm:left-1/2 sm:top-1/2 sm:w-[min(94vw,64rem)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-[18px] sm:border sm:p-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="flex flex-col gap-1.5">
              <Dialog.Title className="font-display text-4xl font-semibold">{choosing ? t('BannerV2.chooseFeatured') : t('BannerV2.badgesOf', { name: first })}</Dialog.Title>
              <Dialog.Description className="text-[15px] text-muted">
                {choosing ? t('BannerV2.chooseHelp') : summary ?? (badges.featured
                  ? t('BannerV2.badgesSummary', { count: badges.all.length, badge: name(badges.featured) }) : t('BannerV2.noBadges'))}
              </Dialog.Description>
            </div>
            {isOwner && !choosing && badges.all.length > 1 && (
              <button type="button" onClick={() => setChoosing(true)} className="min-h-11 rounded-[10px] border-[1.5px] border-text px-[18px] text-sm font-semibold hover:border-tungsten hover:text-tungsten">
                {t('BannerV2.chooseFeatured')}
              </button>
            )}
          </div>
          {choosing ? (
            <fieldset className="flex flex-col gap-2">
              <legend className="sr-only">{t('BannerV2.chooseFeatured')}</legend>
              {badges.all.map((id) => (
                <label key={id} className={clsx('flex cursor-pointer items-center gap-3 rounded-[12px] border p-3', pick === id ? 'border-tungsten' : 'border-line')}>
                  <input type="radio" name={groupId} value={id} checked={pick === id} onChange={() => setPick(id)} className="accent-[var(--color-tungsten)]" />
                  <Medal id={id} size="sm" />
                  <span className="font-semibold">{name(id)}</span>
                </label>
              ))}
            </fieldset>
          ) : badges.all.length > 0 && (
            <ul className="grid gap-5 sm:grid-cols-[repeat(auto-fill,minmax(11rem,1fr))]">
              {badges.all.map((id) => (
                <li key={id} className="flex flex-col items-center gap-3.5 rounded-[18px] border border-line bg-surface-2 px-5 pb-5 pt-7 text-center">
                  <Medal id={id} size="lg" />
                  {id === badges.featured && <span className="rounded-full bg-[#EAB308] px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-[0.08em] text-[#422006]">{t('BannerV2.featured')}</span>}
                  <h3 className="text-xl font-bold">{name(id)}</h3>
                  <p className="text-sm leading-relaxed text-muted">{about(id)}</p>
                  {earned.get(id) && <p className="mt-auto text-xs text-muted">{t('BannerV2.earned', { date: fmtDate(earned.get(id)!, { day: 'numeric', month: 'short', year: 'numeric' }) })}</p>}
                </li>
              ))}
            </ul>
          )}
          {!choosing && more}
          {errors && errors.length > 0 && <ul role="alert" className="text-sm text-danger">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
          <div className="flex justify-end gap-2">
            {choosing && isOwner && (
              <button type="button" disabled={busy || !pick} onClick={async () => { if (pick && (await onChoose(pick))) setChoosing(false); }}
                className="min-h-10 rounded-lg bg-tungsten px-[18px] text-sm font-bold text-ink hover:brightness-110 disabled:opacity-60">{t('BannerV2.saveFeatured')}</button>
            )}
            <Dialog.Close className="min-h-10 rounded-lg border border-line bg-surface-2 px-3.5 text-sm font-semibold text-text hover:border-tungsten">{t('BannerV2.close')}</Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
