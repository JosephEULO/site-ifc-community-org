import * as Dropdown from '@radix-ui/react-dropdown-menu';
import { useState } from 'react';
import { Link } from 'react-router';
import { isModuleOn } from '@/core/api';
import { RESENDABLE_EMAILS, type OnboardingSignup } from '@/core/onboardingSignups';
import { useT } from '@/core/i18n';
import { Icon } from '@/design-system';
import { Errors } from '../AdminDialog';
import { ConfirmDialog } from './ConfirmDialog';
import { SignupCardEditDialog } from '../cardEdit/SignupCardEditDialog';
import type { InvitationActions } from './useInvitationActions';

const item = 'flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-left text-sm outline-none data-[highlighted]:bg-surface data-[highlighted]:text-tungsten';

/**
 * The ⋯ menu of a card or row (a real menu: arrow keys, Escape, focus back on ⋯): Invite or Invite again, Copy invite link,
 * Resend the invite email, View full record, Archive or Unarchive, then Remove request… in red below a line. Remove and
 * Resend ask first; the question names the person and how many emails go out.
 */
export function InvitationCardActions({ card: c, name, actions: a, onView }: { card: OnboardingSignup; name: string; actions: InvitationActions; onView?: () => void }) {
  const { t } = useT('admin');
  const [ask, setAsk] = useState<'remove' | 'resend' | 'edit' | null>(null);
  // signup_card_edit: Edit card, only for a card that hasn't joined (the server refuses those too).
  const canEdit = isModuleOn('signup_card_edit') && c.status !== 'joined';
  // The server's rule (review M2): only an invited, unarchived card is resent, and Invite only for an unarchived card.
  const canResend = c.status === 'invited' && !c.archivedAt && RESENDABLE_EMAILS.has('1');
  return (
    <>
      <Dropdown.Root modal={false}>
        <Dropdown.Trigger data-testid="card-menu" className="grid size-11 shrink-0 place-items-center rounded-full text-text outline-none hover:text-tungsten focus-visible:ring-2 focus-visible:ring-tungsten" aria-label={t('InvitationCard.more', { name })}>
          <Icon name="more" />
        </Dropdown.Trigger>
        <Dropdown.Portal>
          <Dropdown.Content align="end" sideOffset={6} className="z-[70] w-60 rounded-xl border border-line bg-surface-2 p-1.5 shadow-2xl shadow-black/60">
            {c.status !== 'joined' && (<>
              {c.approval === 'waiting' && <Dropdown.Item className={item} disabled={a.busy || Boolean(c.archivedAt)} onSelect={() => void a.approve()}>{t('Onboarding.approval.approve')}</Dropdown.Item>}
              <Dropdown.Item className={item} disabled={a.busy || Boolean(c.archivedAt)} onSelect={() => void a.invite()}>{t(c.status === 'invited' ? 'Onboarding.inviteAgain' : 'Onboarding.invite')}</Dropdown.Item>
              <Dropdown.Item className={item} onSelect={() => void a.copy()}>{t('Onboarding.copy')}</Dropdown.Item>
            </>)}
            {canEdit && <Dropdown.Item className={item} onSelect={() => setAsk('edit')}>{t('CardEdit.editCard')}</Dropdown.Item>}
            {canResend && <Dropdown.Item className={item} disabled={a.busy} onSelect={() => setAsk('resend')}>{t('InvitationCard.resend')}</Dropdown.Item>}
            {c.status === 'joined' && c.member
              ? <Dropdown.Item asChild><Link to={`/members/${c.member.handle}`} className={item}>{t('InvitationCard.viewRecord')}</Link></Dropdown.Item>
              : onView && <Dropdown.Item className={item} onSelect={onView}>{t('InvitationCard.viewRecord')}</Dropdown.Item>}
            {c.archivedAt !== undefined && (
              <Dropdown.Item className={item} onSelect={() => void a.archive(!c.archivedAt)}>{t(c.archivedAt ? 'InvitationCard.unarchive' : 'InvitationCard.archive')}</Dropdown.Item>
            )}
            <Dropdown.Separator className="my-1 h-px bg-line" />
            <Dropdown.Item className={`${item} text-danger data-[highlighted]:text-danger`} onSelect={() => setAsk('remove')}>{t('InvitationCard.removeRequest')}</Dropdown.Item>
          </Dropdown.Content>
        </Dropdown.Portal>
      </Dropdown.Root>
      {ask === 'remove' && (
        <ConfirmDialog title={t('Onboarding.removeAsk', { name })} description={t('InvitationCard.removeWhy')} confirm={t('Onboarding.removeYes')} cancel={t('Onboarding.removeKeep')} danger busy={a.busy}
          onClose={() => setAsk(null)} onConfirm={() => void a.remove().then((ok) => { if (ok) setAsk(null); })}><div className="mt-3"><Errors errors={a.errors} /></div></ConfirmDialog>
      )}
      {ask === 'edit' && <SignupCardEditDialog card={c} onClose={() => setAsk(null)} />}
      {ask === 'resend' && (
        <ConfirmDialog title={t('InvitationCard.resendAsk', { name })} description={t('InvitationCard.resendWhy', { count: 1 })} confirm={t('InvitationCard.resendYes', { count: 1 })} cancel={t('InvitationCard.cancel')} busy={a.busy}
          onClose={() => setAsk(null)} onConfirm={() => void a.resend('1').then((ok) => { if (ok) setAsk(null); })}><div className="mt-3"><Errors errors={a.errors} /></div></ConfirmDialog>
      )}
    </>
  );
}
