import { useMutation } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { unsubscribeNewsletter } from '@/core/outreach';
import { Button, ButtonLink, EmptyState } from '@/design-system';
import { useT } from '@/core/i18n';

/**
 * The unsubscribe link at the end of every newsletter. It asks first and acts only on the button (Code Checker M3):
 * email scanners that open links must not unsubscribe anyone. Mail apps' own one-click button posts to the scheduler
 * Worker instead. It only turns the newsletter off for that member.
 */
export function NewsletterUnsubscribePage() {
  const { t } = useT('outreach');
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const go = useMutation({ mutationFn: () => unsubscribeNewsletter(token) });
  if (go.data === true) {
    return (
      <EmptyState page title={t('Unsubscribe.doneTitle')} action={<ButtonLink to="/" variant="secondary">{t('Unsubscribe.back')}</ButtonLink>}>
        {t('Unsubscribe.doneBody')}
      </EmptyState>
    );
  }
  if (go.data === false || go.isError) {
    return (
      <EmptyState page title={t('Unsubscribe.brokenTitle')} action={<ButtonLink to="/settings#newsletter" variant="secondary">{t('Unsubscribe.openSettings')}</ButtonLink>}>
        {t('Unsubscribe.brokenBody')}
      </EmptyState>
    );
  }
  return (
    <EmptyState page title={t('Unsubscribe.askTitle')} action={<Button onClick={() => go.mutate()} disabled={go.isPending || !token}>{go.isPending ? t('Unsubscribe.working') : t('Unsubscribe.button')}</Button>}>
      {t('Unsubscribe.askBody')}
    </EmptyState>
  );
}
