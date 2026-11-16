import { useMutation } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { confirmNewsletterSignup } from '@/core/outreach';
import { Button, ButtonLink, EmptyState } from '@/design-system';
import { useT } from '@/core/i18n';

/**
 * The link in the confirm email (file 56). Like the unsubscribe page, it acts only on the button, so a mail scanner
 * opening the link can't sign anyone up.
 */
export function NewsletterConfirmPage() {
  const { t } = useT('outreach');
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const go = useMutation({ mutationFn: () => confirmNewsletterSignup(token) });
  if (go.data === true) {
    return (
      <EmptyState page title={t('NewsletterConfirm.doneTitle')} action={<ButtonLink to="/" variant="secondary">{t('NewsletterConfirm.visit')}</ButtonLink>}>
        {t('NewsletterConfirm.doneBody')}
      </EmptyState>
    );
  }
  if (go.data === false || go.isError) {
    return (
      <EmptyState page title={t('NewsletterConfirm.brokenTitle')} action={<ButtonLink to="/newsletter" variant="secondary">{t('NewsletterConfirm.again')}</ButtonLink>}>
        {t('NewsletterConfirm.brokenBody')}
      </EmptyState>
    );
  }
  return (
    <EmptyState page title={t('NewsletterConfirm.askTitle')} action={<Button onClick={() => go.mutate()} disabled={go.isPending || !token}>{go.isPending ? t('NewsletterConfirm.confirming') : t('NewsletterConfirm.button')}</Button>}>
      {t('NewsletterConfirm.askBody')}
    </EmptyState>
  );
}
