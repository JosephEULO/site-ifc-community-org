import { useMutation } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { unsubscribeNoticeEmails } from '@/core/outreach';
import { Button, ButtonLink, EmptyState } from '@/design-system';
import { useT } from '@/core/i18n';

/**
 * The unsubscribe link in the emails about who reached out (member_notice_emails, NOTICE-001). It asks first and acts only
 * on the button, like the newsletter's page: email scanners that open links must not unsubscribe anyone. It stops those
 * emails and nothing else, works signed out, and works whatever the switch says.
 */
export function NoticeUnsubscribePage() {
  const { t } = useT('outreach');
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const go = useMutation({ mutationFn: () => unsubscribeNoticeEmails(token) });
  const settings = <ButtonLink to="/settings#notifications" variant="secondary">{t('Unsubscribe.openSettings')}</ButtonLink>;
  if (go.data === true) return <EmptyState page title={t('NoticeUnsubscribe.doneTitle')} action={settings}>{t('NoticeUnsubscribe.doneBody')}</EmptyState>;
  if (go.data === false || go.isError) return <EmptyState page title={t('Unsubscribe.brokenTitle')} action={settings}>{t('NoticeUnsubscribe.brokenBody')}</EmptyState>;
  return (
    <EmptyState page title={t('NoticeUnsubscribe.askTitle')} action={<Button onClick={() => go.mutate()} disabled={go.isPending || !token}>{go.isPending ? t('NoticeUnsubscribe.working') : t('NoticeUnsubscribe.button')}</Button>}>
      {t('NoticeUnsubscribe.askBody')}
    </EmptyState>
  );
}
