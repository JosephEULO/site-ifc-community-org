import clsx from 'clsx';
import { STATUS_LOOK, TONE_TEXT, type EmailStatus } from '@/core/onboardingSignups';
import { useT } from '@/core/i18n';
import { Icon } from '@/design-system';

/** An email's status: its icon and colour from the one status map, and always its words (never colour alone). */
export function EmailStatusIndicator({ status, date, className, iconOnly = false }: { status: EmailStatus; date?: string; className?: string; iconOnly?: boolean }) {
  const { t } = useT('admin');
  const look = STATUS_LOOK[status];
  const words = t(`InvitationCard.status.${status}`, { date: date ?? '' });
  return (
    <span data-status={status} className={clsx('inline-flex items-center gap-1.5', TONE_TEXT[look.tone], className)}>
      <Icon name={look.icon} className="size-4 shrink-0" />
      {iconOnly ? <span className="sr-only">{words}</span> : <span>{words}</span>}
    </span>
  );
}
