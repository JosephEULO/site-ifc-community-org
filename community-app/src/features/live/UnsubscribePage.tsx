import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { unsubscribeGuideEmails } from '@/core/guide';
import { useT } from '@/core/i18n';
import { ButtonLink, EmptyState, Skeleton } from '@/design-system';

/**
 * The one-click unsubscribe link at the end of every guide email: it stops guide emails, nothing else. Members can't
 * turn the guide off in Settings (Joey, 2026-11-15), but the law needs a way to stop these emails, so this link stays.
 */
export function UnsubscribePage() {
  const { t } = useT('live');
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const { data, isLoading } = useQuery({ queryKey: ['guide-unsubscribe', token], queryFn: () => unsubscribeGuideEmails(token), staleTime: Infinity });
  if (isLoading) return <><h1 className="sr-only">{t('UnsubscribePage.working')}</h1><Skeleton className="h-40" /></>;
  return data ? (
    <EmptyState page title={t('UnsubscribePage.done')} action={<ButtonLink to="/" variant="secondary">{t('UnsubscribePage.back')}</ButtonLink>}>
      {t('UnsubscribePage.doneHelp')}
    </EmptyState>
  ) : (
    <EmptyState page title={t('UnsubscribePage.failed')} action={<ButtonLink to="/" variant="secondary">{t('UnsubscribePage.back')}</ButtonLink>}>
      {t('UnsubscribePage.failedHelp')}
    </EmptyState>
  );
}
