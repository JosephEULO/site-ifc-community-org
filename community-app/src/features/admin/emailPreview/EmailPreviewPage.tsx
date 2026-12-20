import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { useViewer } from '@/core/auth/useViewer';
import { isSuperAdmin } from '@/core/permissions';
import { displayNumber, editableEmail, onboardingEmailPreview, sendControlsOn, SENDABLE_EMAILS, type SeriesEmail } from '@/core/onboardingSignups';
import { useT } from '@/core/i18n';
import { NotFound } from '@/features/misc/NotFound';
import { Button } from '@/design-system';
import { WordingEditor } from './WordingEditor';

/**
 * email_send_controls: one person's email exactly as it would go out, with their first name, opened in its own tab from
 * the sign-up card (/admin/email-preview?signup=<id>&email=<id>). Super Admin only; Not found otherwise or while the switch
 * is off. The email's own HTML is drawn in a sandboxed frame (no scripts, no same-origin, no forms) and every link in it
 * is turned off by the data service, so nothing in the preview (Join, Unsubscribe, settings) can be followed.
 * "Edit wording" (EMAILSEND-002) opens the wording editor on this page: drafts, a before-and-after review, approval and
 * every version with restore. The preview above it always shows the words sends use now (the latest approved version).
 */
export function EmailPreviewPage() {
  const { t } = useT('admin');
  const { viewer } = useViewer();
  const [params, setParams] = useSearchParams();
  const editing = params.get('edit') === 'wording';
  const setEditing = (on: boolean) => setParams((p) => { const n = new URLSearchParams(p); if (on) n.set('edit', 'wording'); else n.delete('edit'); return n; });
  const signup = params.get('signup') ?? '';
  const email = (params.get('email') ?? '') as SeriesEmail;
  const allowed = isSuperAdmin(viewer) && sendControlsOn() && Boolean(signup) && SENDABLE_EMAILS.includes(email);
  const { data, isLoading } = useQuery({
    queryKey: ['onboarding-email-preview', signup, email],
    queryFn: () => onboardingEmailPreview(viewer, signup, email),
    enabled: allowed,
    staleTime: 60_000,
  });
  if (!allowed) return <NotFound />;
  const name = t(`Onboarding.mail.name.${email}`);
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      <header className="flex flex-col gap-1">
        <p className="label-caps text-tungsten">{t('InvitationCard.send.previewKicker')}</p>
        <h1 className="font-display text-3xl">{displayNumber(email)} · {name}</h1>
        <p className="text-sm text-muted">{t('InvitationCard.send.previewNote')}</p>
        {editableEmail(email) && !editing && (
          <div><Button type="button" size="sm" variant="secondary" className="mt-2" onClick={() => setEditing(true)}>{t('InvitationCard.wording.edit')}</Button></div>
        )}
      </header>
      {editing && editableEmail(email) && <WordingEditor email={email} signup={signup} onClose={() => setEditing(false)} />}
      {isLoading ? <p role="status" className="text-sm text-muted">{t('InvitationCard.send.previewLoading')}</p>
        : !data ? <p role="alert" className="text-sm text-danger">{t('InvitationCard.send.previewFailed')}</p>
        : (
          <>
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 text-sm">
              <dt className="text-muted">{t('InvitationCard.send.subject')}</dt><dd className="break-words font-medium">{data.subject}</dd>
            </dl>
            <iframe
              title={t('InvitationCard.send.previewFrame', { email: name })}
              sandbox=""
              referrerPolicy="no-referrer"
              srcDoc={data.html}
              className="h-[80vh] w-full rounded-xl border border-line bg-ink"
            />
            <details className="text-sm">
              <summary className="cursor-pointer text-tungsten">{t('InvitationCard.send.plainText')}</summary>
              <pre className="mt-2 whitespace-pre-wrap break-words rounded-lg border border-line bg-surface-2 p-3 text-xs">{data.text}</pre>
            </details>
          </>
        )}
    </div>
  );
}
