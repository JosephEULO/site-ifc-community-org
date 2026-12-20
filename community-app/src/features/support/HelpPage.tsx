import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { fileBugReport, getHelpPage, listBugReports, listMySupportChats, type BugInput } from '@/core/operations';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { useT } from '@/core/i18n';
import { Button, ButtonLink, Card, Notice, PageHeader, Skeleton } from '@/design-system';
import { Errors, inputClass, labelClass } from '@/features/admin/AdminDialog';
import { useAdminMutation } from '@/features/admin/useAdminMutation';
import { useChatDock } from './ChatDock';
import { conductOn } from '@/core/conduct';
import { bugReportV2On, suggestionsOn } from '@/core/feedback';
import { feedbackCardOn } from '@/core/feedback/card';
import { OpenFeedbackCardButton } from '@/features/feedback/FeedbackCard';
import { tourOn } from '@/core/tour';
import { ReplayTourButton } from '@/features/tour/TourSettingsSection';
import { Link } from 'react-router';

/** Bug report statuses; the words are in support.json under HelpPage.bugStatus. */
const BUG_STATUSES = ['new', 'looking', 'fixed', 'closed'] as const;

/** The Help page: Joey's help text, the Support chat with the AI helper (or a person), and Report a bug. */
export function HelpPage() {
  const { t } = useT('support');
  const { t: tf } = useT('feedback');
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data: help, isLoading } = useQuery({ queryKey: ['help-page', version], queryFn: getHelpPage });
  const sections = (help?.helpText ?? '').split(/\n\s*\n/).map((s) => s.trim()).filter(Boolean);

  return (
    <div className="flex flex-col gap-10">
      <PageHeader eyebrow={t('HelpPage.eyebrow')} title={t('HelpPage.title')}>
        {t('HelpPage.intro')}
      </PageHeader>
      {viewer.member && feedbackCardOn() ? (
        // Send Feedback card on (FEEDBACK-001): the same buttons open the one card, on Bug, Idea or Question.
        <div className="-mt-4 flex flex-wrap gap-2" data-tour="feedback-buttons">
          <OpenFeedbackCardButton type="bug">{tf('Card.reportBug')}</OpenFeedbackCardButton>
          <OpenFeedbackCardButton type="idea">{tf('Card.shareIdea')}</OpenFeedbackCardButton>
          <OpenFeedbackCardButton type="question">{tf('Card.askQuestion')}</OpenFeedbackCardButton>
        </div>
      ) : viewer.member && (bugReportV2On() || suggestionsOn()) && (
        // Report a bug / Suggest a feature (owner, Dec 2026): always one tap away from Help, only while bug_report_v2 or
        // feature_suggestions is on. With both off Help looks as it did before them, even with report_bug on.
        <div className="-mt-4 flex flex-wrap gap-2" data-tour="feedback-buttons">
          {bugReportV2On() && <ButtonLink to="/report-bug" variant="secondary">{t('HelpPage.reportBugButton')}</ButtonLink>}
          {suggestionsOn() && <ButtonLink to="/ideas" variant="secondary">{t('HelpPage.suggestButton')}</ButtonLink>}
        </div>
      )}
      {tourOn() && viewer.member && <p className="-mt-4 text-sm"><ReplayTourButton /></p>}
      {conductOn() && (
        <p className="-mt-4 text-sm">
          <Link to="/code-of-conduct" className="text-tungsten underline underline-offset-2 hover:no-underline">{t('HelpPage.conductLink')}</Link>
        </p>
      )}
      <div className="grid gap-10 lg:grid-cols-[1fr_minmax(0,28rem)]">
        <section aria-label={t('HelpPage.helpSection')} className="flex flex-col gap-6">
          {isLoading ? <Skeleton className="h-48" /> : sections.length ? sections.map((s) => {
            const [title, ...rest] = s.split('\n');
            return (
              <article key={s.slice(0, 40)} className="flex flex-col gap-2">
                <h2 className="font-display text-2xl break-words">{title}</h2>
                {rest.length > 0 && <p className="text-sm leading-relaxed text-muted">{rest.join(' ')}</p>}
              </article>
            );
          }) : <p className="text-sm text-muted">{t('HelpPage.beingWritten')}</p>}
        </section>
        <aside className="flex flex-col gap-8">
          {viewer.member ? <><SupportChats helperName={help?.helperName} helperOn={help?.helperOn ?? false} />{feedbackCardOn() ? <BugCardLauncher /> : <BugForm />}<MyBugReports key={version} /></> : (
            <Card className="flex flex-col gap-3 p-5">
              <h2 className="font-display text-2xl">{t('SupportChats.heading')}</h2>
              <p className="text-sm text-muted">{t('HelpPage.signInToChat')}</p>
              <ButtonLink to="/sign-in">{t('HelpPage.signIn')}</ButtonLink>
            </Card>
          )}
        </aside>
      </div>
    </div>
  );
}

