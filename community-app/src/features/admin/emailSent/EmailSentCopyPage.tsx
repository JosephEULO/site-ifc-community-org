import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { useViewer } from '@/core/auth/useViewer';
import { isSuperAdmin } from '@/core/permissions';
import { COPY_KEPT, displayNumber, insightsOn, onboardingSentCopy, type SeriesEmail } from '@/core/onboardingSignups';
import { timeWithZone } from '@/core/onboardingSignups/format';
import { useT } from '@/core/i18n';
import { NotFound } from '@/features/misc/NotFound';

/**
 * email_insights (EMAILSEND-003): "View sent copy", opened in its own tab from an email's details on the sign-up card
 * (/admin/email-sent?signup=<id>&email=<id>[&copy=<id>]). What the email said when it went out, drawn again by the data
 * service from the wording version and the first name it was sent with. The join link is a placeholder and every link,
 * the unsubscribe link too, is turned off; the frame is sandboxed (no scripts, no same-origin, no forms). Super Admin only;
 * Not found otherwise or while the switch is off.
 */
export function EmailSentCopyPage() {
  const { t } = useT('admin');
  const { viewer } = useViewer();
  const [params, setParams] = useSearchParams();
  const signup = params.get('signup') ?? '';
  const email = (params.get('email') ?? '') as SeriesEmail;
  const copyId = params.get('copy') ?? undefined;
  const allowed = isSuperAdmin(viewer) && insightsOn() && Boolean(signup) && COPY_KEPT.has(email);
  const { data, isLoading } = useQuery({
    queryKey: ['onboarding-sent-copy', signup, email, copyId ?? 'newest'],
    queryFn: () => onboardingSentCopy(viewer, signup, email, copyId),
    enabled: allowed,
    staleTime: 60_000,
  });
  if (!allowed) return <NotFound />;
  const name = t(`Onboarding.mail.name.${email}`);
  const copy = data?.copy ?? null;
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      <header className="flex flex-col gap-1">
        <p className="label-caps text-tungsten">{t('InvitationCard.insights.copyKicker')}</p>
        <h1 className="font-display text-3xl">{displayNumber(email)} · {name}</h1>
        <p className="text-sm text-muted">{t('InvitationCard.insights.copyNote')}</p>
      </header>
      {isLoading ? <p role="status" className="text-sm text-muted">{t('InvitationCard.insights.copyLoading')}</p>
        : !data ? <p role="alert" className="text-sm text-danger">{t('InvitationCard.insights.copyFailed')}</p>
        : !copy ? <p className="text-sm text-muted">{t('InvitationCard.insights.noCopy')}</p>
        : (
          <>
            {data.copies.length > 1 && (
              <label className="flex flex-wrap items-center gap-2 text-sm">
                <span className="text-muted">{t('InvitationCard.insights.whichSend')}</span>
                <select value={copy.id} className="border border-line bg-[var(--color-input)] px-2 py-1.5"
                  onChange={(e) => setParams((p) => { const n = new URLSearchParams(p); n.set('copy', e.target.value); return n; })}>
                  {data.copies.map((c) => <option key={c.id} value={c.id}>{timeWithZone(c.sentAt)}</option>)}
                </select>
              </label>
            )}
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 text-sm">
              <dt className="text-muted">{t('InvitationCard.insights.sentAt')}</dt><dd>{timeWithZone(copy.sentAt)}</dd>
              <dt className="text-muted">{t('InvitationCard.insights.wording')}</dt>
              <dd>{copy.wordingVersion ? t('InvitationCard.wording.version', { version: copy.wordingVersion }) : t('InvitationCard.wording.builtIn')}</dd>
              <dt className="text-muted">{t('InvitationCard.send.subject')}</dt><dd className="break-words font-medium">{copy.subject}</dd>
            </dl>
            <iframe
              title={t('InvitationCard.insights.copyFrame', { email: name })}
              sandbox=""
              referrerPolicy="no-referrer"
              srcDoc={copy.html}
              className="h-[80vh] w-full rounded-xl border border-line bg-ink"
            />
            <details className="text-sm">
              <summary className="cursor-pointer text-tungsten">{t('InvitationCard.send.plainText')}</summary>
              <pre className="mt-2 whitespace-pre-wrap break-words rounded-lg border border-line bg-surface-2 p-3 text-xs">{copy.text}</pre>
            </details>
          </>
        )}
    </div>
  );
}
