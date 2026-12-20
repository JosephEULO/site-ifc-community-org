/**
 * What a Send Feedback card carried (FEEDBACK-001), for the team only: the page, the member's sign-in email, recent
 * browser errors and the screenshot. Shown on the Feedback page's bug and idea rows and in a support chat the team
 * opens, only while feedback_card is on and only for items sent from the card (anything else shows nothing).
 */
import { useQuery } from '@tanstack/react-query';
import { useViewer } from '@/core/auth/useViewer';
import { feedbackCardOn, feedbackContext, type FeedbackType } from '@/core/feedback/card';
import { canModerate } from '@/core/permissions';
import { useT } from '@/core/i18n';
import { AttachmentList } from './AttachmentPicker';

export function FeedbackSentWith({ kind, id }: { kind: FeedbackType; id: string }) {
  const { t } = useT('feedback');
  const { viewer } = useViewer();
  const team = canModerate(viewer) && feedbackCardOn();
  const { data } = useQuery({ queryKey: ['feedback-context', kind, id], queryFn: () => feedbackContext(viewer, kind, id), enabled: team });
  if (!team || !data) return null;
  return (
    <details className="border border-line bg-surface-2 px-3 py-2 text-xs" data-testid="feedback-sent-with">
      <summary className="cursor-pointer font-semibold uppercase tracking-[0.12em] text-muted">{t('Card.sentWith')}</summary>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        <dt className="text-muted">{t('Card.sentPage')}</dt><dd className="break-all">{data.page || '—'}</dd>
        <dt className="text-muted">{t('Card.sentEmail')}</dt>
        <dd className="break-all">{data.email === null ? <span className="text-muted">{t('Card.sentEmailSuperAdmin')}</span> : data.email || '—'}</dd>
        <dt className="text-muted">{t('Card.sentErrors')}</dt>
        <dd>{data.errors.length ? <ul className="flex flex-col gap-0.5">{data.errors.map((e, i) => <li key={i} className="break-words font-mono">{e}</li>)}</ul> : t('Card.sentNoErrors')}</dd>
        {data.screenshot && <><dt className="text-muted">{t('Card.sentShot')}</dt><dd><AttachmentList items={[{ bucket: 'post-images', path: data.screenshot.path, name: data.screenshot.path.split('/').pop() ?? '', mime: 'image/webp', size: 0 }]} /></dd></>}
      </dl>
    </details>
  );
}
