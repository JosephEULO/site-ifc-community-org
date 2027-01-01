import type { Done } from './useInvitationActions';
import type { OnboardingSignup } from '@/core/onboardingSignups';
import { useT } from '@/core/i18n';

/** The card's pill: its status, or that it waits for the Super Admin's OK (approve_after_signup). */
export function statusOf(c: OnboardingSignup): { key: string; tone: 'tungsten' | 'neutral' } {
  if (c.approval === 'waiting') return { key: 'Onboarding.approval.waiting', tone: 'tungsten' };
  if (c.approval === 'approved') return { key: 'Onboarding.approval.approved', tone: 'neutral' };
  return { key: `Onboarding.status.${c.status}`, tone: c.status === 'new' ? 'tungsten' : 'neutral' };
}

/** What the last action on a card did, in words ('' for nothing to say). */
export function doneText(t: (key: string, values: { name: string }) => string, done: Done, name: string): string {
  if (!done || done === 'copied') return '';
  return done === 'approved' ? t('Onboarding.approval.done', { name }) : done === 'approvedNoEmail' ? t('Onboarding.approval.doneNoEmail', { name }) : t(`InvitationCard.done.${done}`, { name });
}

/** What the OK is about, above the card's buttons. */
export function ApprovalNote({ card: c, name }: { card: OnboardingSignup; name: string }) {
  const { t } = useT('admin');
  return c.approval === 'waiting' ? <p className="text-sm">{t('Onboarding.approval.waitingNote', { name })}</p> : null;
}