/** The Support chat lives in the messenger window (ChatDock); here are the way in and the member's chats. */
function SupportChats({ helperName, helperOn }: { helperName?: string; helperOn: boolean }) {
  const { t } = useT('support');
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const headingId = useId();
  const openDock = useChatDock((s) => s.openDock);
  const { data: chats } = useQuery({ queryKey: ['my-support-chats', viewer.member?.id, version], queryFn: () => listMySupportChats(viewer) });
  const name = helperName || t('SupportChats.defaultHelper');
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <h2 id={headingId} className="font-display text-2xl">{t('SupportChats.heading')}</h2>
      <p className="text-sm text-muted">
        {helperOn ? t('SupportChats.helperOn', { name }) : t('SupportChats.helperOff')}
        {' '}{t('SupportChats.smallWindow')}
      </p>
      <Button type="button" className="self-start" onClick={() => openDock(null)}>{t('SupportChats.open')}</Button>
      {(chats?.length ?? 0) > 0 && (
        <div className="flex flex-col gap-2">
          <p className="label-caps text-muted">{t('SupportChats.yourChats')}</p>
          <ul className="flex flex-col gap-1 text-sm">
            {chats!.map((c) => (
              <li key={c.id}>
                <button type="button" className="text-start break-words underline-offset-4 hover:underline" onClick={() => openDock(c.id)}>
                  {c.subject || t('SupportChats.heading')} <span className="text-muted">({c.status === 'closed' ? t('SupportChats.closed') : t('SupportChats.openStatus')})</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

const EMPTY_BUG: BugInput = { whatHappened: '', whereSeen: '', device: '', steps: '' };

/** The Report a bug box on Help while the Send Feedback card is on: one button that opens the card on Bug. */
function BugCardLauncher() {
  const { t } = useT('support');
  const { t: tf } = useT('feedback');
  return (
    <section aria-label={t('BugForm.heading')} className="flex flex-col gap-3">
      <h2 className="font-display text-2xl">{t('BugForm.heading')}</h2>
      <p className="text-sm text-muted">{tf('Card.bugIntro')}</p>
      <OpenFeedbackCardButton type="bug" variant="primary" className="self-start">{tf('Card.reportBug')}</OpenFeedbackCardButton>
    </section>
  );
}

function BugForm() {
  const { t } = useT('support');
  const { viewer } = useViewer();
  const headingId = useId();
  const [bug, setBug] = useState<BugInput>(EMPTY_BUG);
  const [sent, setSent] = useState(false);
  const file = useAdminMutation((b: BugInput) => fileBugReport(viewer, b), () => { setBug(EMPTY_BUG); setSent(true); });
  const set = (k: keyof BugInput, v: string) => { setSent(false); setBug((b) => ({ ...b, [k]: v })); };
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <h2 id={headingId} className="font-display text-2xl">{t('BugForm.heading')}</h2>
      <form aria-label={t('BugForm.heading')} className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); file.run(bug); }}>
        <label className={labelClass}>{t('BugForm.whatHappened')}<textarea className={inputClass} rows={3} maxLength={2000} value={bug.whatHappened} onChange={(e) => set('whatHappened', e.target.value)} required /></label>
        <label className={labelClass}>{t('BugForm.where')}<input className={inputClass} maxLength={300} value={bug.whereSeen} onChange={(e) => set('whereSeen', e.target.value)} placeholder={t('BugForm.wherePlaceholder')} /></label>
        <label className={labelClass}>{t('BugForm.device')}<input className={inputClass} maxLength={300} value={bug.device} onChange={(e) => set('device', e.target.value)} placeholder={t('BugForm.devicePlaceholder')} /></label>
        <label className={labelClass}>{t('BugForm.steps')}<textarea className={inputClass} rows={2} maxLength={2000} value={bug.steps} onChange={(e) => set('steps', e.target.value)} /></label>
        <Errors errors={file.errors} />
        {sent && <Notice tone="success">{t('BugForm.thanks')}</Notice>}
        <Button type="submit" disabled={file.pending || !bug.whatHappened.trim()}>{t('BugForm.send')}</Button>
      </form>
    </section>
  );
}

function MyBugReports() {
  const { t } = useT('support');
  const { viewer } = useViewer();
  const { data } = useQuery({ queryKey: ['my-bug-reports', viewer.member?.id], queryFn: () => listBugReports(viewer) });
  const mine = (data ?? []).filter((b) => b.reporterId === viewer.member?.id);
  if (!mine.length) return null;
  const status = (s: string) => ((BUG_STATUSES as readonly string[]).includes(s) ? t(`MyBugReports.status.${s}`) : s);
  return (
    <section className="flex flex-col gap-2">
      <p className="label-caps text-muted">{t('MyBugReports.heading')}</p>
      <ul className="flex flex-col gap-2 text-sm">
        {mine.map((b) => <li key={b.id} className="break-words"><span className="font-medium">{b.whatHappened.slice(0, 80)}</span> <span className="text-muted">({status(b.status)})</span>{b.staffNote && <span className="block text-muted">{b.staffNote}</span>}</li>)}
      </ul>
    </section>
  );
}
