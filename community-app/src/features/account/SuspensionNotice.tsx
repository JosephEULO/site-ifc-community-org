import { Link, useSearchParams } from 'react-router';
import { useT } from '@/core/i18n';
import { APPEAL_DAYS, REASONS, type Reason } from '@/core/memberActions';
import { Card } from '@/design-system';

/** The reason and end date a refused sign-in brought back (#ifc_reason=...&ifc_until=..., or ?reason=&until=). */
export function suspensionFromAddress(): { reason: Reason | null; until: string | null } {
  if (typeof window === 'undefined') return { reason: null, until: null };
  const hash = new URLSearchParams(window.location.hash.slice(1));
  const query = new URLSearchParams(window.location.search);
  const raw = hash.get('ifc_reason') ?? query.get('reason');
  const until = hash.get('ifc_until') ?? query.get('until');
  return { reason: REASONS.includes(raw as Reason) ? (raw as Reason) : null, until: until && !Number.isNaN(Date.parse(until)) ? until : null };
}

/**
 * What a suspended member sees when they try to sign in (switch member_actions): that the account is suspended, why, when
 * it lifts (or that a person is reviewing it), and how to reach support or appeal within APPEAL_DAYS.
 */
export function SuspensionNotice({ reason, until }: { reason: Reason | null; until: string | null }) {
  const { t, i18n } = useT('memberActions');
  const when = until ? new Date(until).toLocaleDateString(i18n.language, { year: 'numeric', month: 'long', day: 'numeric' }) : null;
  return (
    <div role="alert" data-testid="suspension-notice" className="mx-auto mt-10 max-w-lg">
    <Card className="p-6">
      <h1 className="font-display text-3xl">{t('notice.title')}</h1>
      <p className="mt-3 text-sm">{t('notice.reason', { reason: t(`reasons.${reason ?? 'other'}`) })}</p>
      <p className="mt-2 text-sm">{when ? t('notice.until', { date: when }) : t('notice.review')}</p>
      <p className="mt-2 text-sm text-muted">{t('notice.appeal', { days: APPEAL_DAYS })}</p>
      <p className="mt-4 text-sm"><Link to="/help" className="font-medium text-tungsten hover:underline">{t('notice.support')}</Link></p>
    </Card>
    </div>
  );
}

/** /account-suspended: the notice on its own page. */
export function SuspensionNoticePage() {
  const [params] = useSearchParams();
  const fromAddress = suspensionFromAddress();
  const reason = REASONS.includes(params.get('reason') as Reason) ? (params.get('reason') as Reason) : fromAddress.reason;
  return <SuspensionNotice reason={reason} until={params.get('until') ?? fromAddress.until} />;
}
