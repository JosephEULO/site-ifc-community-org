import clsx from 'clsx';
import { memo } from 'react';
import { isModuleOn } from '@/core/api';
import { cardPlace, onboardingProgress, type OnboardingSignup } from '@/core/onboardingSignups';
import { useT } from '@/core/i18n';
import { Button, Icon, Pill } from '@/design-system';
import { Errors } from '../AdminDialog';
import { doneText, statusOf } from './Approval';
import { CardAvatar } from './CardAvatar';
import { InvitationCardActions } from './InvitationCardActions';
import { useRoles } from './InvitationManagementCard';
import { useInvitationActions } from './useInvitationActions';

/**
 * One request in the compact list (admin_card_v2): a checkbox for Bulk invite, a button that opens the full card (it says
 * whether the card is open and which panel it controls), the main invite button and ⋯. Long names and roles are cut off
 * here and shown in full in the card. Redraws only when its own card (or its open or picked state) changes.
 */
export const InvitationRow = memo(function InvitationRow({ card: c, open, panel, picked, onOpen, onPick, rowRef, narrow = false }: {
  card: OnboardingSignup; open: boolean; panel: string; picked: boolean; narrow?: boolean;
  onOpen: (id: string) => void; onPick: (id: string, on: boolean) => void; rowRef?: (el: HTMLButtonElement | null) => void;
}) {
  const { t } = useT('admin');
  const a = useInvitationActions(c);
  const name = `${c.firstName} ${c.lastName}`;
  const roles = useRoles(c);
  const place = cardPlace({ ...c, website: isModuleOn('front_door_v2') ? c.website : undefined });
  const p = onboardingProgress(c);
  const referred = c.referral?.status === 'referred' ? c.referral.profile.displayName : null;
  const pickable = c.status !== 'joined' && !c.archivedAt;
  return (
    <div className={clsx('flex flex-col gap-1 rounded-xl border bg-surface px-2 py-2 sm:px-3', open ? 'border-tungsten' : 'border-line')}>
      <div className="flex items-center gap-2">
        <label className="grid size-11 shrink-0 cursor-pointer place-items-center">
          <input type="checkbox" checked={picked} disabled={!pickable} onChange={(e) => onPick(c.id, e.currentTarget.checked)} aria-label={t('InvitationCard.pick', { name })} className="size-4 accent-[var(--color-tungsten)]" />
        </label>
        <button ref={rowRef} type="button" data-row={c.id} aria-expanded={open} aria-controls={open ? panel : undefined} onClick={() => onOpen(c.id)}
          className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-tungsten">
          <Icon name="chevron" className={clsx('hidden size-4 shrink-0 text-muted transition sm:block motion-reduce:transition-none', open ? 'rotate-0' : '-rotate-90')} />
          <CardAvatar card={c} name={name} size="sm" />
          <span className="min-w-0 flex-1">
            <span className="flex min-w-0 items-baseline gap-2">
              <span className="truncate font-medium">{name}</span>
              {referred && <span title={t('InvitationCard.referredByName', { name: referred })} className="shrink-0 text-tungsten"><Icon name="link" className="size-3.5" label={t('InvitationCard.referredByName', { name: referred })} /></span>}
              {isModuleOn('front_door_v2') && c.pronouns && !narrow && <span className="hidden shrink-0 text-sm text-muted sm:inline">{c.pronouns}</span>}
            </span>
            <span className="block truncate text-sm text-muted">{[...roles, place].join(' · ')}</span>
          </span>
          <span className={clsx('hidden shrink-0 text-xs text-muted', !narrow && 'md:inline')}>{t('InvitationCard.progress', { done: p.done, total: p.total })}</span>
          <Pill tone={statusOf(c).tone} className="shrink-0">{t(statusOf(c).key)}</Pill>
        </button>
        {/* A card that waits for the OK is opened first: Approve sits in the card, beside the photo. */}
        {c.status !== 'joined' && !c.archivedAt && c.approval !== 'waiting' && (
          <span className={clsx('hidden shrink-0', !narrow && 'sm:block')}>
            <Button type="button" variant={c.status === 'new' ? 'primary' : 'secondary'} size="sm" disabled={a.busy} className="px-3 py-2" onClick={() => void a.invite()}
              aria-label={t(c.status === 'invited' ? 'Onboarding.inviteAgainLabel' : 'Onboarding.inviteLabel', { name })}>
              {t(c.status === 'invited' ? 'Onboarding.inviteAgain' : 'Onboarding.invite')}
            </Button>
          </span>
        )}
        <InvitationCardActions card={c} name={name} actions={a} onView={() => onOpen(c.id)} />
      </div>
      {(a.errors.length > 0 || (a.done && a.done !== 'copied') || a.link) && (
        <div className="px-2 pb-1 text-sm">
          {a.link && <p className="break-all text-xs text-muted">{a.done === 'copied' ? t('Onboarding.copied') : t('Onboarding.linkLabel')} {a.link}</p>}
          <p role="status" className="text-success">{doneText(t, a.done, name)}</p>
          <Errors errors={a.errors} />
        </div>
      )}
    </div>
  );
});
