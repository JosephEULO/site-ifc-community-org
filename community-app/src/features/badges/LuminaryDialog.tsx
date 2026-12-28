/**
 * The Luminary pop-up (Joey, Nov 29: a badge named Luminary "with a popup"): what the top badge means, how it's earned
 * (a SparkScore of 100), when it was earned and that it stays. Opened from Your badges, where its owner can pin it, and
 * from a profile where it's pinned, where anyone who sees it can read what it means.
 */
import * as Dialog from '@radix-ui/react-dialog';
import clsx from 'clsx';
import { fmtDate, useT } from '@/core/i18n';
import { Icon } from '@/design-system';
import { LuminaryMark } from './LuminaryMark';

export interface LuminaryDialogProps {
  /** When it was earned (null: not yet). */
  earnedAt: string | null;
  /** Whose it is: the viewer's own (Your badges) or someone else's (a pinned badge on their profile). */
  mine: boolean;
  pinned?: boolean;
  /** Pins or unpins it; only on the owner's own, earned badge. */
  onTogglePin?: () => void;
  busy?: boolean;
  error?: string;
  onClose: () => void;
}

export function LuminaryDialog({ earnedAt, mine, pinned = false, onTogglePin, busy, error, onClose }: LuminaryDialogProps) {
  const { t } = useT('badges');
  const name = t('names.luminary');
  const why = !mine ? t('luminary.whyTheirs') : earnedAt ? t('luminary.whyMine') : t('luminary.whyNotYet');
  return (
    <Dialog.Root open onOpenChange={(o) => { if (!o) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70" />
        <Dialog.Content className="fixed inset-x-0 bottom-0 z-50 max-h-[92dvh] overflow-y-auto border-t border-line bg-surface p-6 text-text sm:inset-auto sm:left-1/2 sm:top-1/2 sm:w-[min(92vw,26rem)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-lg sm:border">
          <div className="flex flex-col items-center gap-3 text-center">
            {/* The laurel, large, with a soft gold glow behind it once earned. */}
            <span className={clsx('grid place-items-center rounded-full p-2', earnedAt && 'bg-gold/10 shadow-[0_0_40px_-6px] shadow-gold/40')}>
              <LuminaryMark earned={Boolean(earnedAt)} className="size-24" />
            </span>
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-tungsten">{t('luminary.eyebrow')}</p>
            <Dialog.Title className="font-display text-3xl leading-tight">{name}</Dialog.Title>
            <Dialog.Description className="font-display text-lg italic text-tungsten">{t('luminary.motto')}</Dialog.Description>
            <p className="text-sm text-text/80">{why}</p>
          </div>
          <p className={clsx('mt-4 text-center text-sm', earnedAt ? 'font-semibold text-tungsten' : 'text-text/80')}>
            {earnedAt ? t('earnedOn', { date: fmtDate(earnedAt, { day: 'numeric', month: 'short', year: 'numeric' }) }) : t('notYet')}
          </p>
          <dl className="mt-4 flex flex-col gap-3 rounded-lg border border-line p-4 text-sm">
            <div>
              <dt className="text-xs font-semibold uppercase tracking-[0.12em] text-text/80">{t('luminary.howHeading')}</dt>
              <dd className="mt-0.5">{t('how.luminary')}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-[0.12em] text-text/80">{t('luminary.keepHeading')}</dt>
              <dd className="mt-0.5">{mine ? t('luminary.keep') : t('luminary.keepTheirs')}</dd>
            </div>
          </dl>
          {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            {mine && earnedAt && onTogglePin && (
              <button type="button" disabled={busy} onClick={onTogglePin} aria-pressed={pinned}
                aria-label={t(pinned ? 'unpinLabel' : 'pinLabel', { badge: name })}
                className="inline-flex items-center gap-1.5 rounded-md bg-gold px-3.5 py-2 text-sm font-semibold text-ink hover:brightness-110 disabled:opacity-60">
                <Icon name="pin" className="size-4" />{pinned ? t('unpin') : t('pin')}
              </button>
            )}
            <Dialog.Close className="rounded-md border border-line px-3.5 py-2 text-sm hover:border-tungsten hover:text-tungsten">{t('luminary.close')}</Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
